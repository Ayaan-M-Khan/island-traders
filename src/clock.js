/* clock.js: the time that a player has for a turn.
 *
 * settings.timer says how many seconds a person has for a turn, 0 means no limit. There are two clocks. One
 * runs while the player whose turn it is has to do something. The other is for a question to other people, an offer
 * or the cards that a raid costs, and the clock of the turn rests until it is answered. Bots have no clock.
 *
 * The clocks are not part of the game. They run where the game runs: in the server, in the browser of the host, or of the only player.
 * When the time is over, main.js moves for whoever had to, and goes on with that until their turn has passed.
 * Guests are told the time with every message, and count down by themselves until the next one.
 *
 * Only time in which somebody could have played counts. So the clocks rest while the game is paused, while a menu
 * covers a game against the computer, while the line to the player is down, and while the browser here is asleep.
 */
(function (IT) {
  'use strict';

  const S = IT.State;
  const KEEP = 'island-traders-clock';
  /* All in milliseconds. The tests shorten them. */
  const times = {
    second: 1000,           // what settings.timer counts in
    lapse: 5000,            // no tick comes this late, so the page was asleep, and nobody could play
    tick: 1000,
    next: 600               // between two moves for somebody whose time is over, so that the others can follow
  };
  const OFFERS = 3;         // so many offers in a turn stop the clock. Otherwise somebody could go on for ever

  let game = null;
  const turn = { key: '', used: 0 }, question = { key: '', used: 0 };      // which turn or question it is, and the milliseconds so far
  let seen = null;          // the game that they belong to
  let running = null;       // one of the two, or null
  let at = 0;               // when we last looked
  let missed = false;       // the page was asleep, so the guests have counted on without us
  let timer = null;
  let heard = null;         // for a guest: what the host said last, and when
  let kept = null;          // the clocks of the page before a reload

  const visiting = () => !!game.state.online && IT.Room.isGuest();
  const people = state => (state.phase === 'over' ? [] : S.waitingOn(state).filter(id => state.players[id].human));

  /* Which clock counts at this moment, for whom, and how much time it gives them. Null if there is no limit. */
  function current() {
    const { state } = game, ids = people(state), time = (state.settings.timer || 0) * times.second, offer = IT.Room.times.offer;
    if (!ids.length) return null;
    const name = [state.online ? 'room' : 'solo', state.boardSeed, state.turn, state.setup.index].join();
    const asked = state.proposal && !ids.includes(state.proposal.from);
    if (!asked && state.phase !== 'discard') return time ? { clock: turn, key: name, ids, total: time } : null;
    // An online game never waits for ever for an answer to an offer.
    const total = time ? Math.min(time, offer) : asked && state.online ? offer : 0;
    return total ? { clock: question, key: [name, state.phase, state.proposalsMade].join(), ids, total } : null;
  }

  /* Add up the time since the last look, and see what counts from now on. */
  function look() {
    const { state } = game, now = Date.now(), gap = now - at;
    at = now;
    if (running) {
      running.used += Math.min(gap, times.lapse);
      if (running === question && state.proposalsMade > OFFERS) turn.used += Math.min(gap, times.lapse);
      if (gap > times.lapse) missed = true;
    }
    if (state !== seen) { seen = state; turn.key = question.key = ''; }
    const pick = current();
    if (pick && pick.clock.key !== pick.key) {
      const old = kept && [kept.turn, kept.question].find(c => c && c.key === pick.key);
      Object.assign(pick.clock, { key: pick.key, used: old && old.used > 0 ? old.used : 0 });
      if (old && pick.clock === turn) kept = null;
    }
    const rests = game.paused || (game.held && !state.online) || (state.online && !(pick && pick.ids.some(IT.Room.present)));
    running = pick && !rests ? pick.clock : null;
    return pick && { ...pick, left: Math.max(0, pick.total - pick.clock.used) };
  }

  /* Runs after every change to the game. Also called while the browser slows down the timers of a hidden page. */
  function touch() {
    clearTimeout(timer);
    if (visiting()) { running = null; return; }
    const now = look();
    if (running) timer = setTimeout(tick, now.left ? Math.min(now.left, times.tick) : times.next);
    if (missed) { missed = false; IT.Room.share([], null); }
  }
  function tick() {
    if (visiting()) return;
    const now = look();
    if (running && !now.left) game.timeUp(now.ids); else touch();
  }

  /* What the page shows: who has to act, and for how long still. If it is several people, it is about you, or the first
   * of them. Null without a limit. */
  function info() {
    if (!game || !game.state || !game.state.settings.timer) return null;
    const { state, seat } = game, ids = people(state), who = ids.includes(seat) ? seat : ids[0];
    if (who === undefined) return null;
    if (!visiting()) { const { left, total } = look(); return { seat: who, left, total }; }
    return heard && { seat: who, left: Math.max(0, heard.left - (heard.on ? Date.now() - heard.at : 0)), total: heard.total };
  }

  /* For the guests, and what a guest makes of it. */
  function tell() {
    const now = look();
    return now && { left: now.left, total: now.total, on: !!running };
  }
  function hear(said) {
    const { left, total, on } = said || {}, fine = n => Number.isFinite(n) && n >= 0 && n <= 600000;
    heard = fine(left) && fine(total) && total ? { left: Math.min(left, total), total, on: on === true, at: Date.now() } : null;
  }

  /* A reload does not give anybody more time. */
  function keep() {
    if (!game.state || visiting()) return;
    look();
    try { IT.Device.memory().setItem(KEEP, JSON.stringify({ turn, question })); } catch (e) { /* no storage */ }
  }

  IT.Clock = {
    init(controller) {
      game = controller;
      try { kept = JSON.parse(IT.Device.memory().getItem(KEEP)); } catch (e) { /* no storage */ }
      addEventListener('pagehide', keep);
      document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
    },
    info, touch, tick, times, keep,
    tell, hear              // for room.js
  };
})(globalThis.IT = globalThis.IT || {});
