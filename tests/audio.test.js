/* audio.test.js: unit tests for Island Traders audio configuration, mixing math,
 * persistence, throttling, variation selection, reconnect deduplication, and event routing.
 */
'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadAudioConfig() {
  const outer = globalThis.IT;
  globalThis.IT = undefined;
  for (const name of ['config', 'audioConfig']) {
    const filename = path.join(__dirname, '..', 'src', name + '.js');
    vm.runInThisContext(fs.readFileSync(filename, 'utf8'), { filename });
  }
  const IT = globalThis.IT;
  globalThis.IT = outer;
  return IT;
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    dump: () => Object.fromEntries(map.entries())
  };
}

describe('audio configuration and settings', () => {
  it('sanitizes corrupt or out-of-range settings safely', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;

    assert.deepEqual(C.sanitize(null), C.cloneDefaults());
    assert.deepEqual(C.sanitize('bad'), C.cloneDefaults());

    const clean = C.sanitize({
      muted: true,
      master: 2.5,
      gameplay: -0.4,
      ui: 'loud',
      ambience: 0.427,
      notifications: 0,
      categories: { gameplay: false, ui: 'yes', ambience: true, notifications: false }
    });
    assert.equal(clean.muted, true);
    assert.equal(clean.master, 1);
    assert.equal(clean.gameplay, 0);
    assert.equal(clean.ui, C.DEFAULTS.ui);
    assert.equal(clean.ambience, 0.43);
    assert.equal(clean.notifications, 0);
    assert.deepEqual(clean.categories, { gameplay: false, ui: true, ambience: true, notifications: false });
  });

  it('persists and reloads preferences in storage and resets cleanly', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;
    const store = memoryStorage();

    assert.deepEqual(C.load(store), C.cloneDefaults());
    C.save({ ...C.cloneDefaults(), master: 0.5, ambience: 0.8, categories: { ...C.DEFAULTS.categories, ambience: true } }, store);
    const loaded = C.load(store);
    assert.equal(loaded.master, 0.5);
    assert.equal(loaded.ambience, 0.8);
    assert.equal(loaded.categories.ambience, true);

    C.save(C.cloneDefaults(), store);
    assert.deepEqual(C.load(store), C.cloneDefaults());
  });

  it('computes effective category gain honoring mute, global enabled, and category toggles', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;
    const p = {
      muted: false,
      master: 0.8,
      gameplay: 0.5,
      ui: 0.25,
      ambience: 0.6,
      notifications: 1.0,
      categories: { gameplay: true, ui: false, ambience: true, notifications: true }
    };

    assert.equal(C.effectiveGain(p, 'gameplay', true), 0.4);
    assert.equal(C.effectiveGain(p, 'ui', true), 0);
    assert.equal(C.effectiveGain(p, 'ambience', true), 0.48);
    assert.equal(C.effectiveGain(p, 'notifications', true), 0.8);
    assert.equal(C.effectiveGain(p, 'gameplay', false), 0);
    assert.equal(C.effectiveGain({ ...p, muted: true }, 'notifications', true), 0);
  });
});

describe('variation, throttling, and reconnect deduplication', () => {
  it('avoids repeating the same variation index back-to-back', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;
    for (let last = 0; last < 4; last++) {
      const next = C.pickVariation(4, last, () => 0.01);
      assert.notEqual(next, last);
      assert.ok(next >= 0 && next < 4);
    }
    assert.equal(C.pickVariation(1, 0, () => 0.5), 0);
  });

  it('enforces per-sound cooldowns and global polyphony limits', () => {
    const IT = loadAudioConfig();
    const throttle = IT.AudioConfig.createThrottle(3);

    assert.equal(throttle.canPlay('click', 1000, { cooldownMs: 50, maxVoices: 2 }, 300), true);
    assert.equal(throttle.canPlay('click', 1020, { cooldownMs: 50, maxVoices: 2 }, 300), false);
    assert.equal(throttle.canPlay('gainTimber', 1030, { cooldownMs: 50, maxVoices: 2 }, 300), true);
    assert.equal(throttle.canPlay('gainGrain', 1040, { cooldownMs: 50, maxVoices: 2 }, 300), true);
    // Global voice limit of 3 reached
    assert.equal(throttle.canPlay('gainOre', 1050, { cooldownMs: 50, maxVoices: 2 }, 300), false);
    // After voices expire, playback resumes
    assert.equal(throttle.canPlay('gainOre', 1500, { cooldownMs: 50, maxVoices: 2 }, 300), true);
  });

  it('deduplicates multiplayer events and suppresses reconnect replay bursts', () => {
    const IT = loadAudioConfig();
    const tracker = IT.AudioConfig.createReconnectTracker(2000);

    assert.equal(tracker.enterSession('room:ABCDE', 10), true);
    // Reconnecting into the same session returns false
    assert.equal(tracker.enterSession('room:ABCDE', 12), false);
    // Historical log entries are ignored
    assert.equal(tracker.shouldPlayEvent(10), false);
    assert.equal(tracker.shouldPlayEvent(12), false);
    // New log entry plays once
    assert.equal(tracker.shouldPlayEvent(13), true);
    assert.equal(tracker.shouldPlayEvent(13), false);
    // The same island once more: its log begins again, and so do the sounds
    assert.equal(tracker.enterSession('room:ABCDE', 2), true);
    assert.equal(tracker.shouldPlayEvent(3), true);

    // Status notification keys deduplicate within window
    assert.equal(tracker.shouldPlayKey('join:ABCDE:Mako', 1000), true);
    assert.equal(tracker.shouldPlayKey('join:ABCDE:Mako', 1500), false);
    assert.equal(tracker.shouldPlayKey('join:ABCDE:Mako', 4000), true);
  });
});

describe('gameplay event-to-sound routing', () => {
  it('maps dice rolls, all five resources, and building pieces with spend cues', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;

    const rollPlan = C.planGameSounds([
      { type: 'roll', player: 0, dice: [3, 4] },
      { type: 'gain', player: 0, gains: { timber: 1, grain: 1, clay: 1, ore: 1 } }
    ], { me: 0 });
    assert.ok(rollPlan.some(x => x.sound === 'roll'));
    assert.ok(rollPlan.some(x => x.sound === 'gainTimber'));
    assert.ok(rollPlan.some(x => x.sound === 'gainGrain'));
    assert.ok(rollPlan.some(x => x.sound === 'gainClay'));
    assert.ok(rollPlan.some(x => x.sound === 'gainOre'));

    const sheepPlan = C.planGameSounds([
      { type: 'gain', player: 0, gains: { sheep: 2 } }
    ], { me: 0 });
    assert.ok(sheepPlan.some(x => x.sound === 'gainSheep'));
    assert.equal(C.normalizeResourceKey('sheep'), 'Sheep');

    const roadPlan = C.planGameSounds([{ type: 'build', player: 0, piece: 'road' }], { me: 0, state: { phase: 'main' } });
    assert.ok(roadPlan.some(x => x.sound === 'buildRoad'));
    assert.ok(roadPlan.some(x => x.sound === 'spendTimber'));
    assert.ok(roadPlan.some(x => x.sound === 'spendClay'));

    const havenPlan = C.planGameSounds([{ type: 'build', player: 0, piece: 'haven' }], { me: 0, state: { phase: 'main' } });
    assert.ok(havenPlan.some(x => x.sound === 'buildHaven'));
    assert.ok(havenPlan.some(x => x.sound === 'spendOre'));
    assert.ok(havenPlan.some(x => x.sound === 'spendGrain'));
  });

  it('maps cards, trading, raider, stealing, discard, turns, awards, win, and lose', () => {
    const IT = loadAudioConfig();
    const C = IT.AudioConfig;

    assert.ok(C.planGameSounds([{ type: 'buyCard', player: 0, card: 'scout' }], { me: 0 }).some(x => x.sound === 'buyCard'));
    assert.ok(C.planGameSounds([{ type: 'playCard', player: 0, card: 'guard' }], { me: 0 }).some(x => x.sound === 'cardGuard'));
    assert.ok(C.planGameSounds([{ type: 'offer', player: 0, to: [1] }], { me: 0 }).some(x => x.sound === 'tradeOfferSend'));
    assert.ok(C.planGameSounds([{ type: 'offer', player: 1, to: [0] }], { me: 0 }).some(x => x.sound === 'tradeOfferRecv'));
    assert.ok(C.planGameSounds([{ type: 'reply', player: 1, accept: true }], { me: 0 }).some(x => x.sound === 'tradeAccept'));
    assert.ok(C.planGameSounds([{ type: 'reply', player: 1, accept: false }], { me: 0 }).some(x => x.sound === 'tradeReject'));
    assert.ok(C.planGameSounds([{ type: 'trade', player: 0 }], { me: 0 }).some(x => x.sound === 'marketTrade'));
    assert.ok(C.planGameSounds([{ type: 'trade', player: 0, with: 1 }], { me: 0 }).some(x => x.sound === 'trade'));
    assert.ok(C.planGameSounds([], { me: 0, action: { type: 'cancelTrade' } }).some(x => x.sound === 'tradeCancel'));
    assert.ok(C.planGameSounds([{ type: 'raiderRoll' }], { me: 0 }).some(x => x.sound === 'raider'));
    assert.ok(C.planGameSounds([{ type: 'raider', player: 0, hex: 3 }], { me: 0 }).some(x => x.sound === 'raiderMove'));
    assert.ok(C.planGameSounds([{ type: 'steal', player: 1, victim: 0, res: 'ore' }], { me: 0 }).some(x => x.sound === 'robbed'));
    assert.ok(C.planGameSounds([{ type: 'steal', player: 0, victim: 1, res: 'ore' }], { me: 0 }).some(x => x.sound === 'steal'));
    assert.ok(C.planGameSounds([{ type: 'discard', player: 0 }], { me: 0 }).some(x => x.sound === 'discard'));
    assert.ok(C.planGameSounds([{ type: 'turn', player: 0 }], { me: 0 }).some(x => x.sound === 'turnStart'));
    assert.ok(C.planGameSounds([{ type: 'turn', player: 1 }], { me: 0 }).some(x => x.sound === 'turnEnd'));
    assert.ok(C.planGameSounds([{ type: 'build', player: 0, piece: 'road' }], { me: 0, freshLog: [{ id: 5, kind: 'award', player: 0 }] }).some(x => x.sound === 'award'));
    assert.ok(C.planGameSounds([{ type: 'win', player: 0 }], { me: 0 }).some(x => x.sound === 'win'));
    assert.ok(C.planGameSounds([{ type: 'win', player: 1 }], { me: 0 }).some(x => x.sound === 'lose'));
  });

  it('calls you for your turn and for an offer to you, and for nothing else', () => {
    const C = loadAudioConfig().AudioConfig, cue = (events, current, before, phase = 'main') => (C.planCue(events, { state: { current, phase }, me: 1, before }) || {}).sound;
    assert.equal(cue([{ type: 'turn', player: 1 }], 1, 0, 'roll'), 'cueTurn');
    assert.equal(cue([{ type: 'build', player: 0, piece: 'road' }], 1, 0, 'setup'), 'cueTurn', 'the opening has turns without an event');
    assert.equal(cue([{ type: 'build', player: 1, piece: 'road' }], 1, 1, 'setup'), undefined, 'it was your turn already');
    assert.equal(cue([{ type: 'turn', player: 2 }], 2, 1), undefined);
    assert.equal(cue([{ type: 'offer', player: 0, to: [1, 2] }], 0, 0), 'cueOffer');
    assert.equal(cue([{ type: 'offer', player: 0, to: [2] }], 0, 0), undefined, 'an offer to somebody else');
    assert.equal(cue([{ type: 'offer', player: 1, to: [0] }], 1, 1), undefined, 'your own offer');
    assert.equal(cue([{ type: 'win', player: 1 }], 1, 0, 'over'), undefined);
    assert.equal(cue([], 1, null), undefined, 'a page that has just been opened');
    for (const name of ['cueTurn', 'cueOffer']) assert.equal(C.SOUND_META[name].category, 'notifications');
  });
});
