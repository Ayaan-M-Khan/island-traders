/* room.js: playing with other people. Who sits where, the waiting room, and who may see what.
 *
 * One side, the host, runs the real game: the rules, the dice, the deck and the computer players. A guest's
 * browser only shows a picture of it. There are two kinds of hosts, and this file is the host's side of both:
 *
 *   a table     where the page came from server.js. The server runs this file too (see server/table.js), and everybody
 *               is a guest there. One of them has the chair: the one who opened the room, or whoever came after them.
 *               The chair decides about settings, start, pause and seats, by asking the table for it
 *   a browser   everywhere else. The player who opened the room is the host, sits in seat 0, and has the chair for
 *               ever. Without that page the game waits
 *
 * net.js carries the messages. REQUESTS and NEWS below list them, and that is where a new kind goes:
 *
 *   guest -> host   hello { v, name, token, again, open }   ask for a seat, or for the old one back. `again` is the token
 *                                              With `watch` they want no seat, and only look on, see "Looking on" below.
 *                                              of an earlier visit. `open` says what the room should be like, if it is new
 *                   act   { n, id, rev, action }   a move, the n-th. The host checks it like any other. The same id twice
 *                                              is one move. `rev` is the look at the game that it belongs to
 *                   look                       this page has missed something, and wants to see everything again
 *                   back                       take the seat back from the computer
 *                   bye                        leaving for good
 *                   say   { text, face }       something to read for everybody in the room, or one of the faces in FACES
 *                   vote  { yes }              after a game: once more, please
 *                   set, seed, level, bot, free, start, again, regroup, standin, pause, goon, option { n, id ... }
 *                                              only from the chair, and only at a table
 *   host -> guest   room  { seat, seats, settings, seed ... }  who sits where and what will be played, whenever that
 *                                              changes. From the settings and the seed every page makes the same island
 *                   game  { id, rev, view, done ... }  the game as that seat may see it, after every move.
 *                                              Another id means another game, and `done` is the last
 *                                              move of theirs that is in it. Of the log, only the lines
 *                                              after number `since` are sent, for it is most of the view.
 *                                              What never changes in a game, see LAND, comes only with the first look
 *                   no    { n, id, error }     a request was refused
 *                   note  { text }             something to read
 *                   talk  { lines, whole }     what somebody has said, or all of it for somebody who comes in
 *                   seal  { data }             a copy of the room that only the server can open, see server/table.js
 *                   bye   { reason }           no seat here, or the room has closed
 *
 * Both `room` and `game` say in `clock` how much time is left for the turn, see clock.js.
 *
 * Secrets stay with the host: State.viewFor() takes out other hands, cards and the deck before
 * anything is sent. Everything that arrives was written by somebody else's browser, so it is
 * cleaned before it is used, and a guest can only ever move for their own seat.
 *
 * info() is all the page needs to draw a room. It is null while playing alone.
 */
(function (IT) {
  'use strict';

  const S = IT.State;
  const VERSION = 3;                    // both sides must speak the same version
  /* All in milliseconds. The tests shorten them. */
  const times = {
    away: 20000,        // after this long without a player, the computer takes over
    answer: 7000,       // a guest waits this long for the host to answer a move
    offer: 30000,       // an offer that nobody answers for this long counts as turned down
    again: 5000,        // a host without any connection tries again after this long
    // At a table
    wait: 1000,         // what settings.wait counts in
    moment: 5000,       // if the game does not wait for anybody, a reload should still go unnoticed
    lobby: 180000       // a seat in the waiting room is kept this long. Somebody may be sending the code to friends
  };
  const WAITS = [60, 0, 30, 120, 300];  // seconds that a game waits for somebody who is away. The first one is usual
  const REMEMBERED = 30;                // requests of one guest that would be recognised if they came again
  const GAMES = 'island-traders-rooms', MOST_GAMES = 8, GAME_AGE = 14 * 86400000;      // the games to go on with
  const FACES = ['cheer', 'luck', 'nice', 'oh', 'hurry', 'thanks'];      // how chat.js draws them
  const TALK = 40, WORDS = 200;         // so many lines are kept, and a line has so many letters
  const BREATH = 10000, BURST = 6;      // nobody can say more than six things in ten seconds
  const SEATS_ASIDE = 10;               // so many may look on
  const GHOST = -1;                     // their seat
  const MOST = 40;                      // messages from one guest in a second. Nobody plays faster
  const LOG_LINES = 200;                // as many as the host keeps
  const LAND = ['tiles', 'ports', 'limits'];      // half of a view of the largest island
  const SOON = 120;                     // a slider changes much faster than the guests have to know
  const WAIT = 600000;                  // somebody whose code leads nowhere yet is let in if the room opens within ten minutes
  const RECENT = 1800000;               // half an hour. A room that we left before that is surely gone
  const KEEP = 'island-traders-room', NAME = 'island-traders-name', CLAIM = 'island-traders-host', HABIT = 'island-traders-house';
  /* There are six places for bots, and each has a name of its own. The others are for when people are called like that. */
  const BOTS = IT.SEATS.slice(1).map(s => s.name), SPARE = ['Juno', 'Pell', 'Wren', 'Odo', 'Tove', 'Nilo'];
  let game = null;
  let room = null;                      // null while playing alone
  let link = null;                      // the open connection from net.js

  /* ---- Small helpers ------------------------------------------------------------------------ */

  /* sessionStorage belongs to one tab and survives a reload. So a reload comes back to the same
   * seat, and two tabs can still be two different players. */
  function keep(value) {
    try {
      const store = IT.Device.memory();
      if (value) store.setItem(KEEP, JSON.stringify({ ...value, at: Date.now() })); else store.removeItem(KEEP);
    } catch (e) { /* no storage */ }
  }
  function kept() {
    try {
      const old = JSON.parse(IT.Device.memory().getItem(KEEP));
      return old && IT.Device.isApp() && Date.now() - old.at > RECENT ? null : old;      // an app remembers for ever
    } catch (e) { return null; }
  }

  const KINDS = ['open', 'human', 'computer'];      // who has a seat. A computer is called a bot in the page
  const textOf = value => (typeof value === 'string' ? value : '');
  /* Letters of any script, but nothing that could be markup or upset a line of text. "You" is what
   * every player calls themselves, so as a name it would make nonsense of the log. */
  function cleanName(name) {
    const plain = textOf(name).replace(/'/g, '’').replace(/[^\p{L}\p{M}\p{N} .’-]/gu, '').replace(/(\p{M}{2})\p{M}+/gu, '$1').replace(/\s+/g, ' ');
    const short = [...plain.trim()].slice(0, 14).join('').trim();
    return /[\p{L}\p{N}]/u.test(short) && !same(short, 'you') ? short : '';
  }
  function savedName() { try { return cleanName(localStorage.getItem(NAME)); } catch (e) { return ''; } }
  /* What the player at this screen wants to be called. It is remembered for the next time. */
  function ownName(name, fallback) {
    const own = cleanName(name);
    try { if (own) localStorage.setItem(NAME, own); } catch (e) { /* no storage */ }
    return own || fallback;
  }
  const secret = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join('');
  function same(a, b) { return a.toLowerCase() === b.toLowerCase(); }

  /* Plain data only, with nothing in any text that could be read as markup. */
  function clean(value, depth = 0) {
    if (typeof value === 'string') return value.slice(0, 300).replace(/[<>&"`]/g, '').replace(/'/g, '’');
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'boolean' || value === null) return value;
    if (typeof value !== 'object' || depth > 8) return null;
    if (Array.isArray(value)) return value.slice(0, 400).map(v => clean(v, depth + 1));
    return Object.fromEntries(Object.entries(value).filter(([k]) => /^\w{1,40}$/.test(k) && k !== '__proto__')
      .slice(0, 400).map(([k, v]) => [k, clean(v, depth + 1)]));
  }

  /* A value that this page knows, or else the first in the list. */
  const one = (value, list) => (list.includes(value) ? value : list[0]);
  /* What the host decides in the waiting room: everything about the island and the rules, and if bots fill the seats. */
  const allowed = settings => ({
    ...game.house(settings), fill: one((settings || {}).fill, [true, false]),
    ...(settings && settings.wait !== undefined && { wait: one(settings.wait, WAITS) })      // only at a table
  });
  const someLevels = levels => BOTS.map((name, place) => one((levels || [])[place], IT.LEVELS));

  /* A new room begins with what this host chose for the last one. The first one has the island of the game against the
   * computer, and four seats. */
  function habits() {
    let last = null;
    try { last = JSON.parse(localStorage.getItem(HABIT)); } catch (e) { /* no storage */ }
    const { settings, levels } = last && last.settings ? last : { settings: { ...game.settings, players: 4 }, levels: game.settings.levels };
    return { settings: allowed(settings), levels: someLevels(levels) };
  }
  function remember({ settings, levels } = room) {
    try { localStorage.setItem(HABIT, JSON.stringify({ settings, levels })); } catch (e) { /* no storage */ }
  }

  const redraw = () => { if (game.state) IT.UI.update([]); };
  /* Once more, unless this page has left the room by then. */
  function later(run, ms) {
    const mine = room;
    clearTimeout(room.again);
    room.again = setTimeout(() => { if (room === mine) run(); }, ms);
  }
  const isHost = () => !!room && room.role === 'host';
  const isGuest = () => !!room && room.role === 'guest';
  const are = kind => room.seats.filter(s => s.kind === kind);
  const lost = s => s.kind === 'human' && !s.connected;
  /* The seat of the person at the host's own screen. A table has nobody like that. */
  const own = () => (room.table ? -1 : 0);
  /* The seat that has the chair. */
  const chair = () => (isHost() ? (room.table ? room.seats.indexOf(room.chair) : 0) : room.chair || 0);
  /* Does this page decide? And does it have to ask the table for it? */
  const leads = () => isHost() || (isGuest() && !!room.table && (room.seat === null ? !!room.opens : room.seat === chair()));
  const far = () => isGuest() && leads();

  /* ---- What the page shows ------------------------------------------------------------------- */

  function info() {
    if (!room) return null;
    const { code, seat, error, seats, settings, seed, levels, table } = room, { role } = room, first = chair(), leading = leads(), status = role === 'host' ? hostStatus() : room.status;
    return {
      role: leading ? 'host' : 'guest', // who has the chair of a table is the 'host' for the page as well
      status,                           // opening | lobby | playing | reconnecting | failed
      error, code, seat, settings, seed,      // error is a sentence, or ''. The seed belongs to the island of the next game
      asleep: room.why === 'asleep',    // the host does not answer, but may be back at any moment
      pending: role === 'guest' && !!room.waiting,      // a move is on its way, and the host has not answered yet
      lines: room.lines || [], watchers: room.role === 'host' ? (room.aside || []).map(w => w.name) : room.watchers || [], watching: seat === GHOST,
      link: /^http/.test(location.protocol) && code ? location.href.split('#')[0] + '#join-' + code : '',
      canStart: leading && status === 'lobby' && seats.filter(s => s.connected || (s.kind === 'human' && settings.fill)).length > 1,      // one person and a bot are enough
      seats: seats.map((s, i) => ({
        seat: i, kind: s.kind, name: s.name, connected: !!s.connected, away: !!s.away, host: i === first, you: i === seat, vote: !!s.vote,
        level: s.kind !== 'computer' ? null : role === 'host' ? levels[s.place] : s.level,      // how well a bot plays
        ...(table && { until: s.until || 0 })      // the game waits for them until then
      })),
      // `pause` is the name of whoever has paused the game. `keeps`: does the room outlive a restart of the server?
      ...(table && { table: true, pause: room.pause || '', keeps: room.keeps, lost: room.why === 'forgotten' })
    };
  }

  /* A running game goes on without the meeting point: the lines to the guests stay open. */
  const hostStatus = () => (room.started ? 'playing' : { open: 'lobby', failed: 'failed' }[room.line] || 'opening');

  /* The code in a link somebody sent: .../#join-K7M2Q */
  function invite() {
    const found = /^#join-(\w+)$/.exec(location.hash);
    return found ? IT.Net.cleanCode(found[1]) : '';
  }

  /* ---- The host's side ------------------------------------------------------------------------- */

  const openSeat = () => ({ kind: 'open', name: '', connected: false });
  const seatOf = peer => room.seats.findIndex(s => s.peer && s.peer === peer);

  /* A bot for the first place without one. Its level is the one that was chosen for this place before. */
  function newBot() {
    const place = BOTS.findIndex((name, i) => !room.seats.some(s => s.place === i));
    if (place < 0) return openSeat();         // six bots at most. The table asks for a seventh before the first person is in
    return { kind: 'computer', name: botName(place), place, connected: true };
  }
  const botName = place => [BOTS[place], ...SPARE].find(name => !room.seats.some(s => same(s.name, name)));

  /* People first, then bots, then free seats. The game begins like that, so nobody changes colour then. People come before
   * bots, also when it is about a name. With `fill`, a bot has every seat that nobody else has. */
  function arrange() {
    const { players, fill } = room.settings;
    room.seats = [...are('human'), ...are('computer')].slice(0, players);
    while (room.seats.length < players) room.seats.push(fill ? newBot() : openSeat());
    for (const bot of are('computer')) if (are('human').some(s => same(s.name, bot.name))) bot.name = botName(bot.place);
  }

  function open(name) {
    leave();
    name = ownName(name, 'Host');
    room = {
      role: 'host', line: 'opening', code: IT.Net.makeCode(), seat: 0, error: '', started: false,
      ...habits(), seed: game.randomSeed(), seats: [{ kind: 'human', name, connected: true }]
    };
    const mine = room, { wait } = room.settings;
    delete room.settings.wait;
    arrange();
    claim();
    save();
    redraw();
    // If the page came from a server that runs games, the room goes there. Otherwise it stays here.
    IT.Net.findTables().then(found => {
      if (room !== mine) return;
      if (found) openTable({ ...room, settings: { ...room.settings, wait: one(wait, WAITS) } }, found.keeps); else listen();
    });
  }
  function openTable({ seats, settings, levels, seed }, keeps) {
    const { pace, offers } = game.settings;
    room = { ...visitor(IT.Net.makeCode(), seats[0].name, secret()), table: true, keeps, opens: { settings, levels, seed, pace, offers } };
    call();
    save();
    redraw();
  }

  /* The server calls this once for every table. */
  function serve(code) {
    room = {
      role: 'host', table: true, line: 'opening', code, seat: null, error: '', started: false, begun: false, chair: null, pause: '', rev: 0,
      settings: allowed({ wait: WAITS[0] }), levels: someLevels(), seed: game.randomSeed(), seats: []
    };
    arrange();
    listen();
  }

  /* A room can only be open in one tab. Somebody who duplicates the tab goes on in the new one, so every other
   * tab of this browser hears about it, and gives in. */
  function claim() { try { localStorage.setItem(CLAIM, room.code + ' ' + secret()); } catch (e) { /* no storage */ } }
  function claimed({ key, newValue }) {
    if (isHost() && key === CLAIM && newValue && newValue.startsWith(room.code + ' ')) shut(MOVED);
  }
  const MOVED = 'You opened this room again in another tab, so it has closed here.';

  function listen() {
    const mine = room, pace = new Map();      // guest -> how much they have said in this second
    link = IT.Net.host({
      code: room.code,
      onStatus(status, error, why) {
        if (room !== mine) return;
        if (why === 'moved') return shut(MOVED);
        Object.assign(room, { line: status, error: error || '', why });
        if (status === 'failed' && room.started) later(listen, times.again);
        redraw();
      },
      onMessage(peer, data) {
        if (room !== mine) return;
        const now = Date.now(), said = pace.get(peer) || { n: 0, since: now };
        if (now - said.since > 1000) Object.assign(said, { n: 0, since: now });
        pace.set(peer, said);
        if (++said.n <= MOST) fromGuest(peer, clean(data)); else { link.drop(peer); gone(seatOf(peer)); }
        game.catchUp();
      },
      onLeave(peer) { pace.delete(peer); if (room === mine && !left(peer)) gone(seatOf(peer)); },
      onBeat() { if (room === mine) game.catchUp(); }
    });
  }

  /* What a guest may ask for, each with the seat that it comes from. `chair`: only from whoever has the chair of a table. */
  const REQUESTS = {
    hello: { run(seat) { Object.assign(room.seats[seat], { told: null, asked: 0 }); takeBack(seat); shareRoom(); if (room.started) sendGame(seat, [], null); } },      // we were away
    bye: { run: seat => gone(seat, true) },
    back: { run: takeBack },
    look: { run(seat) { room.seats[seat].told = null; if (room.started) sendGame(seat, [], null); } },
    act: { run: actOf },
    say: { run: (seat, msg) => hear(room.seats[seat], msg) },
    vote: { run: (seat, { yes }) => vote(seat, yes === true) },

    set: { chair: true, run: (seat, { key, value }) => set(key, value) },
    seed: { chair: true, run(seat, { seed }) { if (!room.started && isSeed(seed)) { room.seed = seed; shareSoon(); } } },
    level: { chair: true, run: (seat, { seat: bot, level }) => setLevel(bot, level) },
    bot: { chair: true, run: () => addBot() },
    free: { chair: true, run(seat, { seat: other, name }) { if (room.seats[other] && room.seats[other].name === name) free(other); } },
    start: { chair: true, run: () => start() },
    again: { chair: true, run: () => again(game.state) },
    regroup: { chair: true, run: () => regroup() },
    standin: { chair: true, run: (seat, { seat: other }) => standIn(other) },
    pause: { chair: true, run(seat, { on }) { if (room.started && game.state.phase !== 'over') { room.pause = on === true ? room.seats[seat].name : ''; shareRoom(); } } },
    goon: { chair: true, run: () => goOn() },
    option: { chair: true, run(seat, { key, value }) { if (['pace', 'offers'].includes(key)) game.setSetting(key, value); } }
  };
  const isSeed = n => Number.isInteger(n) && n >= 0 && n < 2 ** 31;

  function fromGuest(peer, msg) {
    if (!msg) return;
    const seat = seatOf(peer), kind = textOf(msg.t), looker = (room.aside || []).find(w => w.peer === peer);
    if (looker) return fromAside(looker, kind, msg);
    if (seat <= own()) { if (kind === 'hello') { if (msg.watch === true) lookOn(peer, msg); else welcome(peer, msg); } return; }
    const request = Object.hasOwn(REQUESTS, kind) ? REQUESTS[kind] : null, s = room.seats[seat];
    if (!request || (request.chair && !room.table)) return;
    if (!request.chair) return request.run(seat, msg, peer);
    s.asked = msg.n;
    if (s !== room.chair) { link.send(peer, { t: 'no', id: msg.id, error: `Only ${room.chair ? room.chair.name : 'the host'} can do that.` }); return shareRoom(); }
    if (!before(s, msg.id)) { note(s, msg.id, ''); request.run(seat, msg, peer); }
  }

  /* Requests that were answered already. A page repeats one if the line broke before it heard the answer. */
  const before = (s, id) => (textOf(id) ? (s.acted || []).find(([known]) => known === id) : null);
  function note(s, id, error) { if (textOf(id)) s.acted = [...s.acted || [], [id.slice(0, 60), error]].slice(-REMEMBERED); }

  function actOf(seat, { n, id, rev, late, action }, peer) {
    const s = room.seats[seat], known = before(s, id), old = Number.isInteger(rev) && rev !== (room.rev || 0);
    takeBack(seat);
    s.done = n;
    if (known) { if (known[1]) link.send(peer, { t: 'no', n, error: known[1] }); else sendGame(seat, [], null); return; }
    // A move for a game that has changed since may still be fine. But not if it has been on its way through a broken line, or
    // if this page has seen more of the game than there is, which happens if the server had to take an older copy.
    const result = !room.started ? { ok: false, error: 'The game has not started yet.' }
      : old && (late || rev > room.rev) ? { ok: false, error: 'The game has gone on since. Please try again.' } : game.actFor(seat, action);
    note(s, id, result.ok ? '' : result.error);
    if (result.ok) return save();
    if (old && room.table) { s.told = null; sendGame(seat, [], null); }
    link.send(peer, { t: 'no', n, error: result.error });
  }

  /* Say goodbye, give it a moment to arrive, and hang up. */
  function dismiss(peer, reason) {
    const last = link;
    last.send(peer, { t: 'bye', reason });
    setTimeout(() => last.drop(peer), 500);
  }

  /* Which seat does this person get? Their old one, or else a free one, or the one of the last bot. At a table a name is not
   * enough to get a seat back, because then anybody could look at the cards of somebody who has lost the connection. */
  function findSeat(name, token, again) {
    const find = test => room.seats.findLastIndex((s, i) => i > own() && test(s));
    return [
      s => token && s.token === token,
      s => room.table ? again && s.token === again && !s.connected : lost(s) && same(s.name, name),
      s => s.kind === 'open',
      s => s.kind === 'computer' && !s.token,      // the owner of a token may be on the way back, see start()
      s => s.kind === 'computer',
      s => (s.away && !s.token) || (s.left && !s.connected)      // whoever sat there has left for good
    ].map(find).find(i => i > own());
  }

  function welcome(peer, msg) {
    if (msg.v !== VERSION) {
      return dismiss(peer, msg.v > VERSION ? 'The host plays with an older version of the game. Ask them to reload their page, and try again.'
        : 'Your page has an older version of the game than the host. Reload the page and try again.');
    }
    const name = cleanName(msg.name) || 'Guest', token = textOf(msg.token), again = textOf(msg.again);
    if (room.table && !room.begun) prepare(msg.open || {});
    const s = room.seats[findSeat(name, token, again)], alone = room.table && !here().length;
    if (!s) return dismiss(peer, room.started ? 'That game has started, and there is no bot in it to take over from. Try again when it is over.' : 'Every seat in that room is taken.');
    const from = s.name, known = s.kind === 'human' && ((token && s.token === token) || (again && s.token === again) || (!room.table && same(from, name)));
    clearTimeout(s.timer);
    if (s.peer) dismiss(s.peer, 'You have joined this room again in another window, so it has closed here.');
    if (!known) s.name = unused(name);
    Object.assign(s, { kind: 'human', place: null, peer, token, connected: true, away: false, done: 0, told: null, ...(!known && { vote: false }) });
    if (room.table) {
      Object.assign(s, { asked: 0, left: false, late: false, until: 0 });
      if (!known) s.acted = [];
      if (alone) for (const other of room.seats) if (lost(other) && !other.away) { if (other.left) setTimeout(overdue, 0, other); else expect(other); }      // nobody could miss them until now
    }
    if (!room.started) arrange();
    const seat = room.seats.indexOf(s), player = room.started && game.state.players[seat], missed = player && (!player.human || !known);
    if (player) Object.assign(player, { name: s.name, human: true, level: 'normal' });
    if (room.table) takeChair(s);
    shareRoom();
    retell(peer);
    if (!player) return;
    if (missed) announce(known ? `${s.name} is back.` : `${s.name} has joined and takes over from ${from}.`, seat);
    sendGame(seat, [], null);
    game.carryOn();
  }

  /* Two players called Sam would be confusing, and so would a second Mako. Only in the waiting room a bot still takes another name. */
  function unused(name) {
    const base = [...name].slice(0, 12).join('').trim(), taken = () => (room.started ? room.seats : are('human')).some(s => same(s.name, name));
    for (let i = 2; taken(); i++) name = base + ' ' + i;
    return name;
  }

  function gone(seat, forGood) {
    if (!(seat > own())) return;
    const s = room.seats[seat];
    Object.assign(s, { connected: false, peer: null });
    const mine = room;
    setTimeout(() => { if (room === mine) tally(); }, forGood ? 0 : times.moment);
    if (room.table) { s.left = !!forGood; if (forGood) return overdue(s); }      // the token stays, for they may go on another day
    if (forGood) { s.token = null; giveUp(s); } else expect(s);
    shareRoom();
  }
  /* Somebody who reloads the page, or drives through a tunnel, gets a moment to come back. */
  function expect(s) {
    const mine = room, { wait } = room.settings;
    const time = !room.table ? times.away : !room.started ? times.lobby : wait ? wait * times.wait : times.moment, due = Date.now() + time;
    clearTimeout(s.timer);
    if (room.table) { s.until = due; s.late = false; }
    s.timer = setTimeout(() => {
      if (room !== mine || !room.seats.includes(s) || s.connected) return;
      // Much too late? Then this page was asleep, and they had no chance to come back.
      if (!room.table && Date.now() - due > times.away / 4) return expect(s);
      if (room.table) return overdue(s);
      giveUp(s);
      shareRoom();
    }, time);
  }
  function giveUp(s) {
    const seat = room.seats.indexOf(s);
    if (room.started) return standIn(seat);
    room.seats[seat] = openSeat();
    arrange();
  }

  /* ---- Only at a table: the chair, and waiting for people ---- */

  const here = () => room.seats.filter(s => s.kind === 'human' && s.connected);
  /* Those without whom the game does not go on: their line is down, and nobody plays for them. */
  const awaited = () => (room.started && game.state.phase !== 'over' ? room.seats.filter(s => lost(s) && !s.away) : []);

  /* The first guest says what the room should be like. */
  function prepare({ settings, levels, seed, pace, offers }) {
    Object.assign(room, { begun: true, settings: allowed({ wait: WAITS[0], ...settings }), levels: someLevels(Array.isArray(levels) ? levels : []) });
    if (isSeed(seed)) room.seed = seed;
    game.setSetting('pace', pace);
    game.setSetting('offers', offers);
    room.seats = [];
    arrange();
  }

  /* The time of somebody who is away is over, or they have left. If nobody else is there, everything stays as it is until
   * somebody comes back. That is how a game can go on another day. */
  function overdue(s) {
    if (!room.seats.includes(s) || s.connected) return;
    clearTimeout(s.timer);
    s.until = 0;
    if (here().length) {
      passChair(s);
      if (!room.started) giveUp(s);
      else if (room.settings.fill) standIn(room.seats.indexOf(s));
      else s.late = true;               // no bots: the game waits, until the chair decides
    }
    shareRoom();
  }

  /* When the chair is gone, the next person who is there gets it. */
  function passChair(from) {
    if (from !== room.chair) return;
    const at = room.seats.indexOf(from), next = [...room.seats.slice(at + 1), ...room.seats.slice(0, at)].find(s => s.kind === 'human' && s.connected);
    if (next) lead(next);
  }
  /* Somebody has come in. Was the chair free? */
  function takeChair(s) {
    const { chair } = room;
    if (chair === s || (chair && room.seats.includes(chair) && (chair.connected || chair.until > Date.now()))) return;
    if (chair) lead(s); else room.chair = s;
  }
  function lead(s) {
    room.chair = s;
    const text = `${s.name} is the host now.`;
    if (room.started) announce(text); else broadcast({ t: 'note', text });
  }

  /* Without those who are away. The computer plays for them, also in a room without bots: the chair wants it so. */
  function goOn() {
    if (far()) return order('goon');
    if (!room.table || !room.started) return;
    room.pause = '';
    for (const s of awaited()) standIn(room.seats.indexOf(s));
    shareRoom();
  }
  /* For a guest with the chair. */
  function pause(on) {
    if (!far()) return;
    if (!on && !room.pause) return order('goon');
    order('pause', { on });
  }

  /* Pause the game while somebody is missed, or if the chair wants it, and go on afterwards. */
  function settle() {
    if (!room.started) return;
    const on = game.state.phase !== 'over' && (!!room.pause || !here().length || (room.settings.wait ? awaited().length > 0 : awaited().some(s => s.late)));
    if (on !== !!game.paused) game.setPaused(on);
  }

  /* To everybody in the room. */
  function broadcast(message, except) {
    room.seats.forEach((s, i) => { if (s.peer && i !== except) link.send(s.peer, message); });
    for (const w of room.aside || []) link.send(w.peer, message);
  }

  /* ---- Talking, and playing once more ---- */

  /* Somebody in a seat, or looking on, says something. What it is has been through clean() already. */
  function hear(s, { text, face }) {
    const now = Date.now(), said = textOf(text).replace(/\s+/g, ' ').trim().slice(0, WORDS);
    if (!said && !FACES.includes(face)) return;
    s.spoke = (s.spoke || []).filter(at => now - at < BREATH);
    if (s.spoke.length >= BURST) return s.peer ? link.send(s.peer, { t: 'note', text: 'One moment, please. That was a lot at once.' }) : IT.UI.toast('One moment, please. That was a lot at once.');
    s.spoke.push(now);
    const line = { id: room.said = (room.said || 0) + 1, name: s.name, seat: room.seats.indexOf(s), ...(said ? { text: said } : { face }) };
    room.lines = [...room.lines || [], line].slice(-TALK);
    broadcast({ t: 'talk', lines: [line] });
    redraw();
  }
  function retell(peer) { if (room.lines) link.send(peer, { t: 'talk', lines: room.lines, whole: true }); }
  function say(what) {
    if (isGuest()) { if (room.seat !== null && link) link.send({ t: 'say', ...what }); } else if (isHost() && !room.table) hear(room.seats[0], clean(what));
  }

  /* After a game anybody may ask for another one, in the same seats and on the same island. It begins as soon as more than
   * half of the people who are there want it. Whoever has the chair need not wait for that, see again(). */
  function vote(seat, yes = true) {
    if (isGuest()) { if (room.seat >= 0 && link) link.send({ t: 'vote', yes }); return; }
    if (!isHost() || !room.started || game.state.phase !== 'over' || !room.seats[seat]) return;
    room.seats[seat].vote = yes;
    if (!tally()) shareRoom();
  }
  /* This also has to be asked again when somebody has left. */
  function tally() {
    if (!isHost() || !room.started || game.state.phase !== 'over') return false;
    const people = here(), enough = people.filter(s => s.vote).length * 2 > people.length;
    if (enough) again(game.state);
    return enough;
  }

  /* ---- Looking on ---- */

  /* Somebody who only watches has no seat and is asked for nothing, and sees what everybody at the table can see. To the
   * others they are a name in the list. They stand in `aside`, and in their own page their seat is GHOST. */
  function lookOn(peer, msg) {
    if (msg.v !== VERSION) return dismiss(peer, 'Your page has another version of the game than the host. Reload the page and try again.');
    if (room.table && !room.begun) return dismiss(peer, 'There is no open room with this code.');
    const aside = room.aside = room.aside || [], token = textOf(msg.token), old = aside.find(w => token && w.token === token);
    if (old) { aside.splice(aside.indexOf(old), 1); link.drop(old.peer); }      // in this order, because drop() may call left()
    if (aside.length >= SEATS_ASIDE) return dismiss(peer, 'As many people as possible are looking on already.');
    const base = cleanName(msg.name) || 'Guest', taken = name => [...room.seats, ...aside].some(s => same(s.name, name));
    let name = base;
    for (let i = 2; taken(name); i++) name = [...base].slice(0, 12).join('').trim() + ' ' + i;
    const w = { peer, name, token, told: null };
    aside.push(w);
    shareRoom();
    retell(peer);
    if (room.started) sendTo(w, GHOST, [], null);
    IT.UI.toast(`${name} is looking on.`);
  }
  function fromAside(w, kind, msg) {
    if (kind === 'say') return hear(w, msg);
    if (kind === 'bye') { left(w.peer); return; }
    if (kind !== 'look' && kind !== 'hello') return;
    w.told = null;
    if (kind === 'hello') { shareRoom(); retell(w.peer); }
    if (room.started) sendTo(w, GHOST, [], null);
  }
  /* Was it one of them who has gone? */
  function left(peer) {
    const at = (room.aside || []).findIndex(w => w.peer === peer);
    if (at < 0) return false;
    room.aside.splice(at, 1);
    shareRoom();
    return true;
  }

  /* ---- The computer in the place of somebody ---- */

  /* The computer plays for somebody who is away, until they come back. */
  function standIn(seat) {
    if (far()) return order('standin', { seat });
    if (!isHost() || !room.started || !(seat > own()) || !room.seats[seat]) return;
    const player = game.state.players[seat];
    if (!player.human || game.state.phase === 'over') return;
    clearTimeout(room.seats[seat].timer);
    room.seats[seat].away = true;
    player.human = false;
    shareRoom();
    announce(player.name + ' is away, so the computer plays for them.');
    game.carryOn();
  }
  function takeBack(seat) {
    const s = room.seats[seat];
    if (!room.started || !s.away) return;
    s.away = false;
    game.state.players[seat].human = true;
    shareRoom();
    announce(s.name + ' is back.');
    game.carryOn();
  }

  /* News about people rather than moves. It goes into the log, and pops up on every other screen. */
  function announce(text, except) {
    IT.Rules.help.log(game.state, null, text, 'info');
    newer();
    IT.UI.toast(text);
    room.seats.forEach((s, i) => { if (i !== except) sendGame(i, [], null, text); });
    for (const w of room.aside || []) sendTo(w, GHOST, [], null, text);
    save();
    redraw();
  }

  /* ---- Before and after a game: only the host decides here ---- */

  /* A person is asked to leave. A bot just goes, and `fill` with it, or it would be back at once. */
  function free(seat) {
    if (far()) return order('free', { seat, name: room.seats[seat] && room.seats[seat].name });
    if (!isHost() || !(seat > own()) || !room.seats[seat] || room.seats[seat] === room.chair) return;
    if (room.started) { if (room.table) clearSeat(room.seats[seat]); return; }
    const { kind, peer, timer } = room.seats[seat];
    clearTimeout(timer);
    room.seats[seat] = openSeat();
    if (kind === 'computer') { room.settings.fill = false; remember(); }
    if (peer) dismiss(peer, 'The host has given your seat to somebody else.');
    arrange();
    shareRoom();
  }
  /* In a game at a table: this person is out, and the seat is for whoever comes next. */
  function clearSeat(s) {
    if (s.kind !== 'human') return;
    const { peer } = s;
    if (peer) dismiss(peer, 'The host has given your seat to somebody else.');
    Object.assign(s, { connected: false, peer: null, token: null, left: true });
    overdue(s);
  }
  /* One more bot, on a free seat. */
  function addBot() {
    if (far()) return order('bot');
    const seat = isHost() && !room.started ? room.seats.findIndex(s => s.kind === 'open') : -1;
    if (seat < 0) return;
    room.seats[seat] = newBot();
    shareRoom();
  }
  /* How well a bot plays. This can be changed during a game as well. */
  function setLevel(seat, level) {
    if (far()) {
      const bot = room.seats[seat], last = habits();
      if (!bot || bot.kind !== 'computer' || !IT.LEVELS.includes(level)) return;
      bot.level = level;
      if (bot.place !== null) last.levels[bot.place] = level;
      remember({ ...last, settings: room.settings });
      return order('level', { seat, level });
    }
    const s = isHost() && room.seats[seat];
    if (!s || s.kind !== 'computer' || !IT.LEVELS.includes(level)) return;
    room.levels[s.place] = level;
    remember();
    shareRoom();
    if (!room.started) return;
    game.state.players[seat].level = level;
    share([], null);
    game.carryOn();
  }
  /* Any of the settings that allowed() knows. Values that it does not know change nothing. */
  function set(key, value) {
    if (!leads() || typeof key !== 'string' || !Object.hasOwn(room.settings, key) || allowed({ ...room.settings, [key]: value })[key] !== value) return;
    if (room.started && key !== 'wait') return;
    if (key === 'players' && value < are('human').length) return;      // everyone who has joined keeps a seat
    if (far()) {                        // show it at once, as the table will do the same
      room.settings[key] = value;
      remember({ ...habits(), settings: room.settings });
      order('set', { key, value });
      return redraw();
    }
    if (room.started) { room.settings.wait = value; return shareRoom(); }
    if (key === 'fill' && !value) room.seats = are('human');
    room.settings[key] = value;
    arrange();
    remember();
    shareSoon();
  }
  /* Another island with the same settings. */
  function reseed() {
    if (!leads() || room.started) return;
    room.seed = game.randomSeed();
    if (far()) { order('seed', { seed: room.seed }); return redraw(); }
    shareSoon();
  }

  /* Everybody in the room has a seat in the game, in the same order. The computer plays for people who are away. */
  function seatList() {
    return room.seats.map(s => {
      clearTimeout(s.timer);
      s.away = lost(s);
      return { name: s.name, human: s.kind === 'human' && !s.away, level: room.levels[s.place] };
    });
  }

  /* Only those who play come along, and free seats stay behind. Somebody whose line is down at this moment is not one of
   * them. With `fill` a bot has their seat and gives it back when they return. Otherwise they are left out. */
  function start() {
    if (!room || !info().canStart) return;
    if (far()) return order('start');
    room.seats.forEach((s, i) => { if (lost(s) && room.settings.fill) room.seats[i] = { ...newBot(), token: s.token }; });
    room.seats = room.seats.filter(s => s.connected);
    room.started = true;
    game.beginOnline(room.settings, seatList(), room.seed);
  }
  /* The same seats on the same island once more. */
  function again(land) { if (far()) order('again'); else if (isHost() && room.started) game.beginOnline(room.settings, seatList(), land.boardSeed, land); }
  /* Everyone back to the waiting room, where the settings can be changed for another game. */
  function regroup() {
    if (far()) return order('regroup');
    if (!isHost() || !room.started) return;
    room.started = false;
    room.pause = '';
    room.seed = game.randomSeed();
    room.seats = room.seats.filter(s => s.connected || (s.token && !s.left));       // the others have left for good
    for (const s of room.seats) {
      clearTimeout(s.timer);
      s.away = s.vote = false;
      if (lost(s)) expect(s);
      if (s.kind === 'computer') s.token = null;
    }
    arrange();
    shareRoom();
    game.goSolo();
    IT.Dialogs.open('online');
  }

  function shareRoom() {
    const { code, settings, seed, table } = room, status = room.started ? 'playing' : 'lobby', clock = room.started ? IT.Clock.tell() : null;
    const seats = info().seats.map(({ kind, name, level, connected, away, until, vote }, i) => ({
      kind, name, level: level || undefined, connected, away: away || undefined, vote: vote || undefined,
      ...(table && { place: room.seats[i].place, left: until ? Math.max(0, until - Date.now()) : undefined })
    }));
    const more = table && { table: true, chair: chair(), pause: room.pause, keeps: IT.Room.keeps };
    const tell = (s, seat) => { if (s.peer) link.send(s.peer, { t: 'room', seat, status, code, settings, seed, clock, seats, watchers: (room.aside || []).map(w => w.name), ...more, ...(table && { asked: s.asked }) }); };
    room.seats.forEach(tell);
    for (const w of room.aside || []) tell(w, GHOST);
    if (table) settle();
    save();
    redraw();
  }

  /* The host sees every step at once, and the guests get the last of several. */
  function shareSoon() {
    const mine = room;
    if (!room.soon) room.soon = setTimeout(() => { mine.soon = null; if (room === mine) shareRoom(); }, SOON);
    save();
    redraw();
  }

  /* Is the player in this seat there, or the computer in their place? */
  const present = seat => isHost() && !!room.seats[seat] && room.seats[seat].connected;

  const sendGame = (seat, events, action, news) => sendTo(room.seats[seat], seat, events, action, news);
  function sendTo(s, seat, events, action, news) {
    const { peer, done } = s;
    if (!peer) return;
    const view = S.viewFor(game.state, seat), newest = view.log.length ? view.log[view.log.length - 1].id : 0;
    const first = s.told === null, since = first || s.told > newest ? 0 : s.told;      // a log that begins again is sent in full
    view.log = view.log.filter(line => line.id > since);
    s.told = newest;
    if (!first) for (const key of LAND) delete view[key];
    link.send(peer, {
      t: 'game', id: room.id, rev: room.rev || 0, paused: game.paused, done, since, news: news || '', clock: IT.Clock.tell(), view, events: S.eventsFor(events, seat),
      action: action ? { type: action.type, player: action.player } : null
    });
  }

  /* There is something new to see in the game. */
  function newer() { room.rev = (room.rev || 0) + 1; }

  /* main.js calls this after every change to the game, and for a new one. */
  function share(events, action, another) {
    if (!isHost() || !room.started) return;
    if (another) {
      room.id = secret();
      for (const s of room.seats) { s.told = null; s.vote = false; }
      for (const w of room.aside || []) w.told = null;
      shareRoom();
    }
    newer();
    room.seats.forEach((s, i) => sendGame(i, events, action));
    for (const w of room.aside || []) sendTo(w, GHOST, events, action);
    save();
    if (room.table && game.state.phase === 'over') settle();
  }

  /* ---- The guest's side ---------------------------------------------------------------------------- */

  /* `patience` says for how long a room that is not there may still turn up. */
  const visitor = (code, name, token, patience = 0) => ({
    role: 'guest', status: 'opening', code, seat: null, error: '', seats: [], settings: {}, name, token, started: false,
    until: Date.now() + patience, calls: 0, why: '',
    page: secret(), rev: 0,             // for the ids of requests, and the last look at the game
    sent: 0, waiting: null,             // moves so far, and the timer of the one that the host has not answered yet
    asked: 0, unsure: null              // requests of the chair so far, and a move of which we do not know if it has arrived
  });
  /* `more`: what is known about a room in which this browser was before. */
  function join(code, name, token, patience = 0, more = {}) {
    leave();
    name = ownName(name, 'Guest');
    code = IT.Net.cleanCode(code);
    const before = games().find(g => g.code === code);
    room = { ...visitor(code, name, token || secret(), patience), ...(before && { again: before.token, seal: before.seal }), ...more };
    if (!code) { room.status = 'failed'; room.error = 'A room code has 5 letters and numbers.'; return redraw(); }
    call();
    save();
    redraw();
  }

  function call() {
    const mine = room;
    link = IT.Net.join({
      code: room.code,
      table: () => !!mine.table,        // then the server is the only way
      hello: () => ({ open: mine.opens && mine.token, seal: mine.seal, table: mine.table }),
      onStatus(status, error, why) {
        if (room !== mine) return;
        settled();
        room.why = why;
        if (status === 'failed' && why === 'taken' && room.opens) { room.code = IT.Net.makeCode(); return call(); }      // somebody else has it. That hardly ever happens
        if (status === 'failed' && room.seat === null && Date.now() < room.until) {
          if (why === 'none' && room.calls > 3) { Object.assign(room, { error: IT.Net.SAY.asleep, why: 'asleep' }); redraw(); }
          return later(call, Math.min(300 * 2 ** room.calls++, 8000));
        }
        room.error = error || '';
        if (status === 'open') {
          room.asked = 0;
          link.send({ t: 'hello', v: VERSION, name: room.name, token: room.token, again: room.again, open: room.opens, watch: room.watch || undefined });
          // A move that went out when the line broke. The host knows its id if it has arrived.
          if (room.unsure && room.table) link.send({ ...room.unsure, late: true });
          return;
        }
        if (status === 'failed' && room.table && (why === 'none' || why === 'forgotten')) {
          // After a restart of the server somebody else may be about to bring their copy of the room.
          if (Date.now() < room.until && room.calls < 4) return later(call, 300 * 2 ** room.calls++);
          Object.assign(room, { status: 'failed', why: 'forgotten', error: IT.Net.SAY.forgotten });
          forget(room.code);
          return redraw();
        }
        // The host may have switched to another app to send this very code. So try again, without a word.
        if (status === 'failed' && why === 'none' && room.seat === null && Date.now() < (room.quiet = room.quiet || Date.now() + WAIT)) later(call, 5000);
        room.status = status === 'failed' ? 'failed' : room.seat === null ? 'opening' : 'reconnecting';
        redraw();
      },
      onMessage(data) {
        if (room !== mine) return;
        try {
          if (data && data.t === 'seal') sealed(data); else fromHost(clean(data));
          if (room === mine) save();
        } catch (e) {
          console.error(e);
          shut('The host’s page has sent something that this page does not understand. Reload the page and try again.');
        }
      }
    });
  }

  /* The room as the host describes it, with nothing in it that this page does not know. */
  function describe({ seat, seats, settings, seed, table, chair, pause, keeps, watchers }) {
    const count = Math.min(seats.length, IT.SEATS.length), now = Date.now();
    return {
      ...(table === true && { table: true, chair: Number.isInteger(chair) && chair >= 0 && chair < count ? chair : 0, pause: textOf(pause).slice(0, 20), keeps: keeps === true }),
      seat: seat === GHOST && room.watch ? GHOST : Number.isInteger(seat) && seats[seat] ? seat : 1,
      watchers: (Array.isArray(watchers) ? watchers : []).slice(0, SEATS_ASIDE).map(name => textOf(name).slice(0, 20)),
      seats: seats.slice(0, IT.SEATS.length).map(s => ({
        kind: one(s.kind, KINDS), name: textOf(s.name).slice(0, 20), level: one(s.level, IT.LEVELS), connected: !!s.connected, away: !!s.away, vote: !!s.vote,
        ...(table === true && { place: one(s.place, [null, ...BOTS.map((name, i) => i)]), until: s.left > 0 ? now + Math.min(s.left, 3600000) : 0 })
      })),
      settings: allowed(settings),
      seed: Number.isInteger(seed) && Math.abs(seed) < 2 ** 31 ? seed : 0
    };
  }

  /* What the host tells a guest. */
  const NEWS = {
    room(msg) {
      const playing = msg.status === 'playing', over = room.started && !playing, now = describe(msg);
      // What the chair has chosen in the meantime is on its way to the table, and comes back in a moment.
      if (now.table && msg.asked < room.asked) { now.settings = room.settings; now.seed = room.seed; }
      // If a game is on that we have not seen yet, it comes next. Until then we are still on the way in.
      Object.assign(room, now, { status: !playing ? 'lobby' : room.started ? 'playing' : room.status, error: '', why: '', opens: null, again: undefined });
      if (over) { room.started = false; game.goSolo(); IT.Dialogs.open('online'); }
      if (room.table && !playing) forget(room.code);
      redraw();
    },
    game(msg) {
      if (room.seat === null) return;
      const another = !room.started || msg.id !== room.id, { view } = msg, log = another ? [] : game.state.log;
      // Have we missed something? Then this is not enough to go on with.
      const whole = !!view && LAND.every(key => key in view), gap = Number.isInteger(msg.rev) && !whole && (another || msg.rev > room.rev + 1 || msg.since > (log.length ? log[log.length - 1].id : 0));
      if (gap) { if (!room.looking) link.send({ t: 'look' }); room.looking = true; return; }
      room.looking = false;
      if (another || !(msg.done < room.sent)) { settled(); room.unsure = null; }
      Object.assign(room, { started: true, status: 'playing', id: msg.id, rev: msg.rev });
      if (another) game.enter(view, room.seat, msg.paused);
      else {
        for (const key of LAND) if (!(key in view)) view[key] = game.state[key];
        view.log = [...log.filter(line => line.id <= msg.since), ...view.log].slice(-LOG_LINES);
        game.receive(view, msg.events || [], msg.action, msg.paused);
      }
      if (room.table && !room.watch) write();
      if (textOf(msg.news)) IT.UI.toast(msg.news);
    },
    no(msg) {
      const error = textOf(msg.error) || 'That move is not possible now.';
      if (msg.n === undefined && room.table) return IT.UI.toast(error, 'bad');
      if (msg.n !== room.sent) return;
      settled();
      room.unsure = null;
      if (!IT.Dialogs.refused(error)) IT.UI.toast(error, 'bad');
      redraw();
    },
    note(msg) { if (textOf(msg.text)) IT.UI.toast(msg.text); },
    talk({ lines, whole }) {
      const fresh = (Array.isArray(lines) ? lines : []).slice(-TALK).filter(l => l && Number.isInteger(l.id)).map(l => ({
        id: l.id, name: textOf(l.name).slice(0, 20), seat: Number.isInteger(l.seat) && IT.SEATS[l.seat] ? l.seat : GHOST, ...(FACES.includes(l.face) ? { face: l.face } : { text: textOf(l.text).slice(0, WORDS) })
      }));
      room.lines = (whole === true ? fresh : [...room.lines || [], ...fresh]).slice(-TALK);
      redraw();
    },
    bye(msg) { shut(textOf(msg.reason) || 'The host has closed the room.'); }
  };
  function fromHost(msg) {
    if (!msg) return;
    if (['room', 'game'].includes(msg.t)) IT.Clock.hear(msg.clock);
    if (Object.hasOwn(NEWS, textOf(msg.t))) NEWS[msg.t](msg);
  }
  /* The copy for a restart of the server. It is long, and nothing but letters that this page cannot read. */
  function sealed({ data }) {
    if (typeof data !== 'string' || data.length > 400000 || !/^[\w-]+$/.test(data)) return;
    room.seal = data;
    if (room.started && !room.watch) write();
  }

  /* ---- The online games to go on with. Only those at a table, for the others end with the page of their host ---- */

  function games() {
    try {
      const all = JSON.parse(localStorage.getItem(GAMES));
      return (Array.isArray(all) ? all : []).filter(g => g && IT.Net.cleanCode(g.code) === g.code && g.code && typeof g.token === 'string' && Date.now() - g.at < GAME_AGE).slice(0, MOST_GAMES)
        .map(g => ({ code: g.code, token: g.token, name: cleanName(g.name), at: g.at, seal: textOf(g.seal) || undefined, players: (Array.isArray(g.players) ? g.players : []).slice(0, IT.SEATS.length).map(name => textOf(name).slice(0, 20)) }));
    } catch (e) { return []; }
  }
  function keepGames(all) {
    // Sealed copies are long. If there is no space for all of them, the older ones go first.
    for (let n = all.length; n >= 0; n--) {
      try { return localStorage.setItem(GAMES, JSON.stringify(all.map((g, i) => (i < n ? g : { ...g, seal: undefined })))); } catch (e) { /* full, or no storage */ }
    }
  }
  function forget(code) { const all = games(); if (all.some(g => g.code === code)) keepGames(all.filter(g => g.code !== code)); }
  function write() {
    const { code, token, name, seal, seats, seat } = room, now = Date.now(), news = [token, seal, ...seats.map(s => s.name)].join();
    if (game.state.phase === 'over') return forget(code);
    if (news === room.noted && now - room.notedAt < 20000) return;      // the time of the last move need not be exact
    Object.assign(room, { noted: news, notedAt: now });
    keepGames([{ code, token, name: (seats[seat] || {}).name || name, at: Date.now(), seal, players: seats.map(s => s.name) }, ...games().filter(g => g.code !== code)]);
  }
  function goBack(code) {
    const old = games().find(g => g.code === code);
    if (old) join(code, old.name, old.token, 0, { table: true, seal: old.seal });
  }

  function settled() { clearTimeout(room.waiting); room.waiting = null; }

  /* A guest's move. What is plainly wrong is refused at once, and the host decides the rest. */
  function request(action) {
    const no = error => ({ ok: false, error, events: [] });
    if (room.watch) return no('You are looking on.');
    if (room.status !== 'playing') return no(room.status === 'failed' ? room.error : 'The connection is gone. Trying to get it back.');
    if (room.waiting) return no('');    // the last move is still on its way. Nothing to say
    const error = IT.Rules.validate(game.state, { ...action, player: room.seat });
    if (error) return no(error);
    const n = ++room.sent;
    room.unsure = { t: 'act', n, id: `${room.page}-${n}`, rev: room.rev, action };
    link.send(room.unsure);
    const mine = room;
    room.waiting = setTimeout(() => { if (room === mine) { settled(); redraw(); } }, times.answer);
    return { ok: true, pending: true, error: null, events: [] };
  }

  /* The chair asks the table for something. */
  function order(what, more) {
    if (room.seat === null || !['lobby', 'playing'].includes(room.status)) return;
    const n = ++room.asked;
    link.send({ ...more, t: what, n, id: `${room.page}-c${n}-${secret().slice(0, 6)}` });
  }

  /* Take the seat back from the computer. */
  function back() { if (isGuest() && link) link.send({ t: 'back' }); }

  /* ---- Coming and going ------------------------------------------------------------------------------- */

  function hangUp() {
    room.seats.forEach(s => clearTimeout(s.timer));
    clearTimeout(room.waiting);
    clearTimeout(room.again);
    clearTimeout(room.soon);
    const last = link;
    link = null;
    if (last) setTimeout(() => last.close(), 400);   // let the goodbyes go out first
  }

  /* The room is over for this page, and not because the player wanted it. Say why. */
  function shut(reason) {
    const { code, name, started } = room;
    hangUp();
    room = { role: 'guest', status: 'failed', code, name: name || savedName(), seat: null, error: reason, seats: [], settings: {} };
    keep(null);
    if (started) game.goSolo(); else redraw();
    IT.Dialogs.open('online');
  }

  function leave() {
    if (!room) return;
    const { started } = room;
    if (link && isHost()) broadcast({ t: 'bye', reason: 'The host has closed the room.' });
    if (link && isGuest() && room.seat !== null) link.send({ t: 'bye' });
    hangUp();
    room = null;
    keep(null);
    try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* fine as it is */ }
    if (started) game.goSolo(); else redraw();
  }

  /* After a failure: knock again, with the same name and for the same seat. Whoever was inside keeps
   * knocking for a while, because the host may be on the way back as well. */
  function retry() {
    if (isGuest() && room.opens) open(room.name);
    else if (isGuest()) join(room.code, room.name, room.token, room.seats.length ? IT.Net.times.search : 0, { table: room.table, seal: room.seal, watch: room.watch });
    else if (isHost()) open(room.seats[0].name);
  }
  /* The network is back, or the player is, at this tab. Whoever was inside need not press "Try Again". */
  function revive() {
    if (!room || info().status !== 'failed' || !navigator.onLine || document.hidden) return;
    if (room.why === 'offline' || (isGuest() && room.seats.length)) retry();
  }

  function save() {
    if (isHost()) {
      const { code, id, started, settings, seed, levels, table, rev, pause, begun } = room;
      const seats = room.seats.map(({ kind, name, token, away, place, left, late, acted }) => ({ kind, name, token, away, place, ...(table && { left, late, acted }) }));
      keep({ version: IT.Migrate.VERSION, role: 'host', code, link: invite(), id, settings, seed, levels, rev, state: started ? game.state : null, seats, ...(table && { table, pause, begun, chair: chair() }) });
    } else if (isGuest()) keep({ role: 'guest', code: room.code, link: invite(), name: room.name, token: room.token, watch: room.watch || undefined, ...(room.table && { table: true, seal: room.seal, opens: room.opens || undefined }) });
  }

  /* After a reload: back into the room this tab was in. Returns true if there was one, and if the page was not
   * opened with a new invitation. Perhaps the host is on the way back as well, so a guest waits a while for a
   * room that was there not long ago. */
  function resume() {
    const old = kept();
    if (!old || !old.code || (invite() && ![old.code, old.link].includes(invite()))) return false;
    if (old.role === 'guest') join(old.code, old.name, old.token, Date.now() - old.at < RECENT ? IT.Net.times.search : 0, { watch: !!old.watch, ...(old.table && { table: true, seal: old.seal, opens: old.opens }) });
    else if (!reopen(old)) return false;
    if (!old.state) IT.Dialogs.open('online');
    return true;
  }
  function reopen(old) {
    try {
      const { code, id, settings, seed, levels, state, seats, rev, table, pause, begun, chair } = IT.Migrate.room(old);
      room = {
        role: 'host', line: 'opening', code, id, seat: table ? null : 0, rev: rev > 0 ? rev : 0, ...(table && { table: true, pause: textOf(pause), begun: !!begun }), error: '', started: !!state,
        settings: allowed(settings), seed: Number.isInteger(seed) ? seed : game.randomSeed(), levels: someLevels(levels),
        seats: seats.slice(0, IT.SEATS.length).map(({ kind, name, token, away, place, left, late, acted }, i) => ({
          kind: one(kind, KINDS), name: cleanName(name), token: textOf(token), away: !!away, connected: (i === 0 && !table) || kind === 'computer',
          ...(table && { left: !!left, late: !!late, acted: Array.isArray(acted) ? acted : [] }),
          place: kind === 'computer' ? one(place, BOTS.map((name, i) => i)) : null
        }))
      };
      if (table) room.chair = room.seats[chair] || null;
      if ((!table && room.seats[0].kind !== 'human') || (state && state.players.length !== room.seats.length)) throw new Error('The seats do not fit.');
      if (state) game.enter(state, 0); else arrange();
    } catch (e) {                       // what was kept is damaged
      room = null;
      keep(null);
      return false;
    }
    if (!room.table) claim();
    listen();
    room.seats.forEach((s, i) => { if (i > own() && s.kind === 'human' && !s.away && !s.left) expect(s); });
    if (room.table) settle();
    redraw();
    return true;
  }

  IT.Room = {
    init(controller) {
      game = controller;
      addEventListener('storage', claimed);
      addEventListener('online', revive);
      document.addEventListener('visibilitychange', revive);
    },
    info, invite, savedName, isHost, isGuest, leads, times, version: VERSION, present, WAITS: [...WAITS].sort((a, b) => a - b),
    open, join, leave, retry,                       // for everyone
    games, goBack, forget,                          // the online games to go on with
    set, reseed, setLevel, addBot, free, start, again, regroup, standIn, goOn, pause,      // for whoever has the chair
    fills: () => !!room && !!room.settings.fill,    // do bots take the place of people?
    option: (key, value) => order('option', { key, value }),
    keeps: false,                                   // the server says here if its rooms survive a restart
    serve, begun: () => !!room && !!room.begun, playing: () => !!room && !!room.started,      // for server/table.js
    REQUESTS, NEWS, broadcast,                      // for more kinds of messages
    say, vote, FACES, WORDS, GHOST,                 // for chat.js and the result
    back, request,                                  // for a guest
    share, resume                                   // for main.js
  };
})(globalThis.IT = globalThis.IT || {});
