/* room.js: playing with other people. Who sits where, the waiting room, and who may see what.
 *
 * One browser, the host's, runs the real game: the rules, the dice, the deck and the computer
 * players. A guest's browser only shows a picture of it. net.js carries the messages:
 *
 *   guest -> host   hello { v, name, token }   ask for a seat, or for the old one back
 *                   act   { n, action }        a move, the n-th. The host checks it like any other
 *                   back                       take the seat back from the computer
 *                   bye                        leaving for good
 *   host -> guest   room  { seat, seats ... }  who sits where, whenever that changes
 *                   game  { id, view, done ... }  the game as that seat may see it, after every move.
 *                                              Another id means another game, and `done` is the last
 *                                              move of theirs that is in it. Of the log, only the lines
 *                                              after number `since` are sent, for it is most of the view
 *                   no    { n, error }         a move was refused
 *                   bye   { reason }           no seat here, or the room has closed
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
  const VERSION = 2;                    // both sides must speak the same version
  /* All in milliseconds. The tests shorten them. */
  const times = {
    away: 20000,        // after this long without a player, the computer takes over
    answer: 7000,       // a guest waits this long for the host to answer a move
    offer: 30000,       // an offer that nobody answers for this long counts as turned down
    again: 5000         // a host without any connection tries again after this long
  };
  const MOST = 40;                      // messages from one guest in a second. Nobody plays faster
  const LOG_LINES = 200;                // as many as the host keeps
  const WAIT = 600000;                  // somebody whose code leads nowhere yet is let in if the room opens within ten minutes
  const RECENT = 1800000;               // half an hour. A room that we left before that is surely gone
  const KEEP = 'island-traders-room', NAME = 'island-traders-name', CLAIM = 'island-traders-host';
  const COMPUTERS = [...IT.SEATS.slice(1).map(s => s.name), 'Juno', 'Pell', 'Wren', 'Odo'];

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

  const redraw = () => { if (game.state) IT.UI.update([]); };
  /* Once more, unless this page has left the room by then. */
  function later(run, ms) {
    const mine = room;
    clearTimeout(room.again);
    room.again = setTimeout(() => { if (room === mine) run(); }, ms);
  }
  const isHost = () => !!room && room.role === 'host';
  const isGuest = () => !!room && room.role === 'guest';
  const people = () => room.seats.filter(s => s.kind === 'human').length;

  /* ---- What the page shows ------------------------------------------------------------------- */

  function info() {
    if (!room) return null;
    const { role, code, seat, error, seats, settings } = room, status = role === 'host' ? hostStatus() : room.status;
    return {
      role,                             // 'host' or 'guest'
      status,                           // opening | lobby | playing | reconnecting | failed
      error, code, seat, settings,      // error is a sentence, or ''
      asleep: room.why === 'asleep',    // the host does not answer, but may be back at any moment
      pending: role === 'guest' && !!room.waiting,      // a move is on its way, and the host has not answered yet
      link: /^http/.test(location.protocol) && code ? location.href.split('#')[0] + '#join-' + code : '',
      canStart: role === 'host' && status === 'lobby' && people() > 1,
      seats: seats.map((s, i) => ({ seat: i, kind: s.kind, name: s.name, connected: !!s.connected, away: !!s.away, host: i === 0, you: i === seat }))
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

  function open(name) {
    leave();
    name = ownName(name, 'Host');
    const { difficulty, board } = game.settings;
    room = {
      role: 'host', line: 'opening', code: IT.Net.makeCode(), seat: 0, error: '', started: false,
      seats: [{ kind: 'human', name, connected: true }, openSeat(), openSeat(), openSeat()],
      settings: { players: 4, difficulty, board }
    };
    claim();
    listen();
    save();
    redraw();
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
      onLeave(peer) { pace.delete(peer); if (room === mine) gone(seatOf(peer)); },
      onBeat() { if (room === mine) game.catchUp(); }
    });
  }

  function fromGuest(peer, msg) {
    if (!msg) return;
    const seat = seatOf(peer);
    if (seat < 1) { if (msg.t === 'hello') welcome(peer, msg); return; }
    const s = room.seats[seat];
    if (msg.t === 'hello') { s.told = 0; takeBack(seat); shareRoom(); if (room.started) sendGame(seat, [], null); return; }      // we were away
    if (msg.t === 'bye') return gone(seat, true);
    if (msg.t === 'back' || msg.t === 'act') takeBack(seat);
    if (msg.t !== 'act') return;
    s.done = msg.n;
    const result = room.started ? game.actFor(seat, msg.action) : { ok: false, error: 'The game has not started yet.' };
    if (!result.ok) link.send(peer, { t: 'no', n: msg.n, error: result.error });
  }

  /* Say goodbye, give it a moment to arrive, and hang up. */
  function dismiss(peer, reason) {
    const last = link;
    last.send(peer, { t: 'bye', reason });
    setTimeout(() => last.drop(peer), 500);
  }

  /* Which seat does this person get? Their old one, a free one, or one that the computer plays. */
  function findSeat(name, token) {
    const find = test => room.seats.findIndex((s, i) => i > 0 && i < room.settings.players && test(s));
    const own = find(s => token && s.token === token);
    if (own > 0 || !room.started) return own > 0 ? own : find(s => s.kind === 'open');
    return [s => s.kind === 'human' && !s.connected && same(s.name, name), s => s.kind === 'computer', s => s.away && !s.token]
      .map(find).find(i => i > 0);
  }

  function welcome(peer, msg) {
    if (msg.v !== VERSION) return dismiss(peer, 'This room runs another version of the game. Reload the page and try again.');
    const name = cleanName(msg.name) || 'Guest', token = textOf(msg.token), seat = findSeat(name, token);
    if (!(seat > 0)) return dismiss(peer, 'Every seat in that room is taken.');
    const s = room.seats[seat], from = s.name, known = s.kind === 'human' && ((token && s.token === token) || same(from, name));
    clearTimeout(s.timer);
    if (s.peer) dismiss(s.peer, 'You have joined this room again in another window, so it has closed here.');
    if (!known) { s.name = ''; s.name = unused(name); }
    Object.assign(s, { kind: 'human', peer, token, connected: true, away: false, done: 0, told: 0 });
    const player = room.started && game.state.players[seat], missed = player && !player.human;
    if (player) Object.assign(player, { name: s.name, human: true });
    shareRoom();
    if (!player) return;
    if (missed) announce(known ? `${s.name} is back.` : `${s.name} has joined and takes over from ${from}.`, seat);
    sendGame(seat, [], null);
    game.carryOn();
  }

  /* Two players called Sam would be confusing, and so would a second Mako. */
  function unused(name) {
    const base = [...name].slice(0, 12).join('').trim();
    for (let i = 2; room.seats.some(s => same(s.name, name)); i++) name = base + ' ' + i;
    return name;
  }

  function gone(seat, forGood) {
    if (!(seat > 0)) return;
    const s = room.seats[seat];
    Object.assign(s, { connected: false, peer: null });
    if (forGood) { s.token = null; giveUp(s); } else expect(s);
    shareRoom();
  }
  /* Somebody who reloads the page, or drives through a tunnel, gets a moment to come back. */
  function expect(s) {
    const mine = room;
    const due = Date.now() + times.away;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      if (room !== mine || !room.seats.includes(s) || s.connected) return;
      // Much too late? Then this page was asleep, and they had no chance to come back.
      if (Date.now() - due > times.away / 4) return expect(s);
      giveUp(s);
      shareRoom();
    }, times.away);
  }
  function giveUp(s) {
    const seat = room.seats.indexOf(s);
    if (room.started) standIn(seat); else room.seats[seat] = openSeat();
  }

  /* The computer plays for somebody who is away, until they come back. */
  function standIn(seat) {
    if (!isHost() || !room.started || !(seat > 0) || !room.seats[seat]) return;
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
    IT.UI.toast(text);
    room.seats.forEach((s, i) => { if (i !== except) sendGame(i, [], null, text); });
    save();
    redraw();
  }

  /* In the waiting room: ask somebody to leave. */
  function free(seat) {
    if (!isHost() || room.started || !(seat > 0) || !room.seats[seat] || room.seats[seat].kind !== 'human') return;
    const { peer, timer } = room.seats[seat];
    clearTimeout(timer);
    room.seats[seat] = openSeat();
    if (peer) dismiss(peer, 'The host has given your seat to somebody else.');
    shareRoom();
  }

  const ALLOWED = { players: [2, 3, 4], difficulty: ['easy', 'normal', 'hard'], board: ['balanced', 'random', 'charted'] };
  function set(key, value) {
    if (!isHost() || room.started || !ALLOWED[key] || !ALLOWED[key].includes(value)) return;
    if (key === 'players') {
      if (value < people()) return;     // everyone who has joined keeps a seat
      gather();
    }
    room.settings[key] = value;
    shareRoom();
  }
  /* People move up to the front. The seats behind them are free. */
  function gather() {
    const here = room.seats.filter(s => s.kind === 'human');
    room.seats = [...here, ...Array.from({ length: 4 - here.length }, openSeat)];
  }

  /* Who sits where in the game that is about to start. Computers fill the free seats. */
  function seatList() {
    room.seats = room.seats.slice(0, room.settings.players);
    for (const s of room.seats) {
      if (s.kind === 'open') Object.assign(s, { kind: 'computer', connected: true, name: COMPUTERS.find(n => !room.seats.some(x => same(x.name, n))) });
      s.away = s.kind === 'human' && !s.connected;
      clearTimeout(s.timer);
    }
    return room.seats.map(s => ({ name: s.name, human: s.kind === 'human' && !s.away }));
  }

  function start() {
    if (!room || !info().canStart) return;
    room.started = true;
    game.beginOnline(room.settings, seatList());
  }
  /* The same people on the same island once more. */
  function again(boardSeed) { if (isHost() && room.started) game.beginOnline(room.settings, seatList(), boardSeed); }
  /* Everyone back to the waiting room, where the settings can be changed for another game. */
  function regroup() {
    if (!isHost() || !room.started) return;
    room.started = false;
    for (const s of room.seats) {
      clearTimeout(s.timer);
      if (s.kind === 'human' && !s.connected && !s.token) s.kind = 'open';      // they have left for good
    }
    gather();
    room.seats.forEach((s, i) => { s.away = false; if (i && s.kind === 'human' && !s.connected) expect(s); });
    shareRoom();
    game.goSolo();
    IT.Dialogs.open('online');
  }

  function shareRoom() {
    const { code, seats, settings } = info(), status = room.started ? 'playing' : 'lobby';
    room.seats.forEach((s, i) => {
      if (s.peer) link.send(s.peer, { t: 'room', seat: i, status, code, settings, seats: seats.map(x => ({ ...x, you: x.seat === i })) });
    });
    save();
    redraw();
  }

  function sendGame(seat, events, action, news) {
    const s = room.seats[seat], { peer, done } = s;
    if (!peer) return;
    const view = S.viewFor(game.state, seat), newest = view.log.length ? view.log[view.log.length - 1].id : 0;
    const since = s.told > newest ? 0 : s.told;      // a log that begins again is sent in full
    view.log = view.log.filter(line => line.id > since);
    s.told = newest;
    link.send(peer, {
      t: 'game', id: room.id, paused: game.paused, done, since, news: news || '', view, events: S.eventsFor(events, seat),
      action: action ? { type: action.type, player: action.player } : null
    });
  }

  /* main.js calls this after every change to the game, and for a new one. */
  function share(events, action, another) {
    if (!isHost() || !room.started) return;
    room.settings.difficulty = game.state.settings.difficulty;      // the host may change it on the way
    if (another) {
      room.id = secret();
      for (const s of room.seats) s.told = 0;
      shareRoom();
    }
    room.seats.forEach((s, i) => sendGame(i, events, action));
    save();
  }

  /* ---- The guest's side ---------------------------------------------------------------------------- */

  /* `patience` says for how long a room that is not there may still turn up. */
  function join(code, name, token, patience = 0) {
    leave();
    name = ownName(name, 'Guest');
    code = IT.Net.cleanCode(code);
    room = {
      role: 'guest', status: 'opening', code, seat: null, error: '', seats: [], settings: {}, name, token: token || secret(), started: false,
      until: Date.now() + patience, calls: 0, why: '',
      sent: 0, waiting: null            // moves so far, and the timer of the one that the host has not answered yet
    };
    if (!code) { room.status = 'failed'; room.error = 'A room code has 5 letters and numbers.'; return redraw(); }
    call();
    save();
    redraw();
  }

  function call() {
    const mine = room;
    link = IT.Net.join({
      code: room.code,
      onStatus(status, error, why) {
        if (room !== mine) return;
        settled();
        room.why = why;
        if (status === 'failed' && room.seat === null && Date.now() < room.until) {
          if (why === 'none' && room.calls > 3) { Object.assign(room, { error: IT.Net.SAY.asleep, why: 'asleep' }); redraw(); }
          return later(call, Math.min(300 * 2 ** room.calls++, 8000));
        }
        room.error = error || '';
        if (status === 'open') return link.send({ t: 'hello', v: VERSION, name: room.name, token: room.token });
        // The host may have switched to another app to send this very code. So try again, without a word.
        if (status === 'failed' && why === 'none' && room.seat === null && Date.now() < (room.quiet = room.quiet || Date.now() + WAIT)) later(call, 5000);
        room.status = status === 'failed' ? 'failed' : room.seat === null ? 'opening' : 'reconnecting';
        redraw();
      },
      onMessage(data) {
        if (room !== mine) return;
        try {
          fromHost(clean(data));
          if (room === mine) save();
        } catch (e) {
          console.error(e);
          shut('The host’s page has sent something that this page does not understand. Reload the page and try again.');
        }
      }
    });
  }

  /* The room as the host describes it, with nothing in it that this page does not know. */
  function describe({ seat, seats, settings }) {
    const one = (value, list) => (list.includes(value) ? value : list[0]);
    return {
      seat: Number.isInteger(seat) && seats[seat] ? seat : 1,
      seats: seats.slice(0, 4).map(s => ({
        kind: one(s.kind, ['open', 'human', 'computer']), name: textOf(s.name).slice(0, 20), connected: !!s.connected, away: !!s.away
      })),
      settings: Object.fromEntries(Object.entries(ALLOWED).map(([key, list]) => [key, one((settings || {})[key], list)]))
    };
  }

  function fromHost(msg) {
    if (!msg) return;
    if (msg.t === 'room') {
      const playing = msg.status === 'playing', over = room.started && !playing;
      // If a game is on that we have not seen yet, it comes next. Until then we are still on the way in.
      Object.assign(room, describe(msg), { status: !playing ? 'lobby' : room.started ? 'playing' : room.status, error: '', why: '' });
      if (over) { room.started = false; game.goSolo(); IT.Dialogs.open('online'); }
      redraw();
    } else if (msg.t === 'game' && room.seat !== null) {
      const another = !room.started || msg.id !== room.id;
      if (another || !(msg.done < room.sent)) settled();
      Object.assign(room, { started: true, status: 'playing', id: msg.id });
      if (another) game.enter(msg.view, room.seat, msg.paused);
      else {
        msg.view.log = [...game.state.log.filter(line => line.id <= msg.since), ...msg.view.log].slice(-LOG_LINES);
        game.receive(msg.view, msg.events || [], msg.action, msg.paused);
      }
      if (textOf(msg.news)) IT.UI.toast(msg.news);
    } else if (msg.t === 'no' && msg.n === room.sent) {
      const error = textOf(msg.error) || 'That move is not possible now.';
      settled();
      if (!IT.Dialogs.refused(error)) IT.UI.toast(error, 'bad');
      redraw();
    } else if (msg.t === 'bye') shut(textOf(msg.reason) || 'The host has closed the room.');
  }

  function settled() { clearTimeout(room.waiting); room.waiting = null; }

  /* A guest's move. What is plainly wrong is refused at once, and the host decides the rest. */
  function request(action) {
    const no = error => ({ ok: false, error, events: [] });
    if (room.status !== 'playing') return no(room.status === 'failed' ? room.error : 'The connection is gone. Trying to get it back.');
    if (room.waiting) return no('');    // the last move is still on its way. Nothing to say
    const error = IT.Rules.validate(game.state, { ...action, player: room.seat });
    if (error) return no(error);
    link.send({ t: 'act', n: ++room.sent, action });
    const mine = room;
    room.waiting = setTimeout(() => { if (room === mine) { settled(); redraw(); } }, times.answer);
    return { ok: true, pending: true, error: null, events: [] };
  }

  /* Take the seat back from the computer. */
  function back() { if (isGuest() && link) link.send({ t: 'back' }); }

  /* ---- Coming and going ------------------------------------------------------------------------------- */

  function hangUp() {
    room.seats.forEach(s => clearTimeout(s.timer));
    clearTimeout(room.waiting);
    clearTimeout(room.again);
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
    if (link && isHost()) room.seats.forEach(s => s.peer && link.send(s.peer, { t: 'bye', reason: 'The host has closed the room.' }));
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
    if (isGuest()) join(room.code, room.name, room.token, room.seats.length ? IT.Net.times.search : 0);
    else if (isHost()) open(room.seats[0].name);
  }
  /* The network is back, or the player is, at this tab. Whoever was inside need not press "Try Again". */
  function revive() {
    if (!room || info().status !== 'failed' || !navigator.onLine || document.hidden) return;
    if (room.why === 'offline' || (isGuest() && room.seats.length)) retry();
  }

  function save() {
    if (isHost()) {
      const { code, id, started, settings } = room, seats = room.seats.map(({ kind, name, token, away }) => ({ kind, name, token, away }));
      keep({ role: 'host', code, link: invite(), id, settings, state: started ? game.state : null, seats });
    } else if (isGuest()) keep({ role: 'guest', code: room.code, link: invite(), name: room.name, token: room.token });
  }

  /* After a reload: back into the room this tab was in. Returns true if there was one, and if the page was not
   * opened with a new invitation. Perhaps the host is on the way back as well, so a guest waits a while for a
   * room that was there not long ago. */
  function resume() {
    const old = kept();
    if (!old || !old.code || (invite() && ![old.code, old.link].includes(invite()))) return false;
    if (old.role === 'guest') join(old.code, old.name, old.token, Date.now() - old.at < RECENT ? IT.Net.times.search : 0);
    else if (!reopen(old)) return false;
    if (!old.state) IT.Dialogs.open('online');
    return true;
  }
  function reopen({ code, id, settings, state, seats }) {
    try {
      room = {
        role: 'host', line: 'opening', code, id, seat: 0, error: '', started: !!state, settings,
        seats: seats.map((s, i) => ({ ...s, connected: i === 0 || s.kind === 'computer' }))
      };
      if (state) game.enter(IT.Migrate.game(state), 0);
    } catch (e) {                       // what was kept is damaged
      room = null;
      keep(null);
      return false;
    }
    claim();
    listen();
    room.seats.forEach((s, i) => { if (i && s.kind === 'human' && !s.away) expect(s); });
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
    info, invite, savedName, isHost, isGuest, times,
    open, join, leave, retry,                       // for everyone
    set, free, start, again, regroup, standIn,      // for the host
    back, request,                                  // for a guest
    share, resume                                   // for main.js
  };
})(globalThis.IT = globalThis.IT || {});
