/* main.js: the game controller. It owns the current state, runs the computer players,
 * saves after every move, and tells the interface what happened.
 *
 * The loop is: someone acts -> Rules.perform() -> save -> UI.update() -> schedule().
 * schedule() asks State.waitingOn() who must act next. If it is a computer player it sets a
 * timer, otherwise it waits for a human, and clock.js counts the time. Pausing or opening a menu just holds the timer.
 *
 * Playing online (room.js), the host runs this same loop and every move is also sent to the
 * guests. The host is a browser, or the server: server/table.js runs this file too. A guest runs no loop at all: moves go to the host, and receive() shows what comes back.
 */
(function (IT) {
  'use strict';

  const SAVE_KEY = 'island-traders-game', SETTINGS_KEY = 'island-traders-settings', NEXT_KEY = 'island-traders-next';
  const PACE = { relaxed: 1.7, normal: 1, fast: 0.3 };
  /* Milliseconds a rival "thinks" before each kind of move, at normal pace. */
  const THINK = { roll: 900, replyTrade: 350, cancelTrade: 250, endTurn: 400, setupOutpost: 650, setupRoad: 400, default: 800 };

  const S = IT.State, Rules = IT.Rules, { TILES } = IT;

  /* ---- Storage. Private windows may refuse it, and the game must still work. ---------- */

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* play on without saving */ }
  }
  /* This is the game against the computer. room.js looks after an online one, and a lesson leaves no trace. */
  function save() { if (!game.state.online && !game.state.lesson) store(SAVE_KEY, game.state); }

  const ALLOWED = {
    players: [2, 3, 4, 5, 6, 7], map: ['auto', 'custom', ...Object.keys(IT.MAPS)], board: ['shuffled', 'charted'],
    apart: [true, false], fair: [true, false], wrecks: [true, false], goal: IT.GOALS, timer: IT.TIMERS, minimap: [true, false], slim: [true, false],
    opening: ['choose', 'quick'], pace: ['relaxed', 'normal', 'fast'], offers: [true, false], sound: [true, false],
    confirm: [true, false], keys: [true, false],
    theme: Object.keys(IT.Themes.THEMES), contrast: [true, false], bigLabels: [true, false], cues: [true, false], chatNews: [true, false]
  };
  const RANGE = { tiles: [TILES.least, TILES.most], abundance: [0, 100] };      // whole numbers
  const OWN = ['sound', 'minimap', 'slim', 'confirm', 'keys', 'theme', 'contrast', 'bigLabels', 'cues', 'chatNews'];      // these concern only the screen in front of you
  const SHARED = ['pace', 'offers'];      // these apply at once, for everybody in the game
  /* Keep only known settings with known values, so an old or damaged save cannot break us. */
  function cleanSettings(raw) {
    const clean = { ...IT.DEFAULT_SETTINGS }, { levels } = raw || {};
    for (const key in ALLOWED) if (raw && ALLOWED[key].includes(raw[key])) clean[key] = raw[key];
    for (const key in RANGE) if (raw && Number.isInteger(raw[key]) && raw[key] >= RANGE[key][0] && raw[key] <= RANGE[key][1]) clean[key] = raw[key];
    if (Array.isArray(levels)) clean.levels = clean.levels.map((usual, i) => (IT.LEVELS.includes(levels[i]) ? levels[i] : usual));
    if (raw && IT.Themes.validColors(raw.colors)) clean.colors = raw.colors;
    return clean;
  }

  /* Can this page go on with it? It may be an old or damaged save, or come from somebody else's
   * browser. So also make sure that no number in it could keep the page busy for ever, and that
   * everything in it is at a place that this island has. */
  const few = (n, most) => Number.isInteger(n) && n >= 0 && n <= most;
  const full = (list, test, most = 400) => Array.isArray(list) && list.length <= most && list.every(x => !!x && test(x));

  function soundLand({ tiles, ports, wrecks, raider, players }) {
    if (!full(tiles, t => !!IT.TERRAIN_NAMES[t.terrain] && (t.token === null || few(t.token, 12)), TILES.most) || tiles.length < TILES.least) return false;
    const { coast } = IT.Board.topoOf({ tiles }), shore = [...ports || [], ...wrecks || []].map(p => p && p.edge);
    return few(raider, tiles.length - 1) && shore.every(edge => coast.includes(edge)) && new Set(shore).size === shore.length &&
      IT.Ports.sound({ tiles, ports, wrecks, players });
  }
  function soundLimits({ limits }) {
    return !!limits && few(limits.goal, 20) && limits.goal > 0 && few(limits.supply, 400) &&
      !!limits.pieces && ['road', 'outpost', 'haven'].every(k => few(limits.pieces[k], 60)) &&
      !!limits.deck && Object.keys(IT.CARDS).every(k => few(limits.deck[k], 200));
  }
  function soundPieces(s) {
    const { edges, vertices } = IT.Board.topoOf(s), of = (pieces, id, test = () => true) => pieces.filter(p => p[1] === id && test(p)).length;
    const roads = Object.entries(s.roads || {}), towns = Object.entries(s.buildings || {}).map(([at, b]) => [at, (b || {}).player, (b || {}).type]);
    return roads.every(([at, owner]) => !!edges[at] && !!s.players[owner]) && towns.every(([at, owner, type]) => !!vertices[at] && !!s.players[owner] && ['outpost', 'haven'].includes(type)) &&
      s.players.every((p, id) => of(roads, id) <= s.limits.pieces.road && ['outpost', 'haven'].every(kind => of(towns, id, t => t[2] === kind) <= s.limits.pieces[kind]));
  }
  function looksSound(s) {
    try { return sound(s); } catch (e) { return false; }      // parts of it are missing, or of another kind
  }
  function sound(s) {
    return !!s && s.version === IT.Migrate.VERSION && !!s.settings && typeof s.settings === 'object' && soundLimits(s) &&
      full(s.players, p => !!p.hand && IT.RESOURCES.every(r => few(p.hand[r], s.limits.supply)) && few(p.handCount || 0, 2000) && IT.LEVELS.includes(p.level) &&
        full(p.cards, c => typeof c.type === 'string'), IT.SEATS.length) &&
      s.players.length >= 2 && s.players.every((p, id) => p.id === id) && !!s.players[s.current] && soundLand(s) && soundPieces(s);
  }
  /* Whoever looks on has a seat of their own beside the table, with nothing in it. The page can ask for it like for any other,
   * but it is not one of the players: nothing that counts or lists them comes across it. */
  const ghost = { color: '#5f7273', ink: '#ffffff', name: 'Nobody', colorName: 'grey' };
  function beside(state, seat) {
    if (seat !== IT.Room.GHOST) return;
    Object.defineProperty(IT.SEATS, seat, { value: ghost, configurable: true });
    Object.defineProperty(state.players, seat, { value: { id: seat, name: 'You', human: true, level: 'normal', hand: IT.State.emptyHand(), cards: [], links: 0, knights: 0 }, configurable: true });
  }
  /* The settings in it in a form that this page knows. Nothing is added, so that it is still the same game. */
  function tidy(s) {
    const known = cleanSettings(s.settings);
    s.settings = Object.fromEntries(Object.keys(s.settings).filter(key => key in known && key !== 'levels').map(key => [key, known[key]]));
    if (s.stats && !IT.Stats.sound(s.stats, s.players.length)) delete s.stats;      // the game goes on without
    return s;
  }
  const looksPlayable = s => looksSound(s) && s.phase !== 'over';
  const looksOnline = s => looksSound(s) && s.online === true;

  /* ---- The controller ------------------------------------------------------------------- */

  /* What the host of a room, or the last game, decides about the island and the rules. */
  const HOUSE = ['players', 'map', 'tiles', 'board', 'abundance', 'apart', 'fair', 'wrecks', 'goal', 'timer', 'colors'];
  const pickHouse = settings => Object.fromEntries(HOUSE.filter(key => settings[key] !== undefined).map(key => [key, settings[key]]));

  const refused = error => ({ ok: false, error, events: [] });
  const hosting = () => !!game.state.online && IT.Room.isHost();
  const visiting = () => !!game.state.online && IT.Room.isGuest();   // the real game is elsewhere

  const game = {
    state: null,
    settings: cleanSettings(IT.Migrate.settings(load(SETTINGS_KEY))),
    seat: 0,          // where the person at this screen sits. Always 0, except for an online guest
    paused: false,
    held: false,      // true while a menu or help dialog covers the board

    /* Every move made on this screen goes through here. Returns the engine's answer, or
     * { ok: true, pending: true } when the host of an online game still has to confirm it. */
    act(action) {
      if (game.paused) return refused('The game is paused.');
      const not = game.state.lesson && IT.Tutorial.objection(action);
      if (not) return refused(not);
      return visiting() ? IT.Room.request(action) : commit(action);
    },

    newGame() {
      if ((visiting() && !IT.Room.leads()) || game.state.lesson) return;
      if (game.state.online) IT.Room.regroup();
      else {
        fresh();
        IT.Audio.play('newGame');
      }
    },
    /* The same island and seats, with fresh dice and cards. */
    restart() {
      const { settings, boardSeed } = game.state;
      if ((visiting() && !IT.Room.leads()) || game.state.lesson) return;
      if (game.state.online) IT.Room.again(game.state);
      else {
        begin({ ...game.settings, ...pickHouse(settings) }, boardSeed, null, game.state);
        IT.Audio.play('newGame');
      }
    },

    /* The island of the next game against the computer. It stays the same until it is used, also over a reload, because
     * the picture of it is shown before. reseed() picks another one. */
    get nextSeed() {
      if (!isSeed(next)) next = load(NEXT_KEY);
      if (!isSeed(next)) store(NEXT_KEY, next = game.randomSeed());
      return next;
    },
    reseed() {
      store(NEXT_KEY, next = game.randomSeed());
      IT.UI.update([]);
    },

    setPaused(on) {
      if (visiting()) return IT.Room.pause(on);      // it asks the server, if this player may do that
      clock();
      game.paused = on && game.state.phase !== 'over';
      IT.UI.update([]);
      IT.Room.share([], null);
      schedule();
    },
    hold(on) { clock(); game.held = on; schedule(); },

    /* May this setting be changed here and now? A guest plays by the host's settings. */
    canSet(key) {
      if (visiting()) return OWN.includes(key) || (SHARED.includes(key) && IT.Room.leads());
      return !hosting() || ![...HOUSE, 'levels', 'opening'].includes(key);
    },
    /* Players, board and opening wait for the next game. The rest applies at once. `levels` are those of the
     * three rivals when you play alone. In a room every bot has its own, see setLevel() in room.js. */
    setSetting(key, value) {
      if (!game.canSet(key)) return;
      game.settings = cleanSettings({ ...game.settings, [key]: value });
      store(SETTINGS_KEY, game.settings);
      if ([...SHARED, 'colors', ...OWN].includes(key) && !visiting()) {
        for (const s of tables()) s.settings[key] = game.settings[key];
        save();
        IT.Room.share([], null);
      }
      if (SHARED.includes(key) && visiting()) IT.Room.option(key, value);
      if (key === 'levels') {
        for (const s of tables()) for (const p of s.players.slice(1)) p.level = game.settings.levels[p.id - 1];
        save();
      }
      if (wear()) IT.Render.recolor(game.state);
      if (key === 'sound') {
        IT.Audio.setEnabled(game.settings.sound);
        if (game.settings.sound) IT.Audio.unlock();      // this is a touch, a click or a key as well
      }
      IT.UI.update([]);
      schedule();
    },

    /* ---- For room.js ---- */

    randomSeed: () => Math.floor(Math.random() * 2147483647),
    /* These settings of a room, or whatever was sent or kept as such, with nothing in them that this page does not know. */
    house: raw => pickHouse(cleanSettings(raw)),
    /* `land` is a game on the same island, see begin(). */
    beginOnline(settings, seats, boardSeed, land) {
      layAside();
      // Everybody has seen the island before, so its size does not change if some of the seats stay free.
      const map = settings.map === 'auto' ? IT.SUITS[settings.players] : settings.map;
      begin({ ...game.settings, ...pickHouse(settings), map, players: seats.length, opening: 'choose' }, boardSeed, seats, land);
    },
    /* A move that arrived from a guest. They can only ever move for their own seat. */
    actFor(seat, action) {
      return game.paused ? refused('The game is paused.') : commit({ ...action, player: seat });
    },
    /* Show a game from somewhere else: a guest's first look, or the host's own after a reload. */
    enter(state, seat, paused) {
      if (!looksOnline(state)) throw new Error('This is not a game.');
      layAside();
      show(tidy(state), seat, paused);
    },

    /* ---- For tutorial.js ---- */

    /* The player's own game waits, just as it is, while a game with `lesson: true` is on the table. */
    lesson(state) {
      if (!game.state.lesson) halted = game.paused;
      layAside();
      show(state, 0);
    },
    endLesson() {
      if (!game.state.lesson) return;
      const state = alone;
      alone = null;
      show(state, 0, halted);
    },
    /* A guest's next look at the same game. The object stays the same from move to move, which
     * is how the page knows that nothing else has changed. */
    receive(view, events, action, paused) {
      if (!looksOnline(view)) throw new Error('This is not a game.');
      keepTime();
      for (const key in game.state) if (!(key in view)) delete game.state[key];
      Object.assign(game.state, tidy(view));
      beside(game.state, game.seat);
      game.paused = !!paused;
      IT.History.add(game.state, game.seat);
      IT.UI.update(events, action);
    },
    /* Back to the game against the computer, where we left it. */
    goSolo() {
      const state = alone;
      if (!game.state.online) return IT.UI.update([]);    // it is still on the table
      alone = null;
      if (looksPlayable(state)) show(state, 0); else fresh();
    },
    carryOn() { schedule(); },
    /* In milliseconds, for the result and the list of finished games. 0 if nobody counted from the beginning. */
    get played() { return game.state.stats && !game.state.stats.since ? times[slot()].ms : 0; },
    /* Browsers slow the timers of a hidden tab right down. A message from a guest wakes the page,
     * so use it to make the move that should have happened by now. */
    catchUp() {
      if (due && Date.now() > due.at) fire();
      IT.Clock.tick();
    },
    /* The time of these players is over, so each of them makes the shortest move there is. See clock.js. */
    timeUp(ids) {
      const { state } = game, { turn, setup } = state, now = [state.boardSeed, turn, setup.index, ...ids].join();
      if (state.settings.timer && now !== told) {
        told = now;
        for (const id of ids) Rules.help.log(state, id, `Time is up for ${Rules.help.who(state, id)}.`, 'info');
      }
      for (const id of ids) if (S.waitingOn(state).includes(id)) moveFor((IT.AI.timeout || IT.AI.next)(state, id));
    }
  };

  const isSeed = n => Number.isInteger(n) && n >= 0 && n < 2147483647;
  let next = null;    // see nextSeed
  let alone = null;   // the game against the computer, while an online game or a lesson is on the table
  let halted = false; // was it paused when the lesson began?
  function layAside() { if (!game.state.online && !game.state.lesson) alone = game.state; }
  const tables = () => (game.state.lesson ? [game.state, alone] : [game.state]);      // whoever changes a setting means both
  let told = '';      // whose time was over last, and when, so that it is said only once

  /* The look of this screen, and the colours of the players in this game. */
  const wear = () => IT.Themes.apply(game.settings, game.state.settings.colors);

  /* How long the game on the table has been played. Time passes while it goes on: not in a pause, not behind a menu, and
   * not while the page is closed or the computer asleep, when no clock ticks. This is no part of the state, where a move
   * and nothing else makes a difference. So every screen counts for itself, one time for the game against the
   * computer and one for the game in a room. */
  const TIME_KEY = 'island-traders-time', TICK = 5000, GAP = 65000;      // browsers wake a hidden page once in a minute
  const times = load(TIME_KEY) || {}, slot = () => (game.state.lesson ? 'lesson' : game.state.online ? 'online' : 'solo');
  let ticked = null;
  const runs = () => !!game.state && !game.paused && game.state.phase !== 'over' && (!game.held || !!game.state.online);
  function clock() {
    const now = Date.now();
    if (ticked !== null && runs()) times[slot()].ms += Math.min(GAP, Math.max(0, now - ticked));
    ticked = now;
  }
  const keepTime = () => { clock(); store(TIME_KEY, times); };
  /* Another game comes to the table, or the same one again after a reload. */
  function timeIt({ boardSeed: seed, log }) {
    const { seed: old, ms } = times[slot()] || {};
    if (old !== seed || !log.length || !Number.isFinite(ms) || ms < 0) times[slot()] = { seed, ms: 0 };
  }

  function commit(action) {
    const result = Rules.perform(game.state, action);
    if (result.ok) {
      save();
      keepTime();
      IT.History.add(game.state, game.seat);
      IT.Room.share(result.events, action);
      IT.UI.update(result.events, action);
    }
    schedule();
    return result;
  }

  /* A new game against the computer, on the island that was promised. */
  function fresh() {
    const seed = game.nextSeed;
    next = null;
    store(NEXT_KEY, null);
    begin(game.settings, seed);
  }

  /* `land` is an earlier game on the same island. Take it from there, because that game may have begun with a version
   * that made other islands out of the same seed. */
  function begin(settings, boardSeed, seats, land) {
    const state = S.create(settings, boardSeed, game.randomSeed(), seats);
    if (land) {
      const { tiles, ports, wrecks } = land;
      Object.assign(state, { tiles, ports, wrecks: wrecks.map(w => ({ ...w, done: [] })), raider: tiles.findIndex(t => t.terrain === 'barrens') });
    }
    if (settings.opening === 'quick') {
      // Let the computer choose everyone's opening spots, the human's included.
      while (state.phase === 'setup') Rules.perform(state, IT.AI.next(state, state.current));
    }
    show(state, 0);
    save();
    IT.Room.share([], null, true);
  }

  function show(state, seat, paused) {
    clock();      // for the game that leaves the table
    game.state = state;
    timeIt(state);
    beside(state, seat);
    game.seat = seat;
    game.paused = !!paused;
    const lastId = state.log && state.log.length ? state.log[state.log.length - 1].id : 0;
    const sessionKey = state.online ? `online:${state.boardSeed}:${seat}` : `solo:${state.boardSeed}:${state.turn}`;
    IT.Audio.beginSession(sessionKey, lastId);
    wear();
    IT.UI.newBoard();
    IT.History.add(state, seat);
    schedule();
  }

  /* ---- Computer players -------------------------------------------------------------------- */

  let timer = null, due = null;
  function later(ms, run) { due = { at: Date.now() + ms, run }; timer = setTimeout(fire, ms); }
  function fire() {
    const { run } = due;
    clearTimeout(timer);
    due = null;
    run();
  }

  function schedule() {
    const { state } = game;
    clearTimeout(timer);
    due = null;
    IT.Clock.touch();
    // Opening a menu holds the game, but not for other people.
    if (visiting() || game.paused || (game.held && !state.online) || state.phase === 'over') return;
    const rival = S.waitingOn(state).find(id => !state.players[id].human);
    if (rival === undefined) return;
    const action = (state.lesson ? IT.Tutorial.rival : IT.AI.next)(state, rival);
    later((THINK[action.type] || THINK.default) * (PACE[game.settings.pace] || 1), () => moveFor(action));
  }

  /* A move that the computer has found, for a rival or for somebody whose time is over. */
  function moveFor(action) {
    const { state } = game, result = commit(action);
    if (result.ok) return;
    // Never expected: AI.next only returns legal moves. Recover instead of freezing.
    console.error('The move of the computer was refused:', action, result.error);
    if (state.proposal) Rules.perform(state, { type: 'cancelTrade', player: state.proposal.from });
    commit({ type: 'endTurn', player: state.current });
  }

  /* ---- Start ---------------------------------------------------------------------------------- */

  function start() {
    const firstVisit = !load(SAVE_KEY) && !load(SETTINGS_KEY);
    IT.Audio.setEnabled(game.settings.sound);
    IT.Clock.init(game);
    IT.Room.init(game);
    IT.UI.init(game);
    openSaved();
    // A link that ends in #join-CODE is an invitation to an online room.
    const invited = () => {
      const room = IT.Room.info();
      if (!IT.Room.invite()) return;
      if (room && room.status !== 'failed') IT.UI.toast(`You are in room ${room.code} already. Leave it first to go to another one.`, 'bad');
      else IT.Dialogs.open('online');
    };
    addEventListener('hashchange', invited);
    setInterval(clock, TICK);
    addEventListener('pagehide', keepTime);
    if (IT.Room.resume()) return;
    if (IT.Room.invite()) invited(); else if (firstVisit) { IT.Tutorial.greet(); IT.Dialogs.open('menu'); }
  }

  function openSaved() {
    const saved = IT.Migrate.game(load(SAVE_KEY));
    if (looksPlayable(saved)) {
      try {
        return show(tidy(saved), 0);
      } catch (e) {
        console.warn('The saved game could not be opened, so a new one was started.', e);
      }
    }
    fresh();
  }

  IT.game = game;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(globalThis.IT = globalThis.IT || {});
