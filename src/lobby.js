/* lobby.js: the dialog for playing online. It is one dialog with several faces.
 *
 *   choose        no room yet: open one, or join one with a code or a link
 *   opening       on the way in
 *   lobby         the waiting room: the code, the seats and the settings
 *   playing       who is there, and the way out
 *   lost, failed  the connection is gone, for a moment or for good
 *
 * room.js does all the work, and info() tells what to draw. This file adds the dialog to
 * dialogs.js, which opens, repaints and closes it like any other. Names and errors may come from
 * other people, so they are escaped on their way into the markup.
 */
(function (IT) {
  'use strict';

  const { head, body, foot, button, off, radios, escape, LEVELS, ISLANDS, draft, entry, paint, dismiss } = IT.Dialogs.parts;
  const { svg } = IT.Icons;
  const CODE_LENGTH = 5;
  const COPIED_MS = 2500;               // how long a button says "Copied"

  const info = () => IT.Room.info();
  const own = () => entry('online');    // this dialog, while it is open. Something else may lie on top of it
  const repaint = () => paint(own());
  const textOf = (options, value) => (options.find(([v]) => v === value) || ['', ''])[1];
  const isPerson = s => s.kind === 'human';
  const hostOf = room => (room.seats.find(s => s.host) || { name: 'the host' }).name;
  const mine = room => room.seats.find(s => s.you) || {};
  const alone = room => !room.seats.some(s => isPerson(s) && !s.you);
  /* A code is read out letter by letter. */
  const spelled = code => [...code].join(' ');
  const KEEP_OPEN = 'Keep this tab open, because the game runs here, in your browser.';
  const CLOSES = 'If you leave, the room closes for everybody.';

  /* ---- The harbour: the code on a line of flags, and a boat for everyone who is there ---------- */

  function harbor(code, seats) {
    const berths = test => seats.filter(test).map(s => s.seat).join(' ');
    const flag = i => `<span class="flag${code[i] ? '' : ' blank'}" style="--i:${i}"><b>${escape(code[i] || '')}</b></span>`;
    return `<div class="harbor" data-here="${berths(s => s.kind !== 'open')}" data-free="${berths(s => s.kind === 'open')}">
      <div class="harbor-scene" data-still="harbor">${draft().scene}</div>
      ${code ? `<div class="flags" role="img" aria-label="${code.length === CODE_LENGTH ? 'Room code ' : 'So far '}${escape(spelled(code))}">
        <svg class="rope" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 2Q50 42 100 2"/></svg>
        ${Array.from({ length: CODE_LENGTH }, (_, i) => flag(i)).join('')}</div>` : ''}</div>`;
  }
  /* Before we know who is there: nobody yet, or only the host. */
  const berths = host => IT.SEATS.map((_, seat) => ({ seat, kind: host && !seat ? 'human' : 'open' }));

  /* ---- The way in -------------------------------------------------------------------------------- */

  /* What is in the field so far: a code, or a link with a code at its end. */
  const typed = text => IT.Net.cleanCode((/join-(\w+)/i.exec(text) || [])[1] || text);
  const lettersOf = text => typed(text) || text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

  const nameField = () => `
    <div class="room-field"><label for="room-name">Your name</label>
      <input class="room-input" id="room-name" name="name" type="text" maxlength="14" autocomplete="nickname" autocapitalize="words" spellcheck="false"
        enterkeyhint="go" value="${escape(draft().name)}" aria-describedby="room-name-hint"${draft().name || !draft().typing ? '' : ' autofocus'}>
      <small id="room-name-hint">Everyone in the room sees it</small></div>`;
  const joinButton = look => `<button class="btn ${look}" type="submit" form="room-form" data-do="room-join"${
    draft().typing && !draft().name ? '' : ' autofocus'}>Join Room</button>`;
  const trouble = error => `<p class="room-error" id="room-error" role="alert">${error ? svg('close') + escape(error) : ''}</p>`;

  function choose(room) {
    const d = draft(), error = d.error || (room ? room.error : '');
    const title = text => head('online', text).replace('<h2 ', '<h2 tabindex="-1" ');
    const form = (...inside) => `<form id="room-form" class="room-form">${inside.join('')}</form>`;
    if (d.invite) {
      return title(`You are invited to room ${escape(d.invite)}`) + body(harbor(d.invite, berths(true)), form(nameField(), trouble(error))) +
        foot('<p class="progress">No account needed</p>', button('room-other', 'Use Another Code', 'quiet'), joinButton('jungle'));
    }
    const code = `<label for="room-code">Room code, or the link you were sent</label>
      <div class="code-row"><input class="room-input code" id="room-code" name="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
          enterkeyhint="go" placeholder="K7M2Q" value="${escape(d.code)}" aria-describedby="room-error"${error ? ' aria-invalid="true"' : ''}${
        d.typing && d.name ? ' autofocus' : ''}>${joinButton('jungle').replace(' autofocus', '')}</div>`;
    return title('Play online') + body(harbor(lettersOf(d.code), berths(false)), form(nameField(), `
        <div class="doors">
          <section class="tray door"><h3>Open a room</h3><p>You get a code to share with up to three friends. Computer players take the seats that stay free.</p>
            ${button('room-open', 'Open a Room', 'clay', ' id="room-open"')}</section>
          <section class="tray door"><h3>Join a room</h3>${code}${trouble(error)}</section>
        </div>`)) + foot('<p class="progress">No account needed</p>', button('close', 'Close', 'quiet'));
  }

  /* ---- On the way in, and when the line is down ----------------------------------------------------- */

  /* A picture, a sentence and the buttons. The title takes the keyboard, so that a second press
   * of Enter cannot hit "Cancel". */
  const pause = (room, title, text, ...buttons) => head('online', title).replace('<h2 ', `<h2 tabindex="-1"${draft().sure ? '' : ' data-home'} `) +
    body(harbor(room.role === 'host' && room.status === 'failed' ? '' : room.code, room.seats.length ? inUse(room) : berths(true)),
      `<div class="room-wait">${text}</div>`) + (draft().sure ? sure(CLOSES, 'Close the Room') : foot(...buttons));

  const opening = room => (room.role === 'host' && room.error
    ? pause(room, 'Connection lost', `<p>${escape(room.error)}</p><p>As soon as there is a connection, your room opens again by itself, with the same code.</p>`,
      button('room-leave', 'Close the Room', 'quiet'))
    : pause(room, room.role === 'host' ? 'Opening your room' : `Joining room ${escape(room.code)}`,
      `<p>One moment. ${room.role === 'host' ? 'Then you can share the code above.' : 'Looking for the room.'}</p>
      <p class="slow">This takes longer than usual. Is your internet connection working?</p>`, button('room-leave', 'Cancel', 'quiet')));

  const underway = () => !!IT.game.state.online;      // a game is on the table, and not only a room
  const lost = room => pause(room, 'Connection lost',
    `<p>Trying to get back into the room. ${underway() ? 'Your seat stays yours, and after 20 seconds the computer plays for you until you are back.'
      : 'Your seat is kept for a moment.'}</p>
      ${room.error ? `<p>${escape(room.error)}</p>` : ''}`, button('room-leave', 'Leave the Room', 'quiet'), button('room-retry', 'Try Again', 'jungle'));

  const failed = room => pause(room, room.role === 'host' ? 'The room is not open' : 'Connection lost',
    `<p>${escape(room.error || 'There is no connection.')}</p>
      ${room.role === 'guest' && underway() ? '<p>The game goes on without you, and the computer plays in your seat. You can come back at any time.</p>' : ''}`,
    button('room-leave', room.role === 'host' ? 'Back' : 'Leave the Room', 'quiet'), button('room-retry', 'Try Again', 'jungle'));

  /* ---- The room ------------------------------------------------------------------------------------------ */

  function share(room) {
    const { copied, byHand } = draft();
    const copy = (what, text) => button('room-copy:' + what, copied === what ? svg('check') + 'Copied' : text, 'quiet', what === 'code' && !draft().sure ? ' data-home' : '');
    const hint = room.status === 'lobby' && room.role === 'host' ? ' ' + KEEP_OPEN : '';
    return `<div class="share"><p>${room.link ? 'Friends join with this code, or straight from the link.' : 'Friends join with this code.'}${hint}</p>
      ${copy('code', 'Copy Code')}${room.link ? copy('link', 'Copy Link') : ''}</div>` +
      (byHand ? `<label class="by-hand" for="room-by-hand">Your browser does not let this page copy. Take it from here:
        <input class="room-input" id="room-by-hand" readonly value="${escape(byHand)}"></label>` : '');
  }

  /* One seat: whose it is, what is going on there, and what the host can do about it. */
  function seat(s, text, action = '') {
    return `<li class="${s.kind}${isPerson(s) && !s.connected ? ' gone' : ''}"><span class="seat" style="--pc:${IT.SEATS[s.seat].color}">${svg('outpost')}</span>
      <span class="seat-who"><b>${s.kind === 'open' ? 'Free seat' : escape(s.name)}</b><small>${text}</small></span>${action}</li>`;
  }
  const people = (title, rows) => `<section><h3>${title}</h3><ul class="seats">${rows.join('')}</ul></section>`;
  const inUse = room => room.seats.slice(0, room.settings.players || room.seats.length);

  /* The host really leaves? The question stands where the buttons were. */
  const sure = (text, yes) => foot(`<p class="progress sure" role="alert">${text}</p>`,
    button('room-stay', 'Stay', 'quiet', ' data-home'), button('room-leave', yes, 'coral'));

  function lobby(room) {
    const hosting = room.role === 'host', { settings } = room, here = room.seats.filter(isPerson);
    const about = s => (s.kind === 'open' ? 'For a friend, or a computer player'
      : !s.connected ? 'Connection lost. Seat kept for now.'
        : s.host ? (s.you ? 'You, the host' : 'Host') : s.you ? 'You' : 'Ready to play');
    const remove = s => (hosting && isPerson(s) && !s.you
      ? button('room-free:' + s.seat, svg('close'), 'quiet tiny', ` aria-label="Remove ${escape(s.name)}"`) : '');
    const sizes = [2, 3, 4].map(n => [n, String(n), n < here.length]);
    const options = hosting ? `<form class="room-settings">${
      radios('players', 'Players', here.length > 2 ? `${here.length} of you are here` : 'People and computers', settings.players, sizes)}${
      radios('difficulty', 'Computer rivals', 'How well they plan', settings.difficulty, LEVELS)}${
      radios('board', 'Island', 'Charted is always the same', settings.board, ISLANDS)}</form>`.replaceAll(' autofocus', '')
      : `<dl class="room-facts"><div><dt>Players</dt><dd>${+settings.players}</dd></div>
        <div><dt>Computer rivals</dt><dd>${textOf(LEVELS, settings.difficulty)}</dd></div>
        <div><dt>Island</dt><dd>${textOf(ISLANDS, settings.board)}</dd></div></dl>`;

    return head('online', 'Waiting room').replace('<h2 ', `<h2 tabindex="-1"${hosting ? '' : ' data-home'} `) + body(
      harbor(room.code, inUse(room)), share(room),
      `<div class="room-cols">${people('Who is in', inUse(room).map(s => seat(s, about(s), remove(s))))}
        <section><h3>The game</h3>${options}</section></div>`) +
      (draft().sure ? sure(CLOSES, 'Close the Room')
        : foot(`<p class="progress">${!hosting ? `Waiting for ${escape(hostOf(room))} to start`
          : room.canStart ? 'Start when everybody is here.' : 'Share the code. You can start as soon as somebody joins.'}</p>`,
        button('room-leave', hosting ? 'Close the Room' : 'Leave the Room', 'quiet'),
        hosting ? button('room-start', 'Start Game', 'clay', off(!room.canStart)) : ''));
  }

  function playing(room) {
    const hosting = room.role === 'host', away = mine(room).away, awaited = IT.State.waitingOn(IT.game.state);
    const about = s => (s.kind === 'computer' ? 'Computer player'
      : s.away ? (s.you ? 'The computer is playing for you' : s.connected ? 'Idle. The computer plays for them.' : 'Away. The computer plays for them.')
        : !s.connected ? 'Connection lost. The computer takes over soon.'
          : s.host ? (s.you ? 'You, the host' : 'Host') : s.you ? 'You' : hosting && awaited.includes(s.seat) ? 'The game waits for them' : 'Playing');
    const relieve = s => (hosting && isPerson(s) && !s.you && s.connected && !s.away
      ? button('room-standin:' + s.seat, 'Let the Computer Play', 'quiet', ` aria-label="Let the computer play for ${escape(s.name)}"`) : '');
    const free = room.seats.some(s => s.kind === 'computer');

    return head('online', `Room ${escape(room.code)}`).replace('<h2 ', '<h2 tabindex="-1" ') + body(
      harbor(room.code, room.seats),
      away ? '<p class="room-notice">The computer is playing for you, because you were away.</p>'
        : room.error ? `<p class="room-notice">${escape(room.error)} Until then nobody new can join.</p>` : '',
      `<div class="room-cols">${people('Who is playing', room.seats.map(s => seat(s, about(s), relieve(s))))}
        <section><h3>The room</h3>${share(room)}<p class="room-note">${hosting ? KEEP_OPEN
          : 'If you leave, the computer plays on for you. The same code and name bring you back.'}${
          free ? ' A friend who comes late can take over from a computer player.' : ''}</p></section></div>`) +
      (draft().sure ? sure('If you leave, the game ends for everybody.', 'End the Game')
        : foot(button('room-leave', hosting ? 'End the Game' : 'Leave the Room', 'quiet'),
          away ? button('room-back', 'Take Over Again', 'jungle') : button('close', 'Back to the Game', 'jungle')));
  }

  /* Somebody who never got in goes back to the form, where the mistake can be put right. */
  const outside = room => !room || (room.status === 'failed' && room.role === 'guest' && !room.seats.length);
  function face() {
    const room = info();
    return outside(room) ? choose(room) : { opening, lobby, playing, reconnecting: lost, failed }[room.status](room);
  }

  /* ---- Commands --------------------------------------------------------------------------------------------- */

  const focus = id => { const field = document.getElementById(id); if (field) { field.focus(); if (field.select) field.select(); } };

  async function copy(what) {
    const d = draft(), text = info()[what], done = await write(text);
    Object.assign(d, done ? { copied: what, byHand: '', said: what === 'code' ? 'Code copied.' : 'Link copied.' } : { copied: '', byHand: text });
    repaint();
    if (!done) return focus('room-by-hand');
    setTimeout(() => { if (d.copied === what) { d.copied = ''; repaint(); } }, COPIED_MS);
  }
  /* A page that may not use the clipboard can often still copy what is selected. */
  async function write(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* refused, or not a secure page */ }
    if (!own()) return false;
    const field = document.createElement('textarea'), had = document.activeElement;
    field.value = text;
    field.className = 'sr-only';
    own().box.append(field);
    field.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { /* not that way either */ }
    field.remove();
    had.focus({ preventScroll: true });
    return done;
  }

  const commands = {
    'room-open'() { const d = draft(); d.sure = false; IT.Room.open(d.name); },
    'room-join'() {
      const d = draft(), code = d.invite || typed(d.code);
      if (code) { d.error = ''; return IT.Room.join(code, d.name); }
      // Enter after typing a name, and no code: that is somebody who wants to open a room.
      if (!d.code.trim() && document.activeElement.id === 'room-name') return focus('room-open');
      d.error = d.code.trim() ? `That is not a room code. A code has ${CODE_LENGTH} letters and numbers.` : 'Type the code first.';
      repaint();
      focus('room-code');
    },
    'room-other'() {
      Object.assign(draft(), { invite: '', code: '', error: '' });
      if (info()) IT.Room.leave(); else repaint();
      focus('room-code');
    },
    'room-copy': copy,
    'room-free': id => IT.Room.free(+id),
    'room-start': () => IT.Room.start(),
    'room-standin': id => IT.Room.standIn(+id),
    'room-back'() { IT.Room.back(); dismiss(); },
    'room-retry': () => IT.Room.retry(),
    'room-stay'() { draft().sure = false; repaint(); },
    /* Leaving costs a guest nothing. When the host leaves, it is over for everybody, so ask. */
    'room-leave'() {
      const d = draft(), room = info();
      const harmless = !room || room.role === 'guest' || (room.status !== 'playing' && alone(room));
      if (!harmless && !d.sure) { d.sure = true; return repaint(); }
      d.sure = false;
      // Whoever was inside and goes is done with this code. An attempt that was cancelled can be made again.
      if (room && room.status !== 'opening') Object.assign(d, { invite: '', code: '' });
      IT.Room.leave();
    }
  };

  function change({ name, value }) {
    if (!['players', 'difficulty', 'board'].includes(name)) return;
    IT.Room.set(name, name === 'players' ? +value : value);
    repaint();                          // in case it was not possible
  }

  /* Keep what is typed, so that a repaint can never lose it. */
  function input(field) {
    const d = draft(), { name, value } = field;
    if (name === 'name') d.name = value;
    if (name !== 'code') return;
    // As soon as there is a whole code, from a link or from the keyboard, show just that.
    const code = typed(value);
    d.code = code || value;
    if (code && value !== code) field.value = code;
    d.error = '';
    if (info()) IT.Room.leave(); else repaint();      // a failed attempt is forgotten
  }

  /* ---- News ------------------------------------------------------------------------------------------------- */

  let before = null;                    // what info() said last time

  /* Who came and who went since then. room.js itself reports when the computer takes over. */
  function news(was, now) {
    if (!was || !now || was.code !== now.code) return [];
    const others = room => room.seats.filter(s => isPerson(s) && !s.you);
    const waiting = was.status === 'lobby' && now.status === 'lobby', told = [];
    for (const s of others(now)) {
      const old = others(was).find(o => o.name === s.name);
      if (!old) {
        if (waiting) {
          told.push(`${s.name} has joined the room.`);
          IT.Audio.playMultiplayer('join', `join:${now.code}:${s.name}`);
        }
      } else if (old.connected && !s.connected) {
        told.push(`${s.name} has lost the connection.`);
        IT.Audio.playMultiplayer('leave', `drop:${now.code}:${s.name}`);
      } else if (!old.connected && s.connected) {
        told.push(`${s.name} is back.`);
        IT.Audio.playMultiplayer('reconnect', `back:${now.code}:${s.name}`);
      }
    }
    for (const o of others(was)) {
      if (waiting && !others(now).some(s => s.name === o.name)) {
        told.push(`${o.name} has left the room.`);
        IT.Audio.playMultiplayer('leave', `leave:${now.code}:${o.name}`);
      }
    }
    return told;
  }
  /* For those who cannot see that the page has changed. */
  function arrival(was, now) {
    if (!now || now.status !== 'lobby' || (was && was.status === 'lobby')) return '';
    return now.role === 'host' ? `The room is open. The code is ${spelled(now.code)}.` : `You are in the room. Waiting for ${hostOf(now)} to start.`;
  }

  /* Runs after every change to the room or the game. */
  function watch() {
    const was = before, now = before = info(), told = news(was, now);
    if (own()) {
      const said = [arrival(was, now), ...told].filter(Boolean).join(' ');
      if (said) { own().draft.said = said; repaint(); }
      return;
    }
    told.forEach(text => IT.UI.toast(text));
    // This cannot wait: there is no way back into the room without a decision.
    if (now && now.status === 'failed' && !(was && was.status === 'failed')) IT.Dialogs.open('online');
  }

  IT.Dialogs.add('online', {
    html: () => `<p class="sr-only" id="room-said" role="status">${escape(draft().said)}</p>` + face(),
    look: 'room', info: true, live: true, fits: () => true, change, input, watch,
    draft() {
      const room = info();
      return {
        name: IT.Room.savedName(), invite: room ? '' : IT.Room.invite(), code: outside(room) && room ? room.code : '', error: '', said: '',
        scene: IT.Scenes.harbor(), typing: matchMedia('(hover: hover)').matches      // a phone would cover the page with its keyboard
      };
    },
    /* Somebody followed a link while the dialog was open. */
    again() {
      const code = info() ? '' : IT.Room.invite();
      if (code) { Object.assign(own().draft, { invite: code, error: '' }); repaint(); }
    },
    /* An attempt that failed before anybody else was there is over when its message has been read. */
    dismissed() { const room = info(); if (room && room.status === 'failed' && alone(room)) IT.Room.leave(); }
  }, commands);
})(globalThis.IT = globalThis.IT || {});
