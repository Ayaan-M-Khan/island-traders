/* net.js: carries messages between the browsers in one online room. It knows nothing about the game.
 *
 * A room has one host and up to six guests, and every message goes from the host to one guest or back.
 * There are two ways to connect them:
 *
 *   relay    server.js passes the messages on. It is there when the page came from that server. Mostly the host
 *            is a table in that server then (server/table.js), and everybody here is a guest.
 *   direct   From browser to browser, with WebRTC. A free public meeting point (PeerJS) introduces
 *            the two, and sees none of their messages. This works from any page, even from one
 *            that was opened straight from a folder.
 *
 * Both ways end in a "line": { send(data), close() }. The host answers on both at once and a guest
 * tries both, so a code works wherever each of them opened the page. The two ends of a line greet
 * each other every few seconds, and silence means that it is dead. A guest then looks for the host
 * by itself. A host who reloads just opens the room with the same code again.
 *
 * Phones put a page to sleep a few seconds after somebody has switched to another app, and every
 * connection dies without a word. See whenAwake(). The host may be away for minutes, so a guest looks
 * for a quarter of an hour, and the relay keeps the room for as long.
 */
(function (IT) {
  'use strict';

  /* All in milliseconds. The tests shorten them. */
  const times = {
    beat: 4000,       // the two ends of a line greet each other this often
    quiet: 11000,     // a line that has been silent for this long is dead
    dial: 12000,      // one attempt to connect may take this long
    knock: 3000,      // within it, a guest whom nobody answers knocks this often
    prove: 1500,      // after a sleep, a line has this long to show that it is alive
    open: 20000,      // a host gives up if no way has opened by then
    search: 900000    // a guest looks for a lost host for this long
  };
  /* Between attempts: short at first, then longer and longer. A guest is in a hurry to find the host.
   * A host without a meeting point can play on, so there is no need to knock every few seconds. */
  const pauseAfter = (tries, longest = 8000) => Math.min(300 * 2 ** tries, longest);
  const PATIENT = 60000;

  /* What went wrong, in words that say what to do about it. */
  const SAY = {
    offline: 'You seem to be offline. Connect to the internet and try again.',
    none: 'There is no open room with this code. Check the code, and ask the host to open their page. You get in by yourself as soon as they are back.',
    full: 'The room or the server is full at the moment. Try again in a minute.',
    taken: 'Somebody else is using this room code. Open a new room.',
    moved: 'You opened this room again in another tab, so it has closed here.',
    blocked: 'The room is there, but this network does not let the two of you connect. Try another network, such as a phone hotspot.',
    old: 'This browser cannot play online. Try a current version of Chrome, Edge, Firefox or Safari.',
    walled: 'The page around this game does not let it connect to other players. Open the game at its own web address.',
    net: 'The meeting point for online games does not answer. Check your connection and try again in a minute.',
    lost: 'The connection is gone. Trying to get it back.',
    asleep: 'The host does not answer. They have probably switched to another app. As soon as they are back, you get in by yourself.',
    forgotten: 'The server does not have this game any more. It has probably been restarted, or nobody has played for a long time.',
    server: 'The server cannot be reached any more. Check your connection, and try again in a minute.',
    gone: 'The host cannot be reached any more. Ask if their page is still open, then try again.'
  };

  /* ---- Codes and secrets ----------------------------------------------------------------------- */

  /* No vowels, so that a code never spells a word, and nothing that looks like something else.
   * What people misread anyway is put right: S is a 5, Z is a 2 and B is an 8. */
  const LETTERS = 'CDFGHJKMNPQRTVWXY23456789', LOOKS_LIKE = { S: '5', Z: '2', B: '8' };
  const CODE = new RegExp(`^[${LETTERS}]{5}$`);

  const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), n => LETTERS[n % LETTERS.length]).join('');

  /* Finds the code in whatever somebody typed or pasted: "k7m 2q", or a whole link to a room. */
  function cleanCode(text) {
    const words = String(text || '').toUpperCase().split(/[^A-Z0-9]+/);
    return [words.join(''), ...words.reverse()].map(w => w.replace(/[SZB]/g, c => LOOKS_LIKE[c])).find(w => CODE.test(w)) || '';
  }

  const secret = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');

  /* The host keeps this one through a reload, and proves with it that the room is theirs. */
  function hostKey() {
    const name = 'island-traders-key';
    try {
      const store = IT.Device ? IT.Device.memory() : sessionStorage;
      if (!store.getItem(name)) store.setItem(name, secret());
      return store.getItem(name);
    } catch (e) { return secret(); }
  }

  /* ---- Waiting ------------------------------------------------------------------------------------ */

  /* A pause that ends early when the network or the player comes back. */
  const pause = ms => new Promise(go => {
    const on = [[window, 'online'], [document, 'visibilitychange']];
    const stop = () => { clearTimeout(timer); for (const [who, what] of on) who.removeEventListener(what, stop); go(); };
    const timer = setTimeout(stop, ms);
    for (const [who, what] of on) who.addEventListener(what, stop);
  });

  /* After a sleep, connections may look open and be dead. So everybody who has one checks it at once. What
   * they get is for how long the page was away. Returns a way to stop listening. */
  const sleepers = new Set();
  let hidden = document.hidden ? Date.now() : 0, woken = 0, slept = false, clock = null, ticked = 0;
  function whenAwake(check) {
    if (!sleepers.size) { ticked = Date.now(); clock = setInterval(overslept, times.beat); }
    sleepers.add(check);
    return () => { sleepers.delete(check); if (!sleepers.size) clearInterval(clock); };
  }
  /* A clock that is much too late was asleep. This also helps where the browser does not say so. */
  function overslept() {
    const now = Date.now(), late = now - ticked;
    ticked = now;
    if (late > 2 * times.beat) wake(late);
  }
  function wake(away) {
    const now = Date.now();
    if (now - woken < times.prove / 2) return;      // several events tell the same story
    woken = now;
    slept = slept || away > times.quiet;
    [...sleepers].forEach(check => check(away));
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hidden = Date.now(); else wake(Date.now() - hidden);
  });
  addEventListener('online', () => wake(times.quiet));

  /* Greets the other side every now and then, and calls dead() once it has been silent for too long.
   * A tick that comes late means that this page was asleep, whatever the browser says. */
  function watchdog(greet, dead, check) {
    let heard = Date.now();
    const timer = setInterval(() => {
      overslept();
      if (Date.now() - heard >= times.quiet) dead(); else greet();
    }, times.beat);
    const deaf = whenAwake(check);
    return { heard() { heard = Date.now(); }, silence: () => Date.now() - heard, stop() { clearInterval(timer); deaf(); } };
  }

  /* Some versions of Safari never open a WebSocket again after a sleep, and only a fresh page helps
   * (https://bugs.webkit.org/show_bug.cgi?id=308073). room.js finds the way back into the room. Only where
   * it used to work, and not if there is no page to be had. */
  let met = false;                      // has this page ever reached the meeting point?
  async function freshStart(peer) {
    const { _socket: socket } = peer.socket;
    if (!met || !slept || !socket || socket.readyState !== WebSocket.CONNECTING) return;
    slept = false;
    try { if ((await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' })).ok) location.reload(); } catch (e) { /* no network */ }
  }

  /* The browser knows when there is no network at all. The server on this computer can be reached anyway. */
  const offline = () => navigator.onLine === false && !/^(localhost|127\..*|\[::1\])$/.test(location.hostname);

  const parse = text => { try { return JSON.parse(text); } catch (e) { return null; } };

  /* ---- Way 1: through the relay ------------------------------------------------------------------------ */

  let relay = false;                    // is there one where this page came from?
  let tables = null;                    // does it run games itself? { keeps } says if they survive a restart
  async function findRelay() {
    // A page from a folder has no server at all, and GitHub Pages has nothing but files.
    if (relay || !/^http/.test(location.protocol) || /\.github\.io$/.test(location.hostname)) return relay;
    try {
      const answer = await fetch('rooms/health', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      const said = answer.ok && await answer.json();
      relay = !!said && said.relay === 'island-traders';
      tables = relay && said.tables ? { keeps: !!said.keeps } : null;
    } catch (e) { /* some other server */ }
    return relay;
  }

  const findTables = async () => await findRelay() && tables;

  const REFUSED = { 404: 'none', 409: 'taken', 429: 'full', 503: 'full' };

  /* One line to the relay. What comes in is a single answer that never ends. What goes out is posted,
   * one post at a time so that nothing overtakes. Both directions are numbered, so when the answer
   * breaks off, asking again brings what was missed, and a post that got lost is simply repeated.
   * (Proxies cut long answers as a matter of course. Google Cloud Run does it every five minutes.) */
  function session(code, hello, on) {
    const line = secret(), queue = [];
    let got = 0, sent = 0, open = false, closed = false, posting = false, owing = false, cut = null, sending = null, misses = 0;
    // After a sleep the answer may be dead, so ask again at once. Nothing is lost by that.
    const watch = watchdog(() => {}, () => cut.abort(), away => {
      if (!open && away < times.quiet) return;
      watch.heard();
      misses = 0;
      cut.abort();
      if (sending) sending.abort();
    });

    const address = verb => `rooms/${code}/${verb}`;
    const post = (verb, body, signal) => fetch(address(verb), {
      method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ line, got, ...body }), signal
    });

    async function listen() {
      let status = 0;
      const mine = cut = new AbortController();
      // After a sleep, a request can hang for half a minute, because the browser sends it along an old
      // connection that is dead. The next one goes through, or the one after that. So have little patience
      // at first, and more later on, for networks that are really slow.
      const slow = open && setTimeout(() => mine.abort(), Math.min(times.prove / 2 * 2 ** Math.max(0, misses++ - 1), times.quiet));
      try {
        const answer = await post('listen', { ...hello, resume: open }, cut.signal);
        status = answer.status;
        if (answer.ok) await read(answer.body.getReader(), () => { clearTimeout(slow); misses = 0; });
      } catch (e) { /* it broke off, or there is no network */ }
      clearTimeout(slow);
      if (closed) return;
      // A refusal is final. Anything else may be a hiccup, as long as it does not last.
      if (REFUSED[status]) return end(REFUSED[status]);
      overslept();                      // if this timer was the first to wake up, the silence was only sleep
      if (!open || watch.silence() >= times.quiet) return end('net');
      if (!mine.signal.aborted) await pause(pauseAfter(0));      // we hung up ourselves: no need to wait
      if (!closed) listen();
    }

    async function read(reader, begun) {
      const decoder = new TextDecoder();
      for (let text = ''; ;) {
        const { done, value } = await reader.read();
        if (done || closed) return;
        watch.heard();
        begun();
        // Only now is it sure that answers get through bit by bit. Some proxies hold them back.
        if (!open) { open = true; on.open(); }
        const events = (text + decoder.decode(value, { stream: true })).split('\n\n');
        text = events.pop();
        for (const e of events) if (e.startsWith('data: ') && !closed) take(JSON.parse(e.slice(6)));
      }
    }

    function take({ n, beat, why, gone, host, from, text }) {
      if (why) return end(why);
      if (beat) { owing = true; flush(); return on.beat(); }
      if (n <= got) return;             // it came twice
      got = n;
      if (host) on.host(host === 'away'); else if (gone) on.gone(gone); else on.message(from, parse(text));
    }

    async function flush() {
      if (posting || !open) return;
      posting = true;
      await null;                       // whatever else is sent in this moment goes into the same post
      while (!closed && (queue.length || owing)) {
        owing = false;
        const body = { n: ++sent, out: parcel() };
        while (!closed && !await delivered(body)) await pause(500);
      }
      posting = false;
    }
    /* As much of the queue as fits into one post. */
    function parcel() {
      let n = 0;
      for (let size = 0; n < queue.length && size < 300000; n++) size += (queue[n][1] || '').length;
      return queue.splice(0, n);
    }
    async function delivered(body) {
      const mine = sending = new AbortController(), slow = setTimeout(() => mine.abort(), times.dial);
      try {
        const { status } = await post('send', body, mine.signal);
        if (status === 404) cut.abort();          // the relay has forgotten us. listen() sorts it out
        return status < 500;
      } catch (e) { return false; } finally { clearTimeout(slow); sending = null; }
    }

    function stop() { closed = true; watch.stop(); cut.abort(); }
    function end(why) { if (!closed) { stop(); on.end(why); } }

    listen();
    return {
      /* `null` instead of data hangs up on a guest. */
      send(to, data) { queue.push([to, data === null ? null : JSON.stringify(data)]); flush(); },
      /* What is still waiting goes out with the goodbye, unless it is too much for a closing page. */
      close() {
        if (closed) return;
        stop();
        const bye = body => navigator.sendBeacon(address('leave'), new Blob([JSON.stringify({ line, got, ...body })], { type: 'application/json' }));
        bye({ n: sent + 1, out: queue }) || bye({});
      }
    };
  }

  /* The host's side. If the relay goes away, perhaps for a restart, knock again until it is back. */
  function hostRelay(code, on) {
    const guests = new Map();           // number at the relay -> line
    const done = new Set();             // numbers we hung up on. Their last words may still be on the way
    let now = null, closed = false;

    const knock = () => new Promise(end => {
      now = session(code, { role: 'host', key: hostKey() }, {
        open: () => on.up('relay'),
        beat: on.beat,
        message(from, data) {
          if (done.has(from)) return;
          if (!guests.has(from)) guests.set(from, guestLine(from));
          on.message(guests.get(from), data);
        },
        gone: leave,
        end
      });
    });
    function guestLine(number) {
      return {
        send(data) { if (guests.has(number)) now.send(number, data); },
        close() {
          if (!guests.delete(number)) return;
          done.add(number);
          now.send(number, null);
        }
      };
    }
    function leave(number) {
      const line = guests.get(number);
      if (guests.delete(number)) on.gone(line);
    }

    (async () => {
      for (let tries = 0; !closed; tries++) {
        const why = await knock();
        [...guests.keys()].forEach(leave);
        done.clear();                   // a new room at the relay counts from one again
        if (on.down('relay', why)) tries = 0;
        await pause(pauseAfter(tries, PATIENT));
      }
    })();
    return { close() { closed = true; now.close(); } };
  }

  /* A guest's call. It ends with a line, or with a word that says why there is none. */
  const callRelay = (code, on) => new Promise(done => {
    const line = { asleep: false, send: data => now.send(0, data), close: () => now.close() };
    let open = false;
    const now = session(code, { role: 'guest', ...(on.hello && on.hello()) }, {
      open() { open = true; done(line); },
      beat() {},
      message: (from, data) => on.message(line, data),
      host(away) { line.asleep = away; on.host(line); },
      end: why => (open ? on.gone(line) : done(why))
    });
  });

  /* ---- Way 2: direct, from browser to browser --------------------------------------------------------------- */

  const ID = 'island-traders-';         // in front of the code: the host's name at the meeting point
  const WHY = { 'unavailable-id': 'taken', 'peer-unavailable': 'none', 'browser-incompatible': 'old', webrtc: 'blocked' };

  /* Inside another page, such as a preview, the game may be forbidden to connect to the meeting point.
   * PeerJS would wait in vain. But the browser tells the page, and it does so at once: Chromium with an event,
   * and Firefox and Safari already refuse to make the WebSocket. Then there is nobody at the meeting point. */
  let forbidden = false;
  function meet(id, token) {
    try { return new window.peerjs.Peer(id, { token, ...IT.Net.broker }); } catch (e) {
      forbidden = true;
      return { disconnected: true, socket: { _wsOpen: () => false }, on() {}, reconnect() {}, disconnect() {}, destroy() {} };
    }
  }
  addEventListener('securitypolicyviolation', e => { if (/^ws/.test(e.blockedURI)) forbidden = true; });
  const ifWalled = then => pause(500).then(() => { if (forbidden) then('walled'); });

  /* Dress up a PeerJS connection as a line. PeerJS cuts long texts into pieces that every browser can
   * take, and puts them together again. A greeting is a bare word, which can never be JSON. */
  function direct(conn, on) {
    let open = false, watch = null;
    const line = {
      send(data) { if (open) conn.send(JSON.stringify(data)); },
      close() { open = false; if (watch) watch.stop(); conn.close(); }
    };
    const lost = () => { if (open) { line.close(); on.gone(line); } };
    /* After a sleep. If it was a long one, the other side has given up on us. */
    function check() {
      if (watch.silence() >= times.quiet) return lost();
      const asked = Date.now();
      conn.send('ping');
      setTimeout(() => { if (watch.silence() >= Date.now() - asked) lost(); }, times.prove);
    }
    conn.on('open', () => {
      if (watch) return;                // PeerJS may say this twice. A second watchdog would never hear a thing
      open = true;
      watch = watchdog(() => conn.send('ping'), lost, check);
      on.open(line);
    });
    conn.on('data', text => {
      if (!open || typeof text !== 'string') return;
      watch.heard();
      if (text === 'ping') conn.send('pong');
      if (text === 'ping' || text === 'pong') on.beat(); else on.message(line, parse(text));
    });
    conn.on('close', lost);
    return line;
  }

  /* The host's side: be at the meeting point under the name of the room, and go back there whenever
   * the connection to it is lost. The lines to the guests do not depend on it. */
  function hostDirect(code, on) {
    const lines = new Set();
    let peer = null, tries = 0, why = 'net', timer = null, closed = false, renewing = false;

    function enter() {
      if (peer && !peer.destroyed) peer.reconnect(); else introduce();
      listen(Date.now() + times.dial / 2);
    }
    /* A meeting point that still remembers us from a moment ago says nothing. Silence is a yes. */
    function listen(until) {
      timer = setTimeout(() => {
        if (peer.socket._wsOpen()) timer = setTimeout(here, times.prove);
        else if (Date.now() < until) listen(until);
        else { if (!lines.size) freshStart(peer); peer.disconnect(); }
      }, times.dial / 12);
    }
    /* After a sleep, guests may be knocking already, and the meeting point has perhaps forgotten us. Nobody
     * can tell by looking at the connection, so make a new one. If that works, nobody needs to hear of it. */
    const deaf = whenAwake(away => {
      if (closed || away < times.prove) return;
      tries = 0;
      clearTimeout(timer);
      if (peer.disconnected) return enter();
      renewing = true;
      peer.disconnect();
    });
    function introduce() {
      peer = meet(ID + code, hostKey());
      peer.on('open', here);
      peer.on('error', e => { why = WHY[e.type] || 'net'; });
      peer.on('disconnected', again);
      peer.on('connection', conn => lines.add(direct(conn, {
        open() {}, beat: on.beat, message: on.message,
        gone(line) { lines.delete(line); on.gone(line); }
      })));
    }
    function here() { clearTimeout(timer); tries = 0; met = true; slept = false; on.up('direct'); }
    function again() {
      if (closed) return;
      clearTimeout(timer);
      if (renewing) { renewing = false; return enter(); }
      on.down('direct', why);
      timer = setTimeout(enter, pauseAfter(tries++, PATIENT));
    }

    enter();
    return {
      close() {
        closed = true;
        deaf();
        clearTimeout(timer);
        lines.forEach(line => line.close());        // PeerJS would forget some, if a guest had to knock twice
        peer.destroy();
      }
    };
  }

  /* A guest's call, like callRelay(). */
  const callDirect = (code, on) => new Promise(done => {
    const peer = meet(ID + 'guest-' + secret(), secret()), knocks = [];
    let line = null, again = null, upset = false;
    const forget = except => knocks.forEach(conn => { if (conn !== except) conn.close(); });
    const fail = why => { clearTimeout(timer); clearTimeout(again); forget(); peer.destroy(); done(why); };
    const answered = () => knocks.some(conn => conn.peerConnection && conn.peerConnection.remoteDescription);
    // If the host has answered but there is still no line, then the networks are in the way.
    const timer = setTimeout(() => {
      freshStart(peer);
      fail(!knocks.length ? 'net' : upset || answered() ? 'blocked' : 'none');
    }, times.dial);
    ifWalled(fail);

    /* Now and then a browser stumbles over a knock and does not answer. Nobody tells us, so knock again. */
    function knock() {
      if (line || answered() || peer.disconnected) return;
      const conn = peer.connect(ID + code, { reliable: true });
      knocks.push(conn);
      again = setTimeout(knock, times.knock);
      direct(conn, {
        open(opened) {
          if (line) return opened.close();          // a slow answer to another knock
          clearTimeout(timer);
          forget(conn);
          line = { send: opened.send, close() { opened.close(); peer.destroy(); } };
          done(line);
          setTimeout(() => peer.disconnect(), times.dial);      // we have met, so leave the meeting point
        },
        beat() {},
        message: (from, data) => on.message(line, data),
        gone() { peer.destroy(); on.gone(line); }
      });
    }
    peer.on('open', () => { met = true; slept = false; if (!knocks.length) knock(); });
    peer.on('error', ({ type }) => { if (type === 'webrtc') upset = true; else if (!line) fail(WHY[type] || 'net'); });
  });

  /* ---- The host ------------------------------------------------------------------------------------------------- */

  /* When the page closes or reloads, say goodbye, so that nobody has to wait for the silence. A page
   * that the browser brings back from its memory has lost its lines, so it has to start over. */
  function atExit(bye) {
    const leave = () => {
      bye();
      addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
    };
    addEventListener('pagehide', leave);
    return () => removeEventListener('pagehide', leave);
  }

  /* Tell the page that it is over: a sentence for the player, and the key of that sentence in SAY. */
  function giveUp(onStatus, why) {
    const key = navigator.onLine === false && why !== 'moved' ? 'offline' : SAY[why] ? why : 'net';
    onStatus('failed', SAY[key], key);
  }

  /* Without a network there is nothing to wait for. Returns true if there is none now, and says so if it goes. */
  function needNetwork(stop) {
    const check = () => { if (offline()) setTimeout(stop); return offline(); };
    addEventListener('offline', check);
    return { missing: check(), enough: () => removeEventListener('offline', check) };
  }

  /* Opens a room. onStatus(status, error, key) says 'open' once guests can come in, 'lost' while no new
   * ones can (the lines to the others may still be fine), and 'failed' when there is no hope left.
   * `peer` in the other calls is the line to one guest, and can be used as a key. */
  function host({ code, onStatus, onMessage, onLeave, onBeat }) {
    const up = new Set(), been = new Set(), ways = [];
    let closed = false, problem = 'net';

    const on = {
      up(way) {
        const first = !up.size;
        up.add(way);
        been.add(way);
        clearTimeout(timer);
        network.enough();
        if (first && !closed) onStatus('open', '');
      },
      /* Returns true if this way was open until now. */
      down(way, why) {
        const had = up.delete(way);
        problem = why;
        // The room went to another tab of ours, or the code was somebody else's all along.
        if (why === 'moved' || (why === 'taken' && !been.has(way))) fail();
        else if (had && !up.size && !closed) onStatus('lost', SAY.lost, 'lost');
        return had;
      },
      message(line, data) { if (!closed) onMessage(line, data); },
      gone(line) { if (!closed) onLeave(line); },
      beat() { if (!closed && onBeat) onBeat(); }
    };

    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      network.enough();
      stay();
      ways.forEach(way => way.close());
    }
    function fail(why = problem) { if (!closed) { close(); giveUp(onStatus, why); } }

    const stay = atExit(close), timer = setTimeout(() => fail(), times.open);
    const network = needNetwork(() => fail());
    if (network.missing) return { send() {}, drop() {}, close };
    ways.push(hostDirect(code, on));
    findRelay().then(found => { if (!found) ifWalled(fail); else if (!closed) ways.push(hostRelay(code, on)); });
    return { send: (line, data) => line.send(data), drop: line => line.close(), close };
  }

  /* ---- A guest ----------------------------------------------------------------------------------------------------- */

  /* Goes into a room. `hello()` is what the relay should know about us beside the code, and `table()` says if the game
   * runs in the server, which then is the only way. onStatus says 'open', 'lost' while it looks for the host again, or 'failed'. */
  function join({ code, onStatus, onMessage, hello, table = () => false }) {
    let line = null, closed = false, been = false, searches = 0;

    const on = {
      hello,
      message(from, data) { if (from === line && !closed) onMessage(data); },
      gone(from) {
        if (from !== line || closed) return;
        line = null;
        onStatus('lost', offline() ? SAY.offline : SAY.lost, 'lost');
        search(times.search);
      },
      host(from) {
        if (from !== line || closed) return;
        if (line.asleep) onStatus('lost', SAY.asleep, 'asleep'); else onStatus('open', '');
      }
    };

    /* Try every way until one gets through or the time is up. The relay answers at once, so it gets
     * a head start. It is no use when the host's page came from somewhere else. */
    async function search(time) {
      // A line can break while the slower way is still trying. Then there is a new search, and this one is over.
      const me = ++searches, over = () => line || closed || me !== searches;
      const ways = table() ? [callRelay] : await findRelay() ? [callRelay, callDirect] : [callDirect];
      const why = await Promise.all(ways.map((call, i) => keepCalling(call, i * 700, time, over)));
      if (over()) return;
      close();
      giveUp(onStatus, table() && why.includes('none') ? 'forgotten' : been ? (table() ? 'server' : 'gone') : ['full', 'blocked', 'none', 'old', 'walled'].find(w => why.includes(w)));
    }

    async function keepCalling(call, wait, time, over) {
      if (wait) await pause(wait);
      for (let n = 0, spent = 0, told = false, never = 0; ; n++) {
        if (over()) return '';
        const began = Date.now(), answer = await call(code, on);
        if (answer.send) {
          if (over()) return answer.close();
          line = answer;
          been = true;
          network.enough();
          onStatus('open', '');
          if (line && line.asleep) onStatus('lost', SAY.asleep, 'asleep');
          return '';
        }
        // Count the time by what was done in it, because this tab may have slept in between.
        spent += Math.min(Date.now() - began, times.dial) + pauseAfter(n);
        if (spent > time) return answer;
        // The server is there and has no such room. Nobody will open it again, so there is no use in waiting.
        if (table() && answer === 'none' && ++never > 2) return answer;
        if (been && !table() && answer === 'none' && spent > times.dial && !told) { told = true; onStatus('lost', SAY.asleep, 'asleep'); }
        await pause(pauseAfter(n));
      }
    }

    function close() {
      if (closed) return;
      closed = true;
      network.enough();
      stay();
      if (line) line.close();
    }

    const stay = atExit(close), network = needNetwork(() => {
      if (been || closed) return;
      close();
      giveUp(onStatus, 'offline');
    });
    if (!network.missing) search(0);
    return { send(data) { if (line && !closed) line.send(data); }, close };
  }

  IT.Net = {
    makeCode, cleanCode, host, join, findTables, times, SAY,
    /* PeerJS options for the meeting point: null means the free public one. To use your own PeerServer,
     * set for example { host: 'peer.example.org', port: 443, path: '/', secure: true }. */
    broker: null
  };
})(globalThis.IT = globalThis.IT || {});
