/* stats.test.js: the statistics of a game, what of it may be seen, and the looks of the players.
 *
 *   node --test tests/stats.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { load, playGame } = require('./load.js');

const IT = load(), { Stats, Themes, State: S, Rules: R } = IT, RES = IT.RESOURCES;
/* The charts need the icons as well. */
const outer = globalThis.IT;
globalThis.IT = IT;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'icons.js'), 'utf8'), { filename: 'icons.js' });
globalThis.IT = outer;
const drawn = draw => { const was = globalThis.IT; globalThis.IT = IT; try { return draw(); } finally { globalThis.IT = was; } };
const sum = list => list.reduce((n, v) => n + v, 0);
const people = s => s.players.map(p => ({ name: p.name, color: IT.SEATS[p.id].color, ink: IT.SEATS[p.id].ink }));

test('whole games are counted right, move by move', () => {
  const seen = { players: 0, bank: 0, ports: 0, wrecks: 0 };
  for (const [players, seed] of [[2, 3], [4, 5], [4, 8], [7, 11]]) {
    const rolls = Array(11).fill(0), got = [], points = [];
    const { state: s } = playGame(IT, { players, seed, settings: { wrecks: true, map: 'auto' }, onMove(state, a, events) {
      for (const e of events) {
        if (e.type === 'roll') rolls[e.dice[0] + e.dice[1] - 2]++;
        if (e.type === 'gain') for (const r of RES) (got[e.player] = got[e.player] || S.emptyHand())[r] += e.gains[r] || 0;
      }
      // What was visible at the end of each turn can be read off the short list again.
      if (a.type === 'endTurn' && state.phase !== 'over') points.push([state.turn - 1, state.players.map(p => S.score(state, p.id).visible)]);
      if (state.phase !== 'over') for (const { id } of state.players) assert.equal(state.stats.players[id].points.at(-1)[1], S.score(state, id).visible);
    } });
    assert.equal(s.phase, 'over');
    assert.ok(Stats.sound(s.stats, players));
    assert.deepEqual(s.stats.rolls, rolls);
    assert.equal(s.stats.since, 0);
    s.stats.players.forEach((p, id) => {
      assert.deepEqual(p.got, got[id]);
      assert.equal(sum(Object.values(p.got)), s.players[id].stats.collected, 'the same as in the old table');
      assert.equal(sum(Object.values(p.trades)), s.players[id].stats.trades);
      assert.equal(p.built.road, Object.values(s.roads).filter(owner => owner === id).length);
      assert.equal(p.built.haven, S.count(s, id, 'haven'));
      assert.equal(p.built.outpost, S.count(s, id, 'outpost') + S.count(s, id, 'haven'), 'every haven was an outpost');
      assert.equal(p.built.card, s.players[id].cards.length + s.players[id].played.length);
      assert.equal(p.points.at(-1)[1], S.score(s, id).total, 'the caches count at the end');
      for (const [turn, all] of points) assert.equal(p.points.filter(at => at[0] <= turn).at(-1)[1], all[id], `turn ${turn}`);
      for (const kind in seen) seen[kind] += p.trades[kind];
    });
    assert.ok(JSON.stringify(s.stats).length < 1200 * players, `${JSON.stringify(s.stats).length} characters for ${players} players`);
  }
  for (const kind in seen) assert.ok(seen[kind] > 0, `some trades with ${kind}`);
});

test('a guest learns nothing from the statistics that is secret', () => {
  let steals = 0, caches = 0;
  const seats = ['Ana', 'Ben', 'Cleo'].map(name => ({ name, human: true, level: 'normal' }));
  for (const seed of [2, 9]) playGame(IT, { seats, seed, onMove(s, a, events) {
    if (s.phase === 'over') return;
    const view = S.viewFor(s, 1);
    assert.deepEqual(view.stats, s.stats);
    if (events.some(e => e.type === 'steal')) steals++;
    for (const p of s.players) {
      if (p.cards.some(c => c.type === 'cache')) caches++;
      assert.equal(s.stats.players[p.id].points.at(-1)[1], S.score(s, p.id).visible, 'no word of a Hidden Cache');
    }
  } });
  assert.ok(steals > 5 && caches > 5);

  // The same move with other secrets in it leaves the same numbers.
  const { state } = playGame(IT, { seats, seed: 4, maxTurns: 20 }), one = structuredClone(state), two = structuredClone(state);
  Stats.note(one, [{ type: 'steal', player: 0, victim: 1, res: 'ore' }, { type: 'buyCard', player: 0, card: 'cache' }]);
  Stats.note(two, [{ type: 'steal', player: 0, victim: 1, res: 'sheep' }, { type: 'buyCard', player: 0, card: 'scout' }]);
  assert.deepEqual(one.stats, two.stats);
});

test('a game from before goes on, and says from where it was counted', () => {
  const { state: s } = playGame(IT, { seed: 6, maxTurns: 25 });
  delete s.stats;
  const old = drawn(() => IT.Migrate.game(JSON.parse(JSON.stringify(s)))), turn = old.turn;
  for (let i = 0; i < 40; i++) {
    const { ok } = R.perform(old, IT.AI.next(old, S.waitingOn(old)[0]));
    assert.ok(ok);
  }
  assert.equal(old.stats.since, turn);
  assert.ok(Stats.sound(old.stats, 4));
  assert.match(drawn(() => Stats.html(old.stats, people(old), old.turn)), new RegExp(`before turn ${turn} is missing`));
  for (const name of ['version-1', 'version-2']) {
    const save = IT.Migrate.game(JSON.parse(fs.readFileSync(path.join(__dirname, 'saves', name + '.json'), 'utf8')));
    assert.equal(save.stats, undefined, name);
    assert.ok(R.perform(save, IT.AI.next(save, S.waitingOn(save)[0])).ok);
    assert.ok(Stats.sound(save.stats, save.players.length) && save.stats.since > 0, name + ' is counted from now on');
  }
});

test('what is no set of statistics is not taken for one', () => {
  const good = () => { const s = Stats.fresh(3); s.players[0].points = [[0, 2], [4, 3]]; return s; };
  assert.ok(Stats.sound(good(), 3));
  assert.ok(!Stats.sound(good(), 4), 'for another number of players');
  for (const spoil of [s => { s.rolls[3] = '<b>'; }, s => { s.rolls.pop(); }, s => { s.time = 'x'; }, s => { s.since = -1; }, s => { s.players[1] = null; }, s => { s.players[1].got.ore = 1e9; },
    s => { delete s.players[2].trades.bank; }, s => { s.players[0].points = [[5, 2], [4, 3]]; }, s => { s.players[0].points = [[1, '<img>']]; }, s => { s.players = {}; }, s => { s.rolls = Array(11); }]) {
    const s = good();
    spoil(s);
    assert.ok(!Stats.sound(s, 3), spoil.toString());
  }
  for (const nothing of [undefined, null, 5, 'x', []]) assert.ok(!Stats.sound(nothing, 3));
});

test('expected numbers add up, and a duration is said in words', () => {
  assert.ok(Math.abs(sum([...Array(11)].map((_, i) => Stats.expected(i + 2, 72))) - 72) < 1e-9);
  assert.deepEqual([2, 7, 8, 12].map(n => Stats.expected(n, 36)), [1, 6, 5, 1]);
  assert.deepEqual([0, 20000, 60000, 42.4 * 60000, 65 * 60000, 120 * 60000].map(Stats.duration), ['less than a minute', 'less than a minute', '1 min', '42 min', '1 h 5 min', '2 h 0 min']);
});

test('the charts have no gaps, no strangers and no foreign markup', () => {
  for (const players of [2, 7]) {
    const { state: s } = playGame(IT, { players, seed: 13 }), all = people(s);
    all[1].name = '<img src=x onerror=alert(1)>"';
    const html = drawn(() => Stats.html(s.stats, all, s.turn));
    assert.doesNotMatch(html, /undefined|NaN|<img/);
    assert.equal(html.match(/class="chart-hope"/g).length, 11);
    assert.equal(html.match(/stroke-width="2.2"/g).length, players, 'a line for everybody');
    assert.equal(html.match(/role="img" aria-label="[^"]+"/g).length, 2);
    // No two marks at the end of the lines cover each other, and all are inside.
    const at = [...html.matchAll(/<g transform="translate\(349 (-?[\d.]+)\)">/g)].map(m => +m[1]).sort((a, b) => a - b);
    assert.equal(at.length, players);
    assert.ok(at[0] >= 8 && at.at(-1) <= 183, at.join());
    for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 14.8, at.join());
  }
  const none = Stats.fresh(2);
  assert.doesNotMatch(drawn(() => Stats.html(none, people({ players: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }] }), 0)), /undefined|NaN|Infinity/);
});

test('players choose their colours, and no two are ever alike', () => {
  assert.equal(new Set(IT.COLORS.map(c => c.name)).size, 12);
  const usual = Themes.colorsOf(null);
  let now = null;
  const random = (seed => () => (seed = seed * 48271 % 2147483647) / 2147483647)(5);
  for (let i = 0; i < 300; i++) {
    const seat = Math.floor(random() * 7), { name } = IT.COLORS[Math.floor(random() * 12)];
    now = Themes.choose(now, seat, name);
    assert.ok(Themes.validColors(now), now.join());
    assert.equal(now[seat], name);
  }
  assert.deepEqual(Themes.choose(null, 0, 'blue').slice(0, 2), ['blue', 'red'], 'two people swap');
  for (const wrong of [null, 'red', [], usual.slice(1), [...usual.slice(1), 'blue'], [...usual.slice(1), 'mud'], [...usual.slice(1), {}]]) assert.ok(!Themes.validColors(wrong));
  Themes.apply({ theme: 'classic' }, now);
  assert.deepEqual(IT.SEATS.map(s => s.colorName), now);
  assert.equal(Themes.apply({ theme: 'classic' }, now), false, 'nothing new');
  assert.equal(Themes.apply({ theme: 'classic' }, null), true);
  assert.deepEqual(IT.SEATS.map(s => s.colorName), usual);
  assert.equal(new Set(IT.SEATS.map((s, i) => Themes.mark(i, '#000000'))).size, 7, 'a mark for each seat');
});
