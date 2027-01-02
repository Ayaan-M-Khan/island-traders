/* audioConfig.js: pure audio configuration, preferences, mixing math, throttling,
 * variation selection, reconnect deduplication, and event-to-sound routing.
 *
 * Kept free of DOM and WebAudio dependencies so it runs cleanly in both browsers
 * (as a classic script extending IT) and Node.js unit tests.
 */
(function (IT) {
  'use strict';

  const STORAGE_KEY = 'island-traders-audio';
  const CATEGORIES = ['gameplay', 'ui', 'ambience', 'notifications'];

  const DEFAULTS = Object.freeze({
    muted: false,
    master: 0.85,
    gameplay: 0.85,
    ui: 0.65,
    ambience: 0.35,
    notifications: 0.85,
    categories: Object.freeze({
      gameplay: true,
      ui: true,
      ambience: false,
      notifications: true
    })
  });

  /* Every sound effect's category, anti-spam cooldown (ms), max simultaneous voices,
   * number of distinct acoustic variations, and nominal mix gain (normalized before master). */
  const SOUND_META = Object.freeze({
    /* Gameplay */
    roll:           { category: 'gameplay', cooldownMs: 260, maxVoices: 2, variations: 4, gain: 0.92 },
    diceBounce:     { category: 'gameplay', cooldownMs: 90,  maxVoices: 3, variations: 4, gain: 0.78 },
    diceLand:       { category: 'gameplay', cooldownMs: 120, maxVoices: 2, variations: 4, gain: 0.82 },
    gainTimber:     { category: 'gameplay', cooldownMs: 70,  maxVoices: 3, variations: 3, gain: 0.82 },
    gainGrain:      { category: 'gameplay', cooldownMs: 70,  maxVoices: 3, variations: 3, gain: 0.78 },
    gainClay:       { category: 'gameplay', cooldownMs: 70,  maxVoices: 3, variations: 3, gain: 0.84 },
    gainOre:        { category: 'gameplay', cooldownMs: 70,  maxVoices: 3, variations: 3, gain: 0.82 },
    gainSheep:      { category: 'gameplay', cooldownMs: 70,  maxVoices: 3, variations: 3, gain: 0.78 },
    spendTimber:    { category: 'gameplay', cooldownMs: 80,  maxVoices: 2, variations: 3, gain: 0.62 },
    spendGrain:     { category: 'gameplay', cooldownMs: 80,  maxVoices: 2, variations: 3, gain: 0.58 },
    spendClay:      { category: 'gameplay', cooldownMs: 80,  maxVoices: 2, variations: 3, gain: 0.62 },
    spendOre:       { category: 'gameplay', cooldownMs: 80,  maxVoices: 2, variations: 3, gain: 0.62 },
    spendSheep:     { category: 'gameplay', cooldownMs: 80,  maxVoices: 2, variations: 3, gain: 0.58 },
    gain:           { category: 'gameplay', cooldownMs: 120, maxVoices: 2, variations: 3, gain: 0.80 },
    buildRoad:      { category: 'gameplay', cooldownMs: 100, maxVoices: 2, variations: 4, gain: 0.88 },
    buildOutpost:   { category: 'gameplay', cooldownMs: 120, maxVoices: 2, variations: 3, gain: 0.92 },
    buildHaven:     { category: 'gameplay', cooldownMs: 140, maxVoices: 2, variations: 3, gain: 0.96 },
    build:          { category: 'gameplay', cooldownMs: 120, maxVoices: 2, variations: 3, gain: 0.90 },
    buyCard:        { category: 'gameplay', cooldownMs: 140, maxVoices: 2, variations: 3, gain: 0.84 },
    drawCard:       { category: 'gameplay', cooldownMs: 140, maxVoices: 2, variations: 3, gain: 0.82 },
    playCard:       { category: 'gameplay', cooldownMs: 160, maxVoices: 2, variations: 3, gain: 0.88 },
    cardScout:      { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.86 },
    cardBuilder:    { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.88 },
    cardSurge:      { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.88 },
    cardGuard:      { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.90 },
    cardMarketday:  { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.88 },
    card:           { category: 'gameplay', cooldownMs: 140, maxVoices: 2, variations: 3, gain: 0.84 },
    tradeOfferSend: { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 2, gain: 0.78 },
    tradeAccept:    { category: 'gameplay', cooldownMs: 160, maxVoices: 1, variations: 2, gain: 0.84 },
    tradeReject:    { category: 'gameplay', cooldownMs: 160, maxVoices: 1, variations: 2, gain: 0.74 },
    tradeCancel:    { category: 'gameplay', cooldownMs: 140, maxVoices: 1, variations: 2, gain: 0.65 },
    marketTrade:    { category: 'gameplay', cooldownMs: 160, maxVoices: 2, variations: 3, gain: 0.88 },
    trade:          { category: 'gameplay', cooldownMs: 160, maxVoices: 2, variations: 3, gain: 0.88 },
    raider:         { category: 'gameplay', cooldownMs: 260, maxVoices: 1, variations: 3, gain: 0.92 },
    raiderMove:     { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 3, gain: 0.86 },
    steal:          { category: 'gameplay', cooldownMs: 180, maxVoices: 1, variations: 3, gain: 0.86 },
    robbed:         { category: 'gameplay', cooldownMs: 200, maxVoices: 1, variations: 2, gain: 0.88 },
    discard:        { category: 'gameplay', cooldownMs: 160, maxVoices: 2, variations: 3, gain: 0.78 },
    turnStart:      { category: 'notifications', cooldownMs: 320, maxVoices: 1, variations: 2, gain: 0.92 },
    turnEnd:        { category: 'gameplay', cooldownMs: 200, maxVoices: 1, variations: 2, gain: 0.68 },
    turn:           { category: 'notifications', cooldownMs: 320, maxVoices: 1, variations: 2, gain: 0.92 },
    award:          { category: 'notifications', cooldownMs: 400, maxVoices: 1, variations: 2, gain: 0.94 },
    awardRival:     { category: 'notifications', cooldownMs: 400, maxVoices: 1, variations: 2, gain: 0.72 },
    newGame:        { category: 'gameplay', cooldownMs: 500, maxVoices: 1, variations: 2, gain: 0.88 },
    win:            { category: 'gameplay', cooldownMs: 800, maxVoices: 1, variations: 1, gain: 0.95 },
    lose:           { category: 'gameplay', cooldownMs: 800, maxVoices: 1, variations: 1, gain: 0.86 },
    error:          { category: 'gameplay', cooldownMs: 180, maxVoices: 2, variations: 3, gain: 0.72 },

    /* Notifications */
    cueTurn:        { category: 'notifications', cooldownMs: 600, maxVoices: 1, variations: 1, gain: 0.90 },
    cueOffer:       { category: 'notifications', cooldownMs: 600, maxVoices: 1, variations: 1, gain: 0.86 },
    tradeOfferRecv: { category: 'notifications', cooldownMs: 320, maxVoices: 1, variations: 2, gain: 0.88 },
    playerJoin:     { category: 'notifications', cooldownMs: 350, maxVoices: 1, variations: 2, gain: 0.80 },
    playerLeave:    { category: 'notifications', cooldownMs: 350, maxVoices: 1, variations: 2, gain: 0.74 },
    playerReconnect:{ category: 'notifications', cooldownMs: 500, maxVoices: 1, variations: 2, gain: 0.82 },
    notify:         { category: 'notifications', cooldownMs: 260, maxVoices: 2, variations: 2, gain: 0.78 },

    /* Interface */
    click:          { category: 'ui', cooldownMs: 45, maxVoices: 3, variations: 4, gain: 0.68 },
    menuOpen:       { category: 'ui', cooldownMs: 90, maxVoices: 1, variations: 2, gain: 0.72 },
    menuClose:      { category: 'ui', cooldownMs: 90, maxVoices: 1, variations: 2, gain: 0.64 },
    select:         { category: 'ui', cooldownMs: 45, maxVoices: 3, variations: 4, gain: 0.64 },
    toggleOn:       { category: 'ui', cooldownMs: 55, maxVoices: 2, variations: 2, gain: 0.68 },
    toggleOff:      { category: 'ui', cooldownMs: 55, maxVoices: 2, variations: 2, gain: 0.62 },
    confirm:        { category: 'ui', cooldownMs: 90, maxVoices: 2, variations: 2, gain: 0.74 },
    cancel:         { category: 'ui', cooldownMs: 90, maxVoices: 2, variations: 2, gain: 0.62 }
  });

  const RESOURCE_ALIASES = Object.freeze({
    timber: 'Timber',
    grain: 'Grain',
    clay: 'Clay',
    ore: 'Ore',
    sheep: 'Sheep'
  });

  function clamp(value, min, max) {
    const n = Number(value);
    if (!Number.isFinite(n)) return min;
    return n < min ? min : n > max ? max : n;
  }

  function cloneDefaults() {
    return {
      muted: DEFAULTS.muted,
      master: DEFAULTS.master,
      gameplay: DEFAULTS.gameplay,
      ui: DEFAULTS.ui,
      ambience: DEFAULTS.ambience,
      notifications: DEFAULTS.notifications,
      categories: { ...DEFAULTS.categories }
    };
  }

  function sanitize(raw) {
    const base = cloneDefaults();
    if (!raw || typeof raw !== 'object') return base;
    if (typeof raw.muted === 'boolean') base.muted = raw.muted;
    for (const key of ['master', 'gameplay', 'ui', 'ambience', 'notifications']) {
      if (raw[key] !== undefined && raw[key] !== null && Number.isFinite(Number(raw[key]))) {
        base[key] = Math.round(clamp(raw[key], 0, 1) * 100) / 100;
      }
    }
    if (raw.categories && typeof raw.categories === 'object') {
      for (const cat of CATEGORIES) {
        if (typeof raw.categories[cat] === 'boolean') base.categories[cat] = raw.categories[cat];
      }
    }
    return base;
  }

  function load(storage) {
    try {
      const store = storage || globalThis.localStorage;
      if (!store) return cloneDefaults();
      const raw = store.getItem(STORAGE_KEY);
      return raw ? sanitize(JSON.parse(raw)) : cloneDefaults();
    } catch (e) {
      return cloneDefaults();
    }
  }

  function save(prefs, storage) {
    const clean = sanitize(prefs);
    try {
      const store = storage || globalThis.localStorage;
      if (store) store.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (e) { /* private browsing or quota */ }
    return clean;
  }

  /* Returns linear gain [0..1] for a sound category, honoring mute & global enabled state. */
  function effectiveGain(prefs, category, enabled = true) {
    if (!enabled || !prefs || prefs.muted) return 0;
    const cat = CATEGORIES.includes(category) ? category : 'gameplay';
    if (!prefs.categories || !prefs.categories[cat]) return 0;
    return clamp(prefs.master, 0, 1) * clamp(prefs[cat], 0, 1);
  }

  function normalizeResourceKey(res) {
    const key = String(res || '').toLowerCase();
    return RESOURCE_ALIASES[key] || null;
  }

  /* Pick a variation index in [0, count) avoiding the previous index when count > 1. */
  function pickVariation(count, lastIndex, rng) {
    const n = Math.max(1, Math.floor(count || 1));
    if (n === 1) return 0;
    const rand = typeof rng === 'function' ? rng : Math.random;
    let idx = Math.floor(rand() * n);
    if (idx >= n) idx = n - 1;
    if (idx < 0) idx = 0;
    if (idx === lastIndex) idx = (idx + 1 + Math.floor(rand() * (n - 1))) % n;
    return idx;
  }

  /* Prevents overlapping sound spam and keeps total simultaneous voices natural. */
  function createThrottle(globalMaxVoices = 10) {
    const lastPlayed = new Map();
    const active = [];

    function prune(now) {
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].until <= now) active.splice(i, 1);
      }
    }

    return {
      canPlay(name, now, meta, durationMs = 450) {
        prune(now);
        const info = meta || SOUND_META[name] || { cooldownMs: 60, maxVoices: 2 };
        const prev = lastPlayed.get(name);
        if (prev !== undefined && now - prev < info.cooldownMs) return false;
        if (active.length >= globalMaxVoices) return false;
        const count = active.filter(v => v.name === name).length;
        if (count >= (info.maxVoices || 2)) return false;
        lastPlayed.set(name, now);
        active.push({ name, until: now + durationMs });
        return true;
      },
      activeCount(now) {
        if (now !== undefined) prune(now);
        return active.length;
      },
      reset() {
        lastPlayed.clear();
        active.length = 0;
      }
    };
  }

  /* Deduplicates multiplayer status notifications and prevents replays after reconnect. */
  function createReconnectTracker(windowMs = 3000) {
    const seen = new Map();
    let sessionId = null;
    let lastLogId = 0;
    let initialized = false;

    function prune(now) {
      for (const [k, at] of seen.entries()) {
        if (now - at > windowMs) seen.delete(k);
      }
    }

    return {
      enterSession(id, latestLogId = 0) {
        const isSame = id !== null && id !== undefined && id === sessionId && latestLogId >= lastLogId;      // a restart begins a new log
        sessionId = id;
        if (isSame) {
          if (latestLogId > lastLogId) lastLogId = latestLogId;
          return false; // reconnect into same session: suppress replay burst
        }
        seen.clear();
        lastLogId = Math.max(0, Number(latestLogId) || 0);
        initialized = true;
        return true;
      },
      shouldPlayEvent(logId) {
        const n = Number(logId) || 0;
        if (!initialized) {
          initialized = true;
          lastLogId = n;
          return true;
        }
        if (n > 0 && n <= lastLogId) return false;
        if (n > lastLogId) lastLogId = n;
        return true;
      },
      shouldPlayKey(key, now) {
        if (!key) return true;
        prune(now);
        if (seen.has(key)) return false;
        seen.set(key, now);
        return true;
      },
      reset() {
        seen.clear();
        sessionId = null;
        lastLogId = 0;
        initialized = false;
      }
    };
  }

  function resourceSound(verb, res) {
    const suffix = normalizeResourceKey(res);
    return suffix ? verb + suffix : null;
  }

  /* Turn a batch of game engine events into an ordered, musically spaced sound plan.
   * Returned items: { sound, delayMs, detail? } */
  function planGameSounds(events, context = {}) {
    const list = Array.isArray(events) ? events : [];
    const me = Number.isInteger(context.me) ? context.me : 0;
    const costs = context.costs || IT.COSTS || {};
    const freshLog = Array.isArray(context.freshLog) ? context.freshLog : [];
    const action = context.action || null;
    const isOver = context.state && context.state.phase === 'over';
    const plan = [];

    const add = (sound, delayMs = 0, detail) => {
      if (!sound || !SOUND_META[sound]) return;
      plan.push(detail === undefined ? { sound, delayMs } : { sound, delayMs, detail });
    };

    const winEvent = list.find(e => e.type === 'win');
    if (winEvent) {
      add(winEvent.player === me ? 'win' : 'lose', 120);
      return plan;
    }

    let rolled = false;
    let builtSomething = false;

    for (const e of list) {
      if (!e || !e.type) continue;
      switch (e.type) {
        case 'roll':
          rolled = true;
          add('roll', 0, { dice: e.dice });
          break;
        case 'raiderRoll':
          add('raider', rolled ? 420 : 0);
          break;
        case 'raider':
          add('raiderMove', 0);
          break;
        case 'steal':
          add(e.victim === me ? 'robbed' : 'steal', 80, { res: e.res });
          if (e.player === me && e.res) {
            const gainKey = resourceSound('gain', e.res);
            if (gainKey) add(gainKey, 230);
          }
          break;
        case 'discard':
          add('discard', 0);
          break;
        case 'build': {
          builtSomething = true;
          const piece = e.piece;
          if (piece === 'road') add('buildRoad', 0);
          else if (piece === 'outpost') add('buildOutpost', 0);
          else if (piece === 'haven') add('buildHaven', 0);
          else add('build', 0);

          if (e.player === me && costs[piece] && !(context.state && context.state.phase === 'setup')) {
            // Subtle resource spend ticks for the player's own construction
            let offset = 95;
            const paid = Object.keys(costs[piece]).filter(r => costs[piece][r] > 0).slice(0, 3);
            for (const r of paid) {
              const spendKey = resourceSound('spend', r);
              if (spendKey) { add(spendKey, offset); offset += 55; }
            }
          }
          break;
        }
        case 'buyCard':
          add('buyCard', 0);
          if (e.player === me && costs.card) {
            let offset = 110;
            for (const r of ['grain', 'sheep', 'ore']) {
              const spendKey = resourceSound('spend', r);
              if (spendKey) { add(spendKey, offset); offset += 50; }
            }
          }
          break;
        case 'playCard': {
          const cardMap = {
            scout: 'cardScout',
            builder: 'cardBuilder',
            surge: 'cardSurge',
            guard: 'cardGuard',
            marketday: 'cardMarketday'
          };
          add(cardMap[e.card] || 'playCard', 0);
          break;
        }
        case 'offer':
          if (e.player === me) add('tradeOfferSend', 0);
          else if (Array.isArray(e.to) && e.to.includes(me)) add('tradeOfferRecv', 40);
          break;
        case 'reply':
          add(e.accept ? 'tradeAccept' : 'tradeReject', 0);
          break;
        case 'trade':
          if (e.with === undefined) add('marketTrade', 0);
          else add('trade', 0);
          break;
        case 'gain': {
          if (e.player !== me || !e.gains) break;
          const base = rolled ? 440 : 70;
          const types = Object.keys(e.gains).filter(r => e.gains[r] > 0).slice(0, 4);
          if (!types.length) {
            add('gain', base);
          } else {
            types.forEach((r, idx) => {
              const key = resourceSound('gain', r) || 'gain';
              add(key, base + idx * 85, { count: e.gains[r] });
            });
          }
          break;
        }
        case 'turn':
          if (e.player === me) add('turnStart', rolled ? 520 : 120);
          else add('turnEnd', 0);
          break;
        default:
          break;
      }
    }

    if (action && action.type === 'cancelTrade' && !list.length) {
      add('tradeCancel', 0);
    }

    // Achievements / victory point awards (longest road, largest trading network)
    if (!isOver && freshLog.length) {
      for (const entry of freshLog) {
        if (entry && entry.kind === 'award') {
          add(entry.player === me ? 'award' : 'awardRival', builtSomething ? 220 : 140);
          break;
        }
      }
    }

    return plan;
  }

  /* The optional calls: somebody offers me a trade, or it has become my turn. Not every turn comes with an event, such
   * as those of the opening. `before` is whose turn it was until this move. Each call follows the sound that the move
   * has anyway. Returns { sound, delayMs } or null. */
  function planCue(events, { state, me, before } = {}) {
    const list = Array.isArray(events) ? events : [];
    if (!state || state.phase === 'over') return null;
    if (list.some(e => e.type === 'offer' && e.player !== me && Array.isArray(e.to) && e.to.includes(me))) return { sound: 'cueOffer', delayMs: 560 };
    if (!Number.isInteger(before) || before === me || state.current !== me) return null;
    return { sound: 'cueTurn', delayMs: list.some(e => e.type === 'turn') ? 760 : 320 };
  }

  IT.AudioConfig = {
    STORAGE_KEY,
    CATEGORIES,
    DEFAULTS,
    SOUND_META,
    clamp,
    cloneDefaults,
    sanitize,
    load,
    save,
    effectiveGain,
    normalizeResourceKey,
    pickVariation,
    createThrottle,
    createReconnectTracker,
    planGameSounds,
    planCue
  };
})(globalThis.IT = globalThis.IT || {});
