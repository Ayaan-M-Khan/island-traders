/* chat.js: what people in a room say to each other, in words or with one of six faces. It is a part of the room's dialog,
 * see lobby.js. room.js carries it, and keeps the last lines. Whatever somebody says while that dialog is not open
 * pops up like other news, and the button that opens the room counts what has not been read.
 *
 * All of it was typed by other people, so it is escaped on its way into the markup.
 */
(function (IT) {
  'use strict';

  const { button, escape, flip, draft } = IT.Dialogs.parts;
  const SAY = { cheer: 'Well played!', luck: 'Good luck!', nice: 'Nice one!', oh: 'Oh no!', hurry: 'Your turn!', thanks: 'Thank you!' };

  /* The faces: a round one each, with eyes, a mouth and one thing more. */
  const eyes = '<circle cx="8.4" cy="10" r="1.5" fill="#213c3d"/><circle cx="15.6" cy="10" r="1.5" fill="#213c3d"/>';
  const line = (d, more = '') => `<path d="${d}" fill="none" stroke="#213c3d" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"${more}/>`;
  const LOOKS = {
    cheer: ['#ffd76b', line('M6.6 10.4q1.8-2.4 3.6 0M13.8 10.4q1.8-2.4 3.6 0') + '<path d="M7 13.4h10a5 5 0 0 1-10 0z" fill="#213c3d"/>'],
    luck: ['#a9dfb4', eyes + line('M8 14.6q4 3.4 8 0') + '<path d="M12 5.4C9.6 3.6 10 1 12 2.4 14 1 14.4 3.6 12 5.4z" fill="#2f7d4f"/>'],
    nice: ['#ffc98f', '<circle cx="8.4" cy="10" r="1.5" fill="#213c3d"/>' + line('M13.8 10h3.4M8 14.2q4 4 8 0')],
    oh: ['#b9d7f2', eyes + '<ellipse cx="12" cy="16" rx="2" ry="2.5" fill="#213c3d"/>' + line('M6.6 6.8 9 6M17.4 6.8 15 6')],
    hurry: ['#e6d5f5', eyes + line('M8.6 15.4h6.8') + line('M12 2.2v3.2l2 1.1')],
    thanks: ['#ffb9b0', line('M6.8 10.4q1.6 1.8 3.2 0M14 10.4q1.6 1.8 3.2 0M8.4 14.6q3.6 3 7.2 0') + '<circle cx="6.2" cy="13.4" r="1.4" fill="#e8736a"/><circle cx="17.8" cy="13.4" r="1.4" fill="#e8736a"/>']
  };
  const face = name => `<svg class="face" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10.6" fill="${LOOKS[name][0]}" stroke="#213c3d" stroke-width="1.2"/>${LOOKS[name][1]}</svg>`;

  const mineOf = room => (room.watching ? null : room.seat);
  const who = (room, l) => (l.seat >= 0 && l.seat === mineOf(room) ? 'You' : escape(l.name));
  const dot = l => `<i class="chat-dot" style="--pc:${l.seat >= 0 ? IT.SEATS[l.seat].color : '#8d9894'}"></i>`;

  /* `typed` is what stands in the field, for a repaint. */
  function html(room) {
    const { lines } = room, d = draft();
    return `<section class="chat" aria-labelledby="chat-title"><h3 id="chat-title">Talk</h3>
      <ol class="chat-lines" role="log" aria-label="What has been said" tabindex="0">${lines.length ? lines.map(l => `<li>${dot(l)}<span><b>${who(room, l)}</b> ${l.face ? face(l.face) + SAY[l.face] : escape(l.text)}</span></li>`).join('')
        : '<li class="chat-none">Nobody has said anything yet.</li>'}</ol>
      <div class="chat-faces" role="group" aria-label="Quick reactions">${IT.Room.FACES.map(name => button('chat-face:' + name, face(name), 'quiet tiny', ` aria-label="${SAY[name]}" title="${SAY[name]}"`)).join('')}</div>
      <form class="chat-form" id="chat-form"><label class="sr-only" for="chat-text">Say something to everybody in the room</label>
        <input class="room-input" id="chat-text" name="chat" type="text" maxlength="${IT.Room.WORDS}" autocomplete="off" enterkeyhint="send" placeholder="Say something" value="${escape(d.chat || '')}">
        <button class="btn jungle" type="submit" data-do="chat-send">Send</button></form>
      ${flip('chatNews', 'Show it on the map', 'While this window is closed, messages pop up there', IT.game.settings.chatNews)}</section>`;
  }

  /* ---- News ---- */

  let code = null, seen = 0;            // the last line that somebody at this screen can have read
  let unread = 0;
  function watch(room, open) {
    if (room && !room.lines) return;
    if (!room) { code = null; seen = unread = 0; return badge(); }
    const last = room.lines.length ? room.lines[room.lines.length - 1].id : 0;
    if (code !== room.code || last < seen) { code = room.code; seen = last; unread = 0; return badge(); }      // what was said before is no news
    const fresh = room.lines.filter(l => l.id > seen && (l.seat < 0 || l.seat !== mineOf(room)));
    seen = last;
    if (open) { unread = 0; return badge(); }
    unread += fresh.length;
    badge();
    if (IT.game.settings.chatNews) for (const l of fresh.slice(-3)) IT.UI.toast(`${l.name}: ${l.face ? SAY[l.face] : l.text}`);
  }
  function badge() {
    const b = document.querySelector('.topbar [data-do="online"]');
    if (unread) b.dataset.unread = Math.min(unread, 99); else delete b.dataset.unread;
  }

  const commands = {
    'chat-send'() {
      const d = draft(), text = (d.chat || '').trim();
      if (text) IT.Room.say({ text });
      d.chat = '';
      const field = document.querySelector('#chat-text');
      if (field) { field.value = ''; field.focus(); }
    },
    'chat-face': name => IT.Room.say({ face: name })
  };

  IT.Chat = { html, watch, commands, read() { unread = 0; badge(); } };
})(globalThis.IT = globalThis.IT || {});
