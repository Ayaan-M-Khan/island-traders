/* room.js: playing with other people. Who sits where, the waiting room, and who may see what.
 *
 * One browser, the host's, runs the real game: the rules, the dice, the deck and the computer
 * players. A guest's browser only shows a picture of it. net.js carries the messages:
 *
 *   guest -> host   hello { v, name, token }   ask for a seat, or for the old one back
 *                   act   { action }           a move. The host checks it like any other move
 *                   back                       take the seat back from the computer
 *                   bye                        leaving for good
 *   host -> guest   room  { seat, seats ... }  who sits where, whenever that changes
 *                   game  { view, events ... } the game as that seat may see it, after every move
 *                   no    { error }            the move was refused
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
  const VERSION = 1;                    // both sides must speak the same version
  const AWAY_MS = 20000;                // after this long without a player, the computer takes over
  const ANSWER_MS = 7000;               // how long a guest waits for the host to answer a move
  const KEEP = 'island-traders-room', NAME = 'island-traders-name';
  const COMPUTERS = [...IT.SEATS.slice(1).map(s => s.name), 'Juno', 'Pell', 'Wren', 'Odo'];

  let game = null;
  let room = null;                      // null while playing alone
  let link = null;                      // the open connection from net.js

  /* ---- Small helpers ------------------------------------------------------------------------ */

  /* sessionStorage belongs to one tab and survives a reload. So a reload comes back to the same
   * seat, and two tabs can still be two different players. */
  function keep(value) {
    try { if (value) sessionStorage.setItem(KEEP, JSON.stringify(value)); else sessionStorage.removeItem(KEEP); } catch (e) { /* no storage */ }
  }
  function kept() { try { return JSON.parse(sessionStorage.getItem(KEEP)); } catch (e) { return null; } }

  const cleanName = name => String(name || '').replace(/[^\p{L}\p{N} .-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 14).trim();
  function savedName() { try { return cleanName(localStorage.getItem(NAME)); } catch (e) { return ''; } }
  function saveName(name) { try { localStorage.setItem(NAME, name); } catch (e) { /* no storage */ } }
  const secret = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join('');
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();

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
  const isHost = () => !!room && room.role === 'host';
  const isGuest = () => !!room && room.role === 'guest';
  const people = () => room.seats.filter(s => s.kind === 'human').length;

  /* ---- What the page shows ------------------------------------------------------------------- */

  function info() {
    if (!room) return null;
    const { role, status, code, seat, error, seats, settings } = room;
    return {
      role,                             // 'host' or 'guest'
      status,                           // opening | lobby | playing | reconnecting | failed
      error, code, seat, settings,      // error is a sentence, or ''
      link: /^http/.test(location.protocol) && code ? location.href.split('#')[0] + '#join-' + code : '',
      canStart: role === 'host' && status === 'lobby' && people() > 1,
      seats: seats.map((s, i) => ({ seat: i, kind: s.kind, name: s.name, connected: !!s.connected, away: !!s.away, host: i === 0, you: i === seat }))
    };
  }

  /* The code in a link somebody sent: .../#join-K7M2Q */
  function invite() {
    const found = /^#join-(\w+)$/.exec(location.hash);
    return found ? IT.Net.cleanCode(found[1]) : '';
  }

  /* ---- The host's side ------------------------------------------------------------------------- */

  const openSeat = () => ({ kind: 'open', name: '', connected: false });
  const seatOf = peer => room.seats.findIndex(s => s.peer === peer);

  function open(name) {
    leave();
    name = cleanName(name) || 'Host';
    saveName(name);
    const { difficulty, board } = game.settings;
    room = {
      role: 'host', status: 'opening', code: IT.Net.makeCode(), seat: 0, error: '', started: false,
      seats: [{ kind: 'human', name, connected: true }, openSeat(), openSeat(), openSeat()],
      settings: { players: 4, difficulty, board }
    };
    listen();
    save();
    redraw();
  }

  function listen() {
    const mine = room;
    link = IT.Net.host({
      code: room.code,
      onStatus(status, error) {
        if (room !== mine) return;
        room.error = error || '';
        // A running game goes on without the meeting point: the lines to the guests stay open.
        room.status = room.started ? 'playing' : status === 'open' ? 'lobby' : status === 'failed' ? 'failed' : 'opening';
        redraw();
      },
      onMessage(peer, data) { if (room === mine) { fromGuest(peer, clean(data)); game.catchUp(); } },
      onLeave(peer) { if (room === mine) gone(seatOf(peer)); },
      onBeat() { if (room === mine) game.catchUp(); }
    });
  }

  function fromGuest(peer, msg) {
    if (!msg) return;
    if (msg.t === 'hello') return welcome(peer, msg);
    const seat = seatOf(peer);
    if (seat < 1) return;
    if (msg.t === 'bye') { room.seats[seat].token = null; gone(seat, true); }
    if (msg.t === 'back' || msg.t === 'act') takeBack(seat);
    if (msg.t === 'act' && room.started && msg.action) {
      const result = game.actFor(seat, msg.action);
      if (!result.ok) link.send(peer, { t: 'no', error: result.error });
    }
  }

  /* Which seat does this person get? Their old one, a free one, or a computer player's. */
  function findSeat(name, token) {
    const find = test => room.seats.findIndex((s, i) => i > 0 && i < room.settings.players && test(s));
    const own = find(s => token && s.token === token);
    if (own > 0) return own;
    const left = room.started ? find(s => s.kind === 'human' && !s.connected && same(s.name, name)) : -1;
    return left > 0 ? left : find(s => s.kind === (room.started ? 'computer' : 'open'));
  }

  function welcome(peer, msg) {
    const refuse = reason => { link.send(peer, { t: 'bye', reason }); const last = link; setTimeout(() => last.drop(peer), 500); };
    if (msg.v !== VERSION) return refuse('This room runs another version of the game. Reload the page and try again.');
    const name = cleanName(msg.name) || 'Guest', token = String(msg.token || '');
    const seat = findSeat(name, token);
    if (seat < 1) return refuse('That room is full.');
    const s = room.seats[seat], old = s.peer, newcomer = s.kind !== 'human', from = s.name;
    clearTimeout(s.timer);
    s.peer = null;                      // so that dropping an old line does not empty the seat
    if (old && old !== peer) link.drop(old);
    if (newcomer) s.name = unused(name);
    const missed = s.away || newcomer;
    Object.assign(s, { kind: 'human', peer, token, connected: true, away: false });
    shareRoom();
    if (!room.started) return;
    Object.assign(game.state.players[seat], { name: s.name, human: true });
    if (missed) announce(newcomer ? `${s.name} has joined and takes over from ${from}.` : `${s.name} is back.`);
    sendGame(seat, [], null, true);
    game.carryOn();
  }

  /* Two players called Sam would be confusing, and so would a second Mako. */
  function unused(name) {
    const base = name.slice(0, 12).trim();
    for (let i = 2; room.seats.some(s => same(s.name, name)); i++) name = base + ' ' + i;
    return name;
  }

  function gone(seat, forGood) {
    if (seat < 1) return;
    Object.assign(room.seats[seat], { connected: false, peer: null });
    if (forGood) giveUp(seat); else expect(seat);
    shareRoom();
  }
  /* Somebody who reloads the page, or drives through a tunnel, gets a moment to come back. */
  function expect(seat) {
    const s = room.seats[seat], mine = room;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => { if (room === mine && room.seats[seat] === s && !s.connected) { giveUp(seat); shareRoom(); } }, AWAY_MS);
  }
  function giveUp(seat) {
    if (room.started) standIn(seat); else room.seats[seat] = openSeat();
  }

  /* The computer plays for somebody who is away, until they come back. */
  function standIn(seat) {
    if (!isHost() || !room.started || !(seat > 0) || !room.seats[seat] || room.seats[seat].away) return;
    const player = game.state.players[seat];
    if (!player.human) return;
    clearTimeout(room.seats[seat].timer);
    room.seats[seat].away = true;
    player.human = false;
    announce(player.name + ' is away, so the computer plays for them.');
    shareRoom();
    game.carryOn();
  }
  function takeBack(seat) {
    const s = room.seats[seat];
    if (!room.started || !s.away) return;
    s.away = false;
    game.state.players[seat].human = true;
    announce(s.name + ' is back.');
    shareRoom();
    game.carryOn();
  }

  /* News about people rather than moves. It goes into the log, and pops up on every screen. */
  function announce(text) {
    IT.Rules.help.log(game.state, null, text, 'info');
    IT.UI.toast(text);
    share([], null, false, text);
  }

  /* In the waiting room: ask somebody to leave. */
  function free(seat) {
    if (!isHost() || room.started || !(seat > 0) || room.seats[seat].kind !== 'human') return;
    const { peer, timer } = room.seats[seat], last = link;
    clearTimeout(timer);
    room.seats[seat] = openSeat();
    if (peer) { link.send(peer, { t: 'bye', reason: 'The host has given your seat to somebody else.' }); setTimeout(() => last.drop(peer), 500); }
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
    if (!info() || !info().canStart) return;
    room.started = true;
    room.status = 'playing';
    game.beginOnline(room.settings, seatList());
  }
  /* The same people on the same island once more. */
  function again(boardSeed) { if (isHost() && room.started) game.beginOnline(room.settings, seatList(), boardSeed); }
  /* Everyone back to the waiting room, where the settings can be changed for another game. */
  function regroup() {
    if (!isHost() || !room.started) return;
    room.started = false;
    room.status = 'lobby';
    room.seats.forEach(s => clearTimeout(s.timer));
    gather();
    room.seats.forEach((s, i) => { s.away = false; if (i && s.kind === 'human' && !s.connected) expect(i); });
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

  function sendGame(seat, events, action, fresh, news) {
    const { peer } = room.seats[seat];
    if (!peer) return;
    link.send(peer, {
      t: 'game', fresh: !!fresh, paused: game.paused, news: news || '', view: S.viewFor(game.state, seat), events: S.eventsFor(events, seat),
      action: action ? { type: action.type, player: action.player } : null
    });
  }

  /* main.js calls this after every change to the game. */
  function share(events, action, fresh, news) {
    if (!isHost() || !room.started) return;
    if (fresh) shareRoom();
    room.seats.forEach((s, i) => sendGame(i, events, action, fresh, news));
    save();
  }

  /* ---- The guest's side ---------------------------------------------------------------------------- */

  function join(code, name, token) {
    leave();
    name = cleanName(name) || 'Guest';
    saveName(name);
    code = IT.Net.cleanCode(code);
    room = { role: 'guest', status: 'opening', code, seat: null, error: '', seats: [], settings: {}, name, token: token || secret(), started: false, waiting: null };
    if (!code) { room.status = 'failed'; room.error = 'A room code has 5 letters and numbers.'; return redraw(); }
    const mine = room;
    link = IT.Net.join({
      code,
      onStatus(status, error) {
        if (room !== mine) return;
        room.error = error || '';
        if (status === 'open') return link.send({ t: 'hello', v: VERSION, name: room.name, token: room.token });
        room.status = status === 'failed' ? 'failed' : room.seat === null ? 'opening' : 'reconnecting';
        redraw();
      },
      onMessage(data) { if (room === mine) fromHost(clean(data)); }
    });
    save();
    redraw();
  }

  function fromHost(msg) {
    if (!msg) return;
    if (msg.t === 'room' && Number.isInteger(msg.seat) && Array.isArray(msg.seats)) {
      const over = room.started && msg.status === 'lobby';
      Object.assign(room, { status: msg.status === 'playing' ? 'playing' : 'lobby', seat: msg.seat, seats: msg.seats, settings: msg.settings || {}, error: '' });
      save();
      if (over) { room.started = false; game.goSolo(); IT.Dialogs.open('online'); }
      redraw();
    } else if (msg.t === 'game' && msg.view && room.seat !== null) {
      settled();
      const first = msg.fresh || !room.started;
      room.started = true;
      room.status = 'playing';
      if (first) game.enter(msg.view, room.seat, msg.paused); else game.receive(msg.view, msg.events || [], msg.action, msg.paused);
      if (msg.news) IT.UI.toast(msg.news);
    } else if (msg.t === 'no') {
      settled();
      IT.UI.toast(msg.error || 'That move is not possible now.', 'bad');
      redraw();
    } else if (msg.t === 'bye') {
      const { code, name, started } = room;
      hangUp();
      room = { role: 'guest', status: 'failed', code, name, seat: null, error: msg.reason || 'The host has closed the room.', seats: [], settings: {} };
      keep(null);
      if (started) game.goSolo(); else redraw();
      IT.Dialogs.open('online');
    }
  }

  function settled() { clearTimeout(room.waiting); room.waiting = null; }

  /* A guest's move. What is plainly wrong is refused at once, and the host decides the rest. */
  function request(action) {
    const no = error => ({ ok: false, error, events: [] });
    if (room.status !== 'playing') return no('The connection is gone. Trying to get it back.');
    if (room.waiting) return no('');    // the last move is still on its way. Nothing to say
    const error = IT.Rules.validate(game.state, { ...action, player: room.seat });
    if (error) return no(error);
    link.send({ t: 'act', action });
    const mine = room;
    room.waiting = setTimeout(() => { if (room === mine) { room.waiting = null; redraw(); } }, ANSWER_MS);
    return { ok: true, pending: true, error: null, events: [] };
  }

  /* Take the seat back from the computer. */
  function back() { if (isGuest() && link) link.send({ t: 'back' }); }

  /* ---- Coming and going ------------------------------------------------------------------------------- */

  function hangUp() {
    room.seats.forEach(s => clearTimeout(s.timer));
    clearTimeout(room.waiting);
    const last = link;
    link = null;
    if (last) setTimeout(() => last.close(), 400);   // let the goodbyes go out first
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

  /* After a failure: knock again, with the same name and for the same seat. */
  function retry() {
    if (isGuest()) join(room.code, room.name, room.token);
    else if (isHost()) open(room.seats[0].name);
  }

  function save() {
    if (isHost()) {
      const { code, started, settings } = room;
      keep({ role: 'host', code, settings, state: started ? game.state : null, seats: room.seats.map(({ kind, name, token, away }) => ({ kind, name, token, away })) });
    } else if (isGuest()) keep({ role: 'guest', code: room.code, name: room.name, token: room.token });
  }

  /* After a reload: back into the room this tab was in. Returns true if there was one. */
  function resume() {
    const old = kept();
    if (!old || !old.code || (invite() && invite() !== old.code)) return false;
    if (old.role === 'guest') {
      join(old.code, old.name, old.token);
    } else {
      room = {
        role: 'host', status: old.state ? 'playing' : 'opening', code: old.code, seat: 0, error: '', started: !!old.state, settings: old.settings,
        seats: old.seats.map((s, i) => ({ ...s, connected: i === 0 || s.kind === 'computer' }))
      };
      listen();
      room.seats.forEach((s, i) => { if (i && s.kind === 'human' && !s.away) expect(i); });
      if (old.state) game.enter(old.state, 0);
    }
    if (!old.state) IT.Dialogs.open('online');
    return true;
  }

  IT.Room = {
    init(controller) { game = controller; },
    info, invite, savedName, isHost, isGuest,
    open, join, leave, retry,                       // for everyone
    set, free, start, again, regroup, standIn,      // for the host
    back, request,                                  // for a guest
    share, resume                                   // for main.js
  };
})(globalThis.IT = globalThis.IT || {});
