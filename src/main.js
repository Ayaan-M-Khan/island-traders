/* main.js: the game controller. It owns the current state, runs the computer players,
 * saves after every move, and tells the interface what happened.
 *
 * The loop is: someone acts -> Rules.perform() -> save -> UI.update() -> schedule().
 * schedule() asks State.waitingOn() who must act next. If it is a computer player it sets a
 * timer, otherwise it waits for the human. Pausing or opening a menu just holds the timer.
 */
(function (IT) {
  'use strict';

  const SAVE_KEY = 'island-traders-game', SETTINGS_KEY = 'island-traders-settings';
  const PACE = { relaxed: 1.7, normal: 1, fast: 0.3 };
  /* Milliseconds a rival "thinks" before each kind of move, at normal pace. */
  const THINK = { roll: 900, replyTrade: 350, cancelTrade: 250, endTurn: 400, setupOutpost: 650, setupRoad: 400, default: 800 };

  const S = IT.State, Rules = IT.Rules;
  let timer = null;

  /* ---- Storage. Private windows may refuse it, and the game must still work. ---------- */

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* play on without saving */ }
  }

  const ALLOWED = {
    players: [2, 3, 4], difficulty: ['easy', 'normal', 'hard'], board: ['balanced', 'random', 'charted'],
    opening: ['choose', 'quick'], pace: ['relaxed', 'normal', 'fast'], offers: [true, false], sound: [true, false]
  };
  /* Keep only known settings with known values, so an old or damaged save cannot break us. */
  function cleanSettings(raw) {
    const clean = { ...IT.DEFAULT_SETTINGS };
    for (const key in ALLOWED) if (raw && ALLOWED[key].includes(raw[key])) clean[key] = raw[key];
    return clean;
  }

  function looksPlayable(s) {
    return !!s && s.version === 1 && Array.isArray(s.tiles) && s.tiles.length === IT.Board.topo.hexes.length &&
      Array.isArray(s.players) && s.players.length >= 2 && !!s.players[s.current] && s.phase !== 'over';
  }

  /* ---- The controller ------------------------------------------------------------------- */

  const game = {
    state: null,
    settings: cleanSettings(load(SETTINGS_KEY)),
    paused: false,
    held: false,      // true while a menu or help dialog covers the board

    /* Every move of every player goes through here. Returns the engine's answer. */
    act(action) {
      if (game.paused) return { ok: false, error: 'The game is paused.', events: [] };
      const result = Rules.perform(game.state, action);
      if (result.ok) {
        store(SAVE_KEY, game.state);
        IT.UI.update(result.events, action);
      }
      schedule();
      return result;
    },

    newGame() { begin(game.settings, randomSeed()); },
    /* The same island and seats, with fresh dice and cards. */
    restart() { begin({ ...game.settings, players: game.state.settings.players, board: game.state.settings.board }, game.state.boardSeed); },

    setPaused(on) {
      if (game.state.phase === 'over') on = false;
      game.paused = on;
      IT.UI.update([]);
      schedule();
    },
    hold(on) { game.held = on; schedule(); },

    /* Players, board and opening wait for the next game. The rest applies at once. */
    setSetting(key, value) {
      game.settings = cleanSettings({ ...game.settings, [key]: value });
      store(SETTINGS_KEY, game.settings);
      if (['difficulty', 'pace', 'offers', 'sound'].includes(key)) {
        game.state.settings[key] = game.settings[key];
        store(SAVE_KEY, game.state);
      }
      if (key === 'sound') IT.Audio.setEnabled(game.settings.sound);
      IT.UI.update([]);
      schedule();
    }
  };

  const randomSeed = () => Math.floor(Math.random() * 2147483647);

  function begin(settings, boardSeed) {
    clearTimeout(timer);
    game.paused = false;
    game.state = S.create(settings, boardSeed, randomSeed());
    if (settings.opening === 'quick') {
      // Let the computer choose everyone's opening spots, the human's included.
      while (game.state.phase === 'setup') {
        Rules.perform(game.state, IT.AI.next(game.state, game.state.current));
      }
    }
    store(SAVE_KEY, game.state);
    IT.UI.newBoard();
    schedule();
  }

  /* ---- Computer players -------------------------------------------------------------------- */

  function schedule() {
    clearTimeout(timer);
    const state = game.state;
    if (!state || game.paused || game.held || state.phase === 'over') return;
    const rival = S.waitingOn(state).find(id => !state.players[id].human);
    if (rival === undefined) return;
    const action = IT.AI.next(state, rival);
    const pace = PACE[game.settings.pace] || 1;
    timer = setTimeout(() => {
      const result = game.act(action);
      if (!result.ok) {
        // Never expected: AI.next only returns legal moves. Recover instead of freezing.
        console.error('Rival move refused:', action, result.error);
        if (state.proposal) Rules.perform(state, { type: 'cancelTrade', player: state.proposal.from });
        game.act({ type: 'endTurn', player: state.current });
      }
    }, (THINK[action.type] || THINK.default) * pace);
  }

  /* ---- Start ---------------------------------------------------------------------------------- */

  function start() {
    IT.Audio.setEnabled(game.settings.sound);
    IT.UI.init(game);
    const saved = load(SAVE_KEY);
    if (looksPlayable(saved)) {
      try {
        game.state = saved;
        IT.UI.newBoard();
        schedule();
        return;
      } catch (e) {
        console.warn('The saved game could not be opened, so a new one was started.', e);
      }
    }
    game.newGame();
  }

  IT.game = game;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(globalThis.IT = globalThis.IT || {});
