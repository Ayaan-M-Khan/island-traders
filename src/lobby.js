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

  const { head, body, foot, button, off, seg, radios, flip, still, escape, plural, list, LEVELS, draft, entry, paint, dismiss } = IT.Dialogs.parts;
  const { svg } = IT.Icons;
  const CODE_LENGTH = 5;
  const COPIED_MS = 2500;               // how long a button says "Copied"

  const info = () => IT.Room.info();
  const own = () => entry('online');    // this dialog, while it is open. Something else may lie on top of it
  const repaint = () => paint(own());
  const textOf = (options, value) => (options.find(([v]) => v === value) || ['', ''])[1];
  const isPerson = s => s.kind === 'human', isBot = s => s.kind === 'computer';
  const hostOf = room => (room.seats.find(s => s.host) || { name: 'the host' }).name;
  const mine = room => room.seats.find(s => s.you) || {};
  const alone = room => !room.seats.some(s => isPerson(s) && !s.you);
  /* A code is read out letter by letter. */
  const spelled = code => [...code].join(' ');
  const KEEP_OPEN = 'Keep this tab open, because the game runs here, in your browser. While you are away, it waits for you.';
  /* At a table of the server nobody has to stay. */
  const stays = room => 'The game runs on the server, so anybody may close the page and come back. ' +
    (room.keeps === false ? 'This server keeps no copies: if it restarts, the game is lost.' : 'You find it again under “Continue an online game”.');
  const WAITS = IT.Room.WAITS.map(n => [n, !n ? 'Off' : n < 60 ? n + ' s' : n / 60 + ' min']);
  const CLOSES = 'If you leave, the room closes for everybody.';

  /* ---- The harbour: the code on a line of flags, a boat for every person and a buoy for every bot ---- */

  function harbor(code, seats) {
    const berths = test => seats.filter(test).map(s => s.seat).join(' ');
    const flag = i => `<span class="flag${code[i] ? '' : ' blank'}" style="--i:${i}"><b>${escape(code[i] || '')}</b></span>`;
    return `<div class="harbor" data-boats="${berths(isPerson)}" data-buoys="${berths(isBot)}">
      <div class="harbor-scene" data-still="harbor">${draft().scene}</div>
      ${code ? `<div class="flags" role="img" aria-label="${code.length === CODE_LENGTH ? 'Room code ' : 'So far '}${escape(spelled(code))}">
        <svg class="rope" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 2Q50 42 100 2"/></svg>
        ${Array.from({ length: CODE_LENGTH }, (_, i) => flag(i)).join('')}</div>` : ''}</div>`;
  }
  /* Before we know who is there: nobody yet, or only the host. */
  const berths = host => IT.SEATS.map((_, seat) => ({ seat, kind: host && !seat ? 'human' : 'computer' }));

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

  /* When somebody last played, in words. */
  function ago(at) {
    const minutes = Math.round((Date.now() - at) / 60000), hours = Math.round(minutes / 60), days = Math.round(hours / 24);
    return minutes < 2 ? 'just now' : minutes < 60 ? minutes + ' minutes ago' : hours < 24 ? plural(hours, 'hour') + ' ago' : plural(days, 'day') + ' ago';
  }
  /* Games at a table of the server in which this browser took part. */
  function earlier() {
    const all = IT.Room.games();
    return !all.length ? '' : `<section class="tray kept-rooms"><h3>Continue an online game</h3><ul>${all.map(({ code, players, at }) =>
      `<li><span><b>${escape(code)}</b> ${escape(list.format(players.filter(Boolean)))}<small>Last played ${ago(at)}</small></span>
        ${button('room-continue:' + code, 'Continue', 'jungle', ` aria-label="Continue the game in room ${escape(spelled(code))}"`)}${
        button('room-forget:' + code, svg('close'), 'quiet tiny', ` aria-label="Remove room ${escape(spelled(code))} from this list"`)}</li>`).join('')}</ul></section>`;
  }

  function choose(room) {
    const d = draft(), error = d.error || (room ? room.error : '');
    const title = text => head('online', text).replace('<h2 ', '<h2 tabindex="-1" ');
    const form = (...inside) => `<form id="room-form" class="room-form">${inside.join('')}</form>`;
    if (d.invite) {
      return title(`You are invited to room ${escape(d.invite)}`) + body(harbor(d.invite, berths(true)), form(nameField(), trouble(error))) +
        foot('<p class="progress">No account needed</p>', button('room-other', 'Use Another Code', 'quiet'), button('room-watch', 'Only Watch', 'quiet'), joinButton('jungle'));
    }
    const code = `<label for="room-code">Room code, or the link you were sent</label>
      <div class="code-row"><input class="room-input code" id="room-code" name="code" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"
          enterkeyhint="go" placeholder="K7M2Q" value="${escape(d.code)}" aria-describedby="room-error"${error ? ' aria-invalid="true"' : ''}${
        d.typing && d.name ? ' autofocus' : ''}>${joinButton('jungle').replace(' autofocus', '')}</div>${button('room-watch', 'Only Watch', 'quiet watch')}`;
    return title('Play online') + body(harbor(lettersOf(d.code), berths(false)), form(nameField(), `
        <div class="doors">
          <section class="tray door"><h3>Open a room</h3><p>You get a code to share with up to six friends. You decide if bots take the empty seats.</p>
            ${button('room-open', 'Open a Room', 'clay', ' id="room-open"')}</section>
          <section class="tray door"><h3>Join a room</h3>${code}${trouble(error)}</section>
        </div>`), earlier()) + foot('<p class="progress">No account needed</p>', button('close', 'Close', 'quiet'));
  }

  /* ---- On the way in, and when the line is down ----------------------------------------------------- */

  /* A picture, a sentence and the buttons. The title takes the keyboard, so that a second press
   * of Enter cannot hit "Cancel". */
  const pause = (room, title, text, ...buttons) => head('online', title).replace('<h2 ', `<h2 tabindex="-1"${draft().sure ? '' : ' data-home'} `) +
    body(harbor(room.role === 'host' && room.status === 'failed' ? '' : room.code, room.seats.length ? room.seats : berths(true)),
      `<div class="room-wait">${text}</div>`) + (draft().sure ? sure(CLOSES, 'Close the Room') : foot(...buttons));

  const opening = room => (room.role === 'host' && room.error
    ? pause(room, 'Connection lost', `<p>${escape(room.error)}</p><p>As soon as there is a connection, your room opens again by itself, with the same code.</p>`,
      button('room-leave', 'Close the Room', 'quiet'))
    : room.asleep ? pause(room, 'Waiting for the host', `<p>${escape(room.error)}</p>`, button('room-leave', 'Cancel', 'quiet'))
    : pause(room, room.role === 'host' ? 'Opening your room' : `Joining room ${escape(room.code)}`,
      `<p>One moment. ${room.role === 'host' ? 'Then you can share the code above.' : 'Looking for the room.'}</p>
      <p class="slow">This takes longer than usual. Is your internet connection working?</p>`, button('room-leave', 'Cancel', 'quiet')));

  const underway = () => !!IT.game.state.online;      // a game is on the table, and not only a room
  const lost = room => pause(room, 'Connection lost',
    `<p>Trying to get back into the room. ${underway() ? `Your seat stays yours. ${room.table ? 'The game waits for you for a while, if the room is set to do so.' : 'After 20 seconds the computer plays for you until you are back.'}`
      : 'Your seat is kept for a moment.'}</p>
      ${room.error ? `<p>${escape(room.error)}</p>` : ''}`, button('room-leave', 'Leave the Room', 'quiet'), button('room-retry', 'Try Again', 'jungle'));

  const failed = room => pause(room, room.role === 'host' && (!room.table || !room.seats.length) ? 'The room is not open' : 'Connection lost',
    `<p>${escape(room.error || 'There is no connection.')}</p>
      ${(room.role === 'guest' || room.table) && underway() && room.seats.length && !room.lost ? '<p>The game goes on without you, and the computer plays in your seat. You can come back at any time.</p>' : ''}`,
    button('room-leave', room.role === 'host' ? 'Back' : 'Leave the Room', 'quiet'), room.lost ? '' : button('room-retry', 'Try Again', 'jungle'));

  /* ---- The room ------------------------------------------------------------------------------------------ */

  function share(room) {
    const { copied, byHand } = draft();
    const copy = (what, text) => button('room-copy:' + what, copied === what ? svg('check') + 'Copied' : text, 'quiet', what === 'code' && !draft().sure ? ' data-home' : '');
    const hint = room.status === 'lobby' && room.role === 'host' ? ' ' + (room.table ? stays(room) : KEEP_OPEN) : '';
    return `<div class="share"><p>${room.link ? 'Friends join with this code, or straight from the link.' : 'Friends join with this code.'}${hint}</p>
      ${copy('code', 'Copy Code')}${room.link ? copy('link', 'Copy Link') : ''}${
        room.link && navigator.share ? button('room-share', svg('share') + 'Share', 'quiet') : ''}</div>` +
      (byHand ? `<label class="by-hand" for="room-by-hand">Your browser does not let this page copy. Take it from here:
        <input class="room-input" id="room-by-hand" readonly value="${escape(byHand)}"></label>` : '');
  }

  /* One seat: who has it, what is going on there, and what the host can do about it. */
  const KINDS = { human: svg('person') + 'Human', computer: svg('computer') + 'Bot' };
  function seat(s, text, ...tools) {
    return `<li class="${s.kind}${isPerson(s) && !s.connected ? ' gone' : ''}"><span class="seat" style="--pc:${IT.SEATS[s.seat].color}">${svg('outpost')}</span>
      <span class="seat-who"><b>${s.kind === 'open' ? 'Free seat' : escape(s.name)}</b><small>${
        KINDS[s.kind] ? `<span class="kind">${KINDS[s.kind]}</span> ` : ''}${text}</small></span>${tools.join('')}</li>`;
  }
  const people = (title, rows, ...more) => `<section><h3>${title}</h3><ul class="seats">${rows.join('')}</ul>${more.join('')}</section>`;
  const level = s => 'Level: ' + textOf(LEVELS, s.level);

  /* Those who have no seat and only watch. */
  const lookers = ({ watchers }) => (watchers.length ? `<p class="lookers">${svg('eye')}<span>Looking on: ${escape(list.format(watchers))}</span></p>` : '');

  /* Who would play if the game began now? room.js has the same rules in start(). */
  function crew({ seats, settings }) {
    const gone = seats.filter(s => isPerson(s) && !s.connected), humans = seats.filter(isPerson).length - gone.length;
    const bots = seats.filter(isBot).length + (settings.fill ? gone.length : 0);
    return { humans, gone, text: plural(humans, 'human') + (bots ? ' and ' + plural(bots, 'bot') : ', no bots') };
  }
  /* What the button beside it will do, or what is missing. */
  function outlook(room) {
    const { gone, text } = crew(room), one = gone.length === 1;
    const lost = gone.length ? `${list.format(gone.map(s => escape(s.name)))} ${one ? 'has' : 'have'} lost the connection` : '';
    if (!room.canStart) return (lost ? lost + '. ' : '') + 'Add a bot to play alone, or share the code.';
    return `Starts with ${text}.` + (!lost ? '' : room.settings.fill ? ` ${lost}, so ${one ? 'a bot takes that seat' : 'bots take those seats'}.` : ` ${lost} and would be left out.`);
  }

  /* The host really leaves? The question stands where the buttons were. */
  const sure = (text, yes) => foot(`<p class="progress sure" role="alert">${text}</p>`,
    button('room-stay', 'Stay', 'quiet', ' data-home'), button('room-leave', yes, 'coral'));

  function lobby(room) {
    const hosting = room.role === 'host', { settings, seats } = room, here = seats.filter(isPerson), { note } = draft();
    const about = s => (s.kind === 'open' ? 'For a friend' : isBot(s) ? (hosting ? '' : level(s))
      : !s.connected ? 'Connection lost. Seat kept for now.'
        : s.host ? (s.you ? 'You, the host' : 'Host') : s.you ? 'You' : 'Ready');
    const tools = s => (!hosting || s.you ? [] : s.kind === 'open'
      ? [button('room-add:' + s.seat, svg('plus') + 'Add bot', 'quiet', ` aria-label="Add bot to seat ${s.seat + 1}"`)]
      : [isBot(s) ? still(seg('level-' + s.name, `aria-label="Level of ${s.name}"`, s.level, LEVELS)) : '',
        button('room-free:' + escape(s.name), svg('close'), 'quiet tiny', ` aria-label="Remove ${escape(s.name)}"`)]);
    const counts = [2, 3, 4, 5, 6, 7].map(n => [n, String(n), n < here.length]);
    const table = !hosting ? `<dl class="room-facts"><div><dt>Players</dt><dd>${+settings.players}</dd></div>
        <div><dt>Fill empty seats with AI</dt><dd>${settings.fill ? 'On' : 'Off'}</dd></div>${
          room.table ? `<div><dt>Wait for lost players</dt><dd>${textOf(WAITS, settings.wait)}</dd></div>` : ''}</dl>`
      : `<div class="room-settings">${still(radios('players', 'Players', here.length > 2 ? `${here.length} of you are here` : 'Seats for people and bots', settings.players, counts))}${
        flip('fill', 'Fill empty seats with AI', settings.fill ? 'A bot plays where nobody sits' : 'An empty seat is not in the game', settings.fill)}${
        room.table ? still(radios('wait', 'Wait for lost players', 'The game pauses while somebody is away', settings.wait, WAITS)) : ''}</div>`;
    const { humans, text } = crew(room), waiting = `Waiting for ${escape(hostOf(room))} to start${humans > 1 ? ' with ' + text : ''}.`;

    const aside = lookers(room);
    return head('online', 'Waiting room').replace('<h2 ', `<h2 tabindex="-1"${hosting ? '' : ' data-home'} `) + body(
      harbor(room.code, seats), share(room),
      `<div class="room-cols">${people('Who is in', seats.map(s => seat(s, about(s), ...tools(s))),
        `<p class="seats-note" role="status">${escape(note)}</p>`, aside, hosting ? '' : table, IT.Chat.html(room)).replace('<ul', (hosting ? table : '') + '<ul')}
        <section><h3>The island</h3>${IT.House.form(settings, { editable: hosting, seed: room.seed })}</section></div>`) +
      (draft().sure ? sure(CLOSES, 'Close the Room')
        : foot(`<p class="progress" role="status">${hosting ? outlook(room) : waiting}</p>`,
          button('room-leave', hosting && !room.table ? 'Close the Room' : 'Leave the Room', 'quiet'),
          room.watching ? button('room-sit', 'Take a Seat', 'jungle') : '', hosting ? button('room-start', 'Start Game', 'clay', off(!room.canStart)) : ''));
  }

  function playing(room) {
    const hosting = room.role === 'host', away = mine(room).away, awaited = IT.State.waitingOn(IT.game.state);
    const about = s => (isBot(s) ? level(s)
      : s.away ? (s.you ? 'The computer is playing for you' : s.connected ? 'Idle. The computer plays for them.' : 'Away. The computer plays for them.')
        : !s.connected ? (room.table ? 'Connection lost. The game waits.' : 'Connection lost. The computer takes over soon.')
          : s.host ? (s.you ? 'You, the host' : 'Host') : s.you ? 'You' : hosting && awaited.includes(s.seat) ? 'The game waits for them' : 'Playing');
    const relieve = s => (hosting && isPerson(s) && !s.you && s.connected && !s.away
      ? button('room-standin:' + s.seat, 'Let the Computer Play', 'quiet', ` aria-label="Let the computer play for ${escape(s.name)}"`)
      : hosting && room.table && isPerson(s) && !s.you ? button('room-free:' + escape(s.name), 'Free the Seat', 'quiet', ` aria-label="Free the seat of ${escape(s.name)} for somebody else"`) : '');

    return head('online', `Room ${escape(room.code)}`).replace('<h2 ', '<h2 tabindex="-1" ') + body(
      harbor(room.code, room.seats),
      away ? '<p class="room-notice">The computer is playing for you, because you were away.</p>'
        : room.error ? `<p class="room-notice">${escape(room.error)} Until then nobody new can join.</p>` : '',
      `<div class="room-cols">${people('Who is playing', room.seats.map(s => seat(s, about(s), relieve(s))), lookers(room))}
        <section><h3>The room</h3>${share(room)}${hosting && room.table ? still(radios('wait', 'Wait for lost players', 'The game pauses while somebody is away', room.settings.wait, WAITS)) : ''}<p class="room-note">${
          room.table ? stays(room) + (hosting ? ' If you leave, somebody else becomes the host.' : '') : hosting ? KEEP_OPEN
          : 'If you leave, the computer plays on for you. The same code and name bring you back.'} ${
          room.seats.some(isBot) ? 'A friend who comes late can take over from a bot.' : 'Without bots, a friend who comes late may have to wait for the next game.'}</p></section></div>`, IT.Chat.html(room)) +
      (draft().sure ? sure('If you leave, the game ends for everybody.', 'End the Game')
        : foot(button('room-leave', hosting && !room.table ? 'End the Game' : 'Leave the Room', 'quiet'),
          room.watching && room.seats.some(s => isBot(s) || s.away) ? button('room-sit', 'Take a Seat', 'quiet') : '', away ? button('room-back', 'Take Over Again', 'jungle') : button('close', 'Back to the Game', 'jungle')));
  }

  /* Somebody who never got in goes back to the form, where the mistake can be put right. */
  const outside = room => !room || (room.status === 'failed' && room.role === 'guest' && !room.seats.length);
  function face() {
    const room = info();
    return outside(room) ? choose(room) : { opening, lobby, playing, reconnecting: lost, failed }[room.status](room);
  }

  /* ---- Commands --------------------------------------------------------------------------------------------- */

  const focus = id => { const field = document.getElementById(id); if (field) { field.focus(); if (field.select) field.select(); } };

  /* After a change to the list the keyboard goes on at its end: with a free seat, or with the level of the last bot. */
  const toLast = what => { const spot = [...own().box.querySelectorAll(what)].pop(); if (spot) spot.focus(); };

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

  /* Into the room with this code, for a seat or only to watch. */
  function enter(watch) {
    const d = draft(), code = d.invite || typed(d.code);
    if (code) { d.error = ''; return watch ? IT.Room.join(code, d.name, undefined, 0, { watch }) : IT.Room.join(code, d.name); }
    d.error = d.code.trim() ? `That is not a room code. A code has ${CODE_LENGTH} letters and numbers.` : 'Type the code first.';
    repaint();
    focus('room-code');
  }

  const commands = {
    ...IT.Chat.commands,
    'room-watch': () => enter(true),
    'room-sit'() { const { code } = info(); IT.Room.join(code, IT.Room.savedName()); },
    'room-vote': () => IT.Room.vote(0, !mine(info()).vote),
    'room-open'() { const d = draft(); d.sure = false; IT.Room.open(d.name); },
    'room-join'() {
      // Enter after typing a name, and no code: that is somebody who wants to open a room.
      if (!draft().invite && !draft().code.trim() && document.activeElement.id === 'room-name') return focus('room-open');
      enter();
    },
    'room-other'() {
      Object.assign(draft(), { invite: '', code: '', error: '' });
      if (info()) IT.Room.leave(); else repaint();
      focus('room-code');
    },
    'room-copy': copy,
    /* The phone has a sheet of its own for this, with everything that can send a link. To close it is an answer as well. */
    async 'room-share'() {
      const { code, link } = info();
      try {
        await navigator.share({ title: IT.NAME, text: `Join my room ${code} in ${IT.NAME}.`, url: link });
      } catch (e) {
        if (!['AbortError', 'InvalidStateError'].includes(e.name)) copy('link');      // a page inside of another one may not do it
      }
    },
    /* By name, for the others move up at once. */
    'room-free'(name) {
      const d = draft(), { seats, settings } = info(), seat = seats.findIndex(s => s.name === name);
      d.note = isBot(seats[seat]) && settings.fill ? `You removed ${name}, so “Fill empty seats with AI” is off now.` : '';
      IT.Room.free(seat);
      toLast('[data-do^="room-add"], .seats input:checked');
    },
    'room-add'() {
      draft().note = '';
      IT.Room.addBot();
      toLast('.seats input:checked');
    },
    'room-start': () => IT.Room.start(),
    'room-continue': code => IT.Room.goBack(code),
    'room-forget'(code) { IT.Room.forget(code); repaint(); focus('room-name'); },
    'room-standin': id => IT.Room.standIn(+id),
    'room-back'() { IT.Room.back(); dismiss(); },
    'room-retry': () => IT.Room.retry(),
    'room-stay'() { draft().sure = false; repaint(); },
    /* Leaving costs a guest nothing. When the host leaves, it is over for everybody, so ask. */
    'room-leave'() {
      const d = draft(), room = info();
      const harmless = !room || room.table || room.role === 'guest' || (room.status !== 'playing' && alone(room));
      if (!harmless && !d.sure) { d.sure = true; return repaint(); }
      d.sure = false;
      // Whoever was inside and goes is done with this code. An attempt that was cancelled can be made again.
      if (room && room.status !== 'opening') Object.assign(d, { invite: '', code: '' });
      IT.Room.leave();
    }
  };

  function change({ name, value, checked }) {
    const [, rival] = name.split('level-');
    draft().note = '';
    if (name === 'chat') return;
    if (name === 'chatNews') { IT.game.setSetting(name, checked); return repaint(); }
    if (rival) IT.Room.setLevel(info().seats.findIndex(s => isBot(s) && s.name === rival), value);
    else if (name === 'fill') IT.Room.set(name, checked);
    else if (name === 'wait') IT.Room.set(name, +value);
    else {
      const choice = info() && IT.House.picked({ name, value, checked }, info().settings.players);
      if (!choice) return;              // a name or a code
      IT.Room.set(...choice);
    }
    repaint();                          // in case it was not possible
  }

  /* Keep what is typed, so that a repaint can never lose it. */
  function input(field) {
    const d = draft(), { name, value } = field;
    if (name === 'name') d.name = value;
    if (name === 'chat') { d.chat = value; return; }
    if (name !== 'code') return IT.House.input(field);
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
    IT.Chat.watch(now && now.status !== 'failed' ? now : null, !!own());
    if (own()) {
      const said = [arrival(was, now), ...told].filter(Boolean).join(' ');
      const over = now && now.status === 'failed' && !(was && was.status === 'failed'), d = own().draft;
      if (over) d.code = d.code || now.code || '';      // to try again later
      if (said || over) { d.said = said; repaint(); }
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
      IT.Chat.read();
      if (!room) IT.Net.findTables();   // asked now, so that the answer is there when a room is opened
      return {
        house: { live: true, set: (key, value) => IT.Room.set(key, value), reseed: () => IT.Room.reseed() },
        name: IT.Room.savedName(), invite: room ? '' : IT.Room.invite(), code: outside(room) && room ? room.code : '', error: '', said: '', note: '',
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
