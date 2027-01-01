/* main.js: the game controller. It owns the current state, runs the computer players,
 * saves after every move, and tells the interface what happened.
 *
 * The loop is: someone acts -> Rules.perform() -> save -> UI.update() -> schedule().
 * schedule() asks State.waitingOn() who must act next. If it is a computer player it sets a
 * timer, otherwise it waits for a human. Pausing or opening a menu just holds the timer.
 *
 * Playing online (room.js), the host runs this same loop and every move is also sent to the
 * guests. A guest runs no loop at all: moves go to the host, and receive() shows what comes back.
 */
(function (IT) {
  'use strict';

  const SAVE_KEY = 'island-traders-game', SETTINGS_KEY = 'island-traders-settings';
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
  /* This is the game against the computer. room.js looks after an online one. */
  function save() { if (!game.state.online) store(SAVE_KEY, game.state); }

  const ALLOWED = {
    players: [2, 3, 4, 5, 6, 7], map: ['auto', 'custom', ...Object.keys(IT.MAPS)], board: ['shuffled', 'charted'],
    apart: [true, false], fair: [true, false], wrecks: [true, false], goal: IT.GOALS, timer: IT.TIMERS, minimap: [true, false],
    opening: ['choose', 'quick'], pace: ['relaxed', 'normal', 'fast'], offers: [true, false], sound: [true, false],
    confirm: [true, false], keys: [true, false]
  };
  const RANGE = { tiles: [TILES.least, TILES.most], abundance: [0, 100] };      // whole numbers
  const OWN = ['sound', 'minimap', 'confirm', 'keys'];      // these concern only the screen in front of you
  /* Keep only known settings with known values, so an old or damaged save cannot break us. */
  function cleanSettings(raw) {
    const clean = { ...IT.DEFAULT_SETTINGS }, { levels } = raw || {};
    for (const key in ALLOWED) if (raw && ALLOWED[key].includes(raw[key])) clean[key] = raw[key];
    for (const key in RANGE) if (raw && Number.isInteger(raw[key]) && raw[key] >= RANGE[key][0] && raw[key] <= RANGE[key][1]) clean[key] = raw[key];
    if (Array.isArray(levels)) clean.levels = clean.levels.map((usual, i) => (IT.LEVELS.includes(levels[i]) ? levels[i] : usual));
    return clean;
  }

  /* Can this page go on with it? It may be an old or damaged save, or come from somebody else's
   * browser. So also make sure that no number in it could keep the page busy for ever. */
  function looksSound(s) {
    const few = (n, most) => Number.isInteger(n) && n >= 0 && n <= most, full = (list, test) => Array.isArray(list) && list.every(x => !!x && test(x));
    return !!s && s.version === IT.Migrate.VERSION && full(s.tiles, t => !!IT.TERRAIN_NAMES[t.terrain]) && few(s.tiles.length, TILES.most) && s.tiles.length >= TILES.least &&
      !!s.limits && few(s.limits.goal, 20) && few(s.limits.supply, 400) && !!s.limits.pieces && ['road', 'outpost', 'haven'].every(k => few(s.limits.pieces[k], 60)) &&
      full(s.ports, p => few(p.edge, 400)) && full(s.wrecks, w => few(w.edge, 400)) &&
      full(s.players, p => !!p.hand && IT.RESOURCES.every(r => few(p.hand[r], s.limits.supply)) && few(p.handCount || 0, 2000) && IT.LEVELS.includes(p.level)) &&
      s.players.length >= 2 && s.players.length <= IT.SEATS.length && !!s.players[s.current] &&
      s.players.every((p, id) => p.id === id && Object.values(s.roads || {}).filter(owner => owner === id).length <= s.limits.pieces.road);
  }
  const looksPlayable = s => looksSound(s) && s.phase !== 'over';
  const looksOnline = s => looksSound(s) && s.online === true;

  /* ---- The controller ------------------------------------------------------------------- */

  /* What the host of a room, or the last game, decides about the island and the rules. */
  const HOUSE = ['players', 'map', 'tiles', 'board', 'abundance', 'apart', 'fair', 'wrecks', 'goal', 'timer'];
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
      return visiting() ? IT.Room.request(action) : commit(action);
    },

    newGame() {
      if (visiting()) return;
      if (hosting()) IT.Room.regroup();
      else {
        begin(game.settings, randomSeed());
        IT.Audio.play('newGame');
      }
    },
    /* The same island and seats, with fresh dice and cards. */
    restart() {
      const { settings, boardSeed } = game.state;
      if (visiting()) return;
      if (hosting()) IT.Room.again(boardSeed);
      else {
        begin({ ...game.settings, ...pickHouse(settings) }, boardSeed);
        IT.Audio.play('newGame');
      }
    },

    setPaused(on) {
      if (visiting()) return;
      game.paused = on && game.state.phase !== 'over';
      IT.UI.update([]);
      IT.Room.share([], null);
      schedule();
    },
    hold(on) { game.held = on; schedule(); },

    /* May this setting be changed here and now? A guest plays by the host's settings. */
    canSet(key) {
      if (visiting()) return OWN.includes(key);
      return !hosting() || ![...HOUSE, 'levels', 'opening'].includes(key);
    },
    /* Players, board and opening wait for the next game. The rest applies at once. `levels` are those of the
     * three rivals when you play alone. In a room every bot has its own, see setLevel() in room.js. */
    setSetting(key, value) {
      if (!game.canSet(key)) return;
      game.settings = cleanSettings({ ...game.settings, [key]: value });
      store(SETTINGS_KEY, game.settings);
      if (['pace', 'offers', ...OWN].includes(key) && !visiting()) {
        game.state.settings[key] = game.settings[key];
        save();
        IT.Room.share([], null);
      }
      if (key === 'levels') {
        for (const p of game.state.players.slice(1)) p.level = game.settings.levels[p.id - 1];
        save();
      }
      if (key === 'sound') {
        IT.Audio.setEnabled(game.settings.sound);
        if (game.settings.sound) IT.Audio.unlock();      // this is a touch, a click or a key as well
      }
      IT.UI.update([]);
      schedule();
    },

    /* ---- For room.js ---- */

    beginOnline(settings, seats, boardSeed = randomSeed()) {
      if (!game.state.online) alone = game.state;
      begin({ ...game.settings, ...pickHouse(settings), players: seats.length, opening: 'choose' }, boardSeed, seats);
    },
    /* A move that arrived from a guest. They can only ever move for their own seat. */
    actFor(seat, action) {
      return game.paused ? refused('The host has paused the game.') : commit({ ...action, player: seat });
    },
    /* Show a game from somewhere else: a guest's first look, or the host's own after a reload. */
    enter(state, seat, paused) {
      if (!looksOnline(state)) throw new Error('This is not a game.');
      if (!game.state.online) alone = game.state;
      show(state, seat, paused);
    },
    /* A guest's next look at the same game. The object stays the same from move to move, which
     * is how the page knows that nothing else has changed. */
    receive(view, events, action, paused) {
      if (!looksOnline(view)) throw new Error('This is not a game.');
      for (const key in game.state) if (!(key in view)) delete game.state[key];
      Object.assign(game.state, view);
      game.paused = !!paused;
      IT.UI.update(events, action);
    },
    /* Back to the game against the computer, where we left it. */
    goSolo() {
      const state = alone;
      if (!game.state.online) return IT.UI.update([]);    // it is still on the table
      alone = null;
      if (looksPlayable(state)) show(state, 0); else begin(game.settings, randomSeed());
    },
    carryOn() { schedule(); },
    /* Browsers slow the timers of a hidden tab right down. A message from a guest wakes the page,
     * so use it to make the move that should have happened by now. */
    catchUp() { if (due && Date.now() > due.at) fire(); }
  };

  const randomSeed = () => Math.floor(Math.random() * 2147483647);
  let alone = null;   // the game against the computer, while an online game is on the table

  function commit(action) {
    const result = Rules.perform(game.state, action);
    if (result.ok) {
      save();
      IT.Room.share(result.events, action);
      IT.UI.update(result.events, action);
    }
    schedule();
    return result;
  }

  function begin(settings, boardSeed, seats) {
    const state = S.create(settings, boardSeed, randomSeed(), seats);
    if (settings.opening === 'quick') {
      // Let the computer choose everyone's opening spots, the human's included.
      while (state.phase === 'setup') Rules.perform(state, IT.AI.next(state, state.current));
    }
    show(state, 0);
    save();
    IT.Room.share([], null, true);
  }

  function show(state, seat, paused) {
    game.state = state;
    game.seat = seat;
    game.paused = !!paused;
    const lastId = state.log && state.log.length ? state.log[state.log.length - 1].id : 0;
    const sessionKey = state.online ? `online:${state.boardSeed}:${seat}` : `solo:${state.boardSeed}:${state.turn}`;
    IT.Audio.beginSession(sessionKey, lastId);
    IT.UI.newBoard();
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
    // Opening a menu holds the game, but not for other people.
    if (visiting() || game.paused || (game.held && !state.online) || state.phase === 'over') return;
    const waiting = S.waitingOn(state), rival = waiting.find(id => !state.players[id].human);
    if (rival !== undefined) {
      const action = IT.AI.next(state, rival);
      later((THINK[action.type] || THINK.default) * (PACE[game.settings.pace] || 1), () => moveRival(action));
    } else if (state.online && state.proposal && !waiting.includes(state.proposal.from)) {
      const { proposal } = state;
      if (proposal !== asked) { asked = proposal; askedAt = Date.now(); }
      later(Math.max(0, askedAt + IT.Room.times.offer - Date.now()), () => waiting.forEach(id => commit({ type: 'replyTrade', player: id, accept: false })));
    }
  }
  let asked = null, askedAt = 0;      // the open offer, and since when people are thinking about it

  function moveRival(action) {
    const { state } = game, result = commit(action);
    if (result.ok) return;
    // Never expected: AI.next only returns legal moves. Recover instead of freezing.
    console.error('Rival move refused:', action, result.error);
    if (state.proposal) Rules.perform(state, { type: 'cancelTrade', player: state.proposal.from });
    commit({ type: 'endTurn', player: state.current });
  }

  /* ---- Start ---------------------------------------------------------------------------------- */

  function start() {
    const firstVisit = !load(SAVE_KEY) && !load(SETTINGS_KEY);
    IT.Audio.setEnabled(game.settings.sound);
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
    if (IT.Room.resume()) return;
    if (IT.Room.invite()) invited(); else if (firstVisit) IT.Dialogs.open('menu');
  }

  function openSaved() {
    const saved = IT.Migrate.game(load(SAVE_KEY));
    if (looksPlayable(saved)) {
      try {
        return show(saved, 0);
      } catch (e) {
        console.warn('The saved game could not be opened, so a new one was started.', e);
      }
    }
    begin(game.settings, randomSeed());
  }

  IT.game = game;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(globalThis.IT = globalThis.IT || {});
