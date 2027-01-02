/* dialogs.js: the dialogs for playing with other people, in a real browser but without a network.
 *
 *   node --test tests/browser/dialogs.js            all of it, in about a quarter of a minute
 *
 * It needs Playwright with Chromium. Without them every test is skipped, and says so.
 *
 * The room is made of cardboard: info() says whatever a test wants to see, and the other functions
 * of room.js only leave a note that they were called. The game on the table is a real one. It lies
 * here, in `s`, and the page gets to see of it what a guest in that seat would see.
 */
'use strict';

const { it, after } = require('node:test');
const assert = require('node:assert/strict');
const { IT, launch, missing, open, watched } = require('./page.js');

const { State: S, Rules: R, RESOURCES: RES } = IT;
const browser = launch();

/* `needs` is something that not every engine has: see engines.js. */
function test(name, { needs, ...options }, play) {
  it(name, { timeout: 30000 }, async t => {
    const b = await browser;
    if (typeof b === 'string' || missing(needs)) return t.skip(missing(needs) || b);
    const g = await open(b, options);
    try {
      await watched(name, () => [g.page], async () => {
        await g.page.evaluate(cardboard);
        await play(g);
      });
    } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}
after(async () => { const b = await browser; if (b.close) await b.close(); });

/* ---- The cardboard room ------------------------------------------------------------------------ */

/* Runs in the page. */
function cardboard() {
  Object.assign(window, { room: null, invited: '', asked: [] });
  const note = name => (...args) => { asked.push([name, ...args]); return { ok: true, pending: true, error: null, events: [] }; };
  for (const name of ['open', 'join', 'leave', 'retry', 'set', 'reseed', 'setLevel', 'addBot', 'free', 'start', 'again', 'regroup', 'standIn', 'back', 'request']) IT.Room[name] = note(name);
  addEventListener('submit', note('submit'), true);      // a frame around the page may forbid forms, so there should be none
  Object.assign(IT.Room, {
    info: () => structuredClone(room), invite: () => invited, savedName: () => 'Ayla', share() {},
    isHost: () => !!room && room.role === 'host', leads: () => !!room && room.role === 'host', isGuest: () => !!room && room.role === 'guest'
  });
}

const CODE = 'K7M2Q', LINK = 'https://example.org/play/#join-' + CODE;
/* What info() would say. `people` are names, or seats with something special about them. A name with a star is a bot.
 * Seats that are left are free in the waiting room. In a game there is no free seat, so Mako has it. */
function room(role, status, people = [], { settings, ...more } = {}) {
  const you = role === 'host' ? 0 : 1, rest = status === 'playing' ? 'Mako*' : { kind: 'open', name: '', connected: false };
  const seats = people.length ? Array.from({ length: (settings && settings.players) || 4 }, (_, seat) => {
    const who = people[seat] || rest, { name, ...special } = typeof who === 'string' ? { name: who } : who, bot = name.endsWith('*');
    return { seat, kind: bot ? 'computer' : 'human', name: name.replace('*', ''), level: bot ? 'easy' : null, connected: true, away: false, host: !seat, you: seat === you, ...special };
  }) : [];
  return {
    lines: [], watchers: [], watching: false,
    role, status, code: CODE, seat: you, error: '', link: LINK, seats, canStart: role === 'host' && status === 'lobby' && seats.filter(s => s.kind !== 'open' && (s.connected || (settings && settings.fill))).length > 1,
    settings: { players: 4, fill: false, board: 'shuffled', ...settings }, ...more
  };
}
const now = (g, info) => g.page.evaluate(info => { room = info; IT.UI.update([]); }, info);
const notes = g => g.page.evaluate(() => asked.splice(0));
const show = (g, name = 'online') => g.page.evaluate(name => IT.Dialogs.open(name), name);
const focused = g => g.page.evaluate(() => { const a = document.activeElement; return a.id || a.dataset.do || a.name || a.localName; });
const said = g => g.text('#room-said');

/* ---- The way in ------------------------------------------------------------------------------------ */

test('the form keeps what is typed, whatever happens around it', {}, async g => {
  await show(g);
  assert.equal(await g.title(), 'Play online');
  assert.equal(await g.page.inputValue('#room-name'), 'Ayla', 'it remembers the name');
  await g.page.fill('#room-name', 'Ben');
  await g.page.fill('#room-code', 'k7');
  await g.page.locator('#room-code').press('Home');
  await g.page.keyboard.type('x');
  await now(g, null);                                   // somebody else did something, and everything is drawn again
  await g.page.keyboard.type('y');
  assert.equal(await g.page.inputValue('#room-code'), 'xyk7', 'neither text nor caret were lost');
  assert.equal(await g.page.inputValue('#room-name'), 'Ben');
  assert.deepEqual(await g.texts('.flag b'), ['X', 'Y', 'K', '7', ''], 'the flags spell it out');
});

test('opening a room, or joining one with a code or a whole link', {}, async g => {
  await show(g);
  await g.page.fill('#room-name', 'Ben');
  await g.key('Enter');
  assert.equal(await focused(g), 'room-open', 'Enter after the name leads to the next step');
  await g.key('Enter');
  assert.deepEqual(await notes(g), [['open', 'Ben']]);

  await g.press('room-join');
  assert.match(await g.text('#room-error'), /^Type the code first/);
  await g.page.fill('#room-code', 'K7');
  await g.key('Enter');
  assert.match(await g.text('#room-error'), /A code has 5 letters and numbers/);
  assert.equal(await focused(g), 'room-code');
  assert.deepEqual(await notes(g), [], 'nobody was bothered with it');

  await g.page.fill('#room-code', 'Come and play! ' + LINK);
  assert.equal(await g.page.inputValue('#room-code'), CODE, 'a link shrinks to its code');
  assert.equal(await g.text('#room-error'), '');
  await g.key('Enter');
  assert.deepEqual(await notes(g), [['join', CODE, 'Ben']]);

  await now(g, room('guest', 'opening'));
  assert.equal(await g.title(), `Joining room ${CODE}`);
  await now(g, room('guest', 'failed', [], { error: 'There is no open room with this code.' }));
  assert.equal(await g.title(), 'Play online');
  assert.equal(await g.text('#room-error'), 'There is no open room with this code.');
  assert.equal(await g.page.inputValue('#room-code'), CODE, 'ready to be put right');
  await g.press('close');
  assert.deepEqual(await notes(g), [['leave']], 'a failed attempt is over when it has been read');
});

test('an invitation asks for nothing but a name', {}, async g => {
  await g.page.evaluate(code => { invited = code; }, CODE);
  await show(g);
  assert.equal(await g.title(), `You are invited to room ${CODE}`);
  await g.page.fill('#room-name', 'Ben');
  await g.key('Enter');
  assert.deepEqual(await notes(g), [['join', CODE, 'Ben']]);
  await g.page.evaluate(() => { invited = 'CDFGH'; });  // another link, while the dialog is open
  await show(g);
  assert.equal(await g.title(), 'You are invited to room CDFGH');
  assert.equal(await g.page.inputValue('#room-name'), 'Ben');
  await g.press('room-other');
  assert.equal(await g.title(), 'Play online');
});

/* ---- The waiting room --------------------------------------------------------------------------------- */

test('the host sees who comes in, and decides', { permissions: ['clipboard-read', 'clipboard-write'] }, async g => {
  await show(g);
  await now(g, room('host', 'opening', ['Ayla']));
  assert.equal(await g.title(), 'Opening your room');
  await now(g, room('host', 'lobby', ['Ayla']));
  assert.equal(await g.title(), 'Waiting room');
  assert.match(await said(g), /The code is K 7 M 2 Q/);
  assert.equal(await g.why('room-start'), 'greyed out', 'nobody to play with yet');
  await g.poke('room-start');

  await now(g, room('host', 'lobby', ['Ayla', 'Ben & <i>Co</i>', { name: 'Cleo', connected: false }]));
  assert.deepEqual(await g.texts('.seats li'), ['AylaHuman You, the host', 'Ben & <i>Co</i>Human Ready', 'CleoHuman Connection lost. Seat kept for now.', 'Free seatFor a friendAdd bot']);
  assert.equal(await said(g), 'Ben & <i>Co</i> has joined the room. Cleo has joined the room.');
  assert.deepEqual(await g.page.evaluate(() => all('[name="players"]:disabled').map(i => i.value)), ['2'], 'everybody keeps a seat');
  await g.pick('players', 3);
  await g.pick('fill');
  await g.pick('map', 'large');
  await g.press('abundance:75');
  await g.pick('goal', 15);
  await g.press('shuffle');
  await g.press('unfold');
  await g.pick('timer', 60);
  await g.pick('wrecks');
  await g.pick('board', 'charted');
  await g.press('unfold');
  await g.press('room-add:3');
  await g.press('room-free:Ben & <i>Co</i>');
  await g.press('room-start');
  assert.deepEqual(await notes(g), [['set', 'players', 3], ['set', 'fill', true], ['set', 'map', 'large'], ['set', 'abundance', 75], ['set', 'goal', 15], ['reseed'],
    ['set', 'timer', 60], ['set', 'wrecks', true], ['set', 'board', 'charted'], ['addBot'], ['free', 1], ['start']]);

  for (const [what, text] of [['code', CODE], ['link', LINK]]) {
    await g.press('room-copy:' + what);
    await g.page.waitForFunction(text => navigator.clipboard.readText().then(t => t === text), text);
    assert.match(await g.text(`[data-do="room-copy:${what}"]`), /Copied/);
  }

  await g.press('room-leave');
  assert.equal(await g.text('.sure'), 'If you leave, the room closes for everybody.');
  assert.equal(await focused(g), 'room-stay');
  await g.press('room-stay');
  assert.deepEqual(await notes(g), []);
  await g.press('room-leave');
  await g.press('room-leave');
  assert.deepEqual(await notes(g), [['leave']]);
});

test('beside Start it says who will play, or what is missing', {}, async g => {
  const gone = name => ({ name, connected: false }), FILL = { settings: { fill: true } };
  const say = async (people, more) => { await now(g, room('host', 'lobby', people, more)); return [await g.text('.dialog-foot .progress'), await g.why('room-start')]; };
  await show(g);
  assert.deepEqual(await say(['Ayla', 'Mako*', 'Tansy*', 'Sable*'], FILL), ['Starts with 1 human and 3 bots.', null]);
  assert.deepEqual(await say(['Ayla', 'Mako*']), ['Starts with 1 human and 1 bot.', null]);
  assert.deepEqual(await say(['Ayla']), ['Add a bot to play alone, or share the code.', 'greyed out']);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Mako*', 'Tansy*'], FILL), ['Starts with 2 humans and 2 bots.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Mako*']), ['Starts with 2 humans and 1 bot.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben']), ['Starts with 2 humans, no bots.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Cleo', 'Dov']), ['Starts with 4 humans, no bots.', null]);
  // Somebody whose line is down does not play, and a bot has the seat if bots fill the empty ones.
  assert.deepEqual(await say(['Ayla', gone('Ben')]), ['Ben has lost the connection. Add a bot to play alone, or share the code.', 'greyed out']);
  assert.deepEqual(await say(['Ayla', gone('Ben'), 'Cleo', 'Mako*'], FILL), ['Starts with 2 humans and 2 bots. Ben has lost the connection, so a bot takes that seat.', null]);
  assert.deepEqual(await say(['Ayla', gone('Ben'), 'Cleo']), ['Starts with 2 humans, no bots. Ben has lost the connection and would be left out.', null]);
  assert.deepEqual(await say(['Ayla', gone('Ben'), 'Cleo', gone('Dov')], FILL), ['Starts with 2 humans and 2 bots. Ben and Dov have lost the connection, so bots take those seats.', null]);
});

test('a phone shares the link with its own sheet', { permissions: ['clipboard-read', 'clipboard-write'] }, async g => {
  const can = share => g.page.evaluate(share => {
    window.shared = [];
    const sheet = async what => { shared.push(what); if (share) throw new DOMException('no', share); };
    Object.defineProperty(navigator, 'share', { configurable: true, value: share === null ? undefined : sheet });
    IT.UI.update([]);
  }, share);
  const look = async () => [await g.page.evaluate(() => shared), (await g.texts('[data-do^="room-copy"]')).join(), (await g.texts('.toast, .by-hand')).length];
  const sent = [{ title: 'Khantan', text: `Join my room ${CODE} in Khantan.`, url: LINK }];
  await now(g, room('host', 'lobby', ['Ayla']));
  await show(g);
  await can(null);
  assert.equal((await g.texts('[data-do="room-share"]')).length, 0, 'no button where it could do nothing');
  for (const answer of ['', 'AbortError']) {             // sent, or closed again
    await can(answer);
    await g.press('room-share');
    assert.deepEqual(await look(), [sent, 'Copy Code,Copy Link', 0]);
  }
  await can('NotAllowedError');
  await g.press('room-share');
  await g.page.waitForFunction(link => navigator.clipboard.readText().then(t => t === link), LINK);      // then at least it is copied
});

test('the waiting room fits every window, and a finger can press everything in it', {}, async g => {
  const long = ['W'.repeat(14), 'Maximiliane-Jo'];
  const rooms = { full: [...long, 'Mako*', 'Tansy*'], mixed: [long[0], { name: long[1], connected: false }, 'Mako*'], free: [long[0]] };
  await g.page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: async () => {} }); });
  for (const role of ['host', 'guest']) for (const [what, people] of Object.entries(rooms)) {
    await now(g, room(role, 'lobby', role === 'guest' && people.length < 2 ? long : people));
    await show(g);
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 720]]) {
      await g.page.setViewportSize({ width, height });
      const label = `${role}, ${what} at ${width}px`;
      assert.deepEqual(await g.page.evaluate(() => {
        const dialog = document.querySelector('dialog'), body = dialog.querySelector('.dialog-body'), { left, right } = dialog.getBoundingClientRect();
        const boxes = [...dialog.querySelectorAll('button, .seg span, .switch input, b, small, p, dd')].filter(n => n.checkVisibility() && !n.closest('.sr-only, .harbor')).map(n => [n, n.getBoundingClientRect()]);
        return [
          body.scrollWidth <= body.clientWidth,
          boxes.filter(([, box]) => box.left < left || box.right > right).map(([n]) => n.textContent),
          boxes.filter(([n, box]) => n.matches('button, .seg span, input') && (box.height < 43.5 || box.width < 43.5)).map(([n, box]) => [n.dataset.do || n.textContent || n.name, box.width, box.height])
        ];
      }), [true, [], []], label);
      assert.deepEqual(await g.clashes(), [], label);
    }
    await g.press('close');
  }
});

test('without a clipboard, the code can be taken by hand', {}, async g => {
  await g.page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } });
    document.execCommand = () => false;
  });
  await now(g, room('host', 'lobby', ['Ayla']));
  await show(g);
  await g.press('room-copy:link');
  await g.page.waitForSelector('#room-by-hand');
  assert.equal(await g.page.inputValue('#room-by-hand'), LINK);
  assert.equal(await focused(g), 'room-by-hand');
});

test('a guest waits for the host, and may play alone meanwhile', {}, async g => {
  await now(g, room('guest', 'lobby', ['Ayla', 'Ben', { name: 'Mako*', level: 'hard' }]));
  await show(g);
  assert.equal(await g.text('.dialog-foot .progress'), 'Waiting for Ayla to start with 2 humans and 1 bot.');
  assert.deepEqual(await g.texts('.seats li'), ['AylaHuman Host', 'BenHuman You', 'MakoBot Level: Hard', 'Free seatFor a friend']);
  assert.deepEqual((await g.texts('.room-facts div')).filter(text => !text.startsWith('Cards')), ['Players4', 'Fill empty seats with AIOff', 'Map sizeStandard', 'Resource Abundance25, Classic',
    'Points to win10', 'Turn timerOff', 'Shipwreck TradersOff', '6 and 8 kept apartOn', 'Balanced resourcesOn']);
  assert.equal((await g.texts('.room-cols :is(input, button):not(.chat *), [data-do="room-start"]')).length, 0, 'nothing here can be changed');
  const island = () => g.page.evaluate(() => document.querySelector('.house-map').dataset.still), before = await island();
  await now(g, room('guest', 'lobby', ['Ayla', 'Ben', { name: 'Mako*', level: 'hard' }], { seed: 9, settings: { map: 'huge', abundance: 60, goal: 20, timer: 90, wrecks: true, apart: false } }));
  assert.deepEqual((await g.texts('.room-facts div')).filter(text => !text.startsWith('Cards')).slice(2), ['Map sizeHuge', 'Resource Abundance60, between Abundant and Frenzy',
    'Points to win20', 'Turn timer1:30 min', 'Shipwreck TradersOn', '6 and 8 kept apartOff', 'Balanced resourcesOn'], 'what the host changes is there at once');
  assert.notEqual(await island(), before, 'and the picture as well');
  await g.press('close');
  await now(g, room('guest', 'lobby', ['Ayla', 'Ben', 'Cleo']));
  assert.ok((await g.texts('.toast')).some(t => t.startsWith('Cleo has joined the room')), 'the news comes to the board');
  await show(g);
  await g.press('room-leave');
  assert.deepEqual(await notes(g), [['leave']], 'no questions asked');
});

test('when the line is down, it says so and offers a way', {}, async g => {
  await now(g, room('guest', 'lobby', ['Ayla', 'Ben']));
  await now(g, room('guest', 'reconnecting', ['Ayla', 'Ben'], { error: 'The connection is gone.' }));
  await show(g);
  assert.equal(await g.title(), 'Connection lost');
  assert.deepEqual(await g.texts('.room-wait p'), ['Trying to get back into the room. Your seat is kept for a moment.', 'The connection is gone.']);
  await g.press('close');
  await now(g, room('guest', 'failed', ['Ayla', 'Ben'], { error: 'The host cannot be reached.' }));
  assert.equal(await g.title(), 'Connection lost', 'this cannot wait, so it opens by itself');
  await g.press('room-retry');
  await g.press('room-leave');
  await now(g, room('host', 'failed', ['Ayla'], { error: 'The meeting point does not answer.' }));
  assert.equal(await g.title(), 'The room is not open');
  await g.press('room-retry');
  await g.press('room-leave');
  await g.press('close');
  assert.deepEqual(await notes(g), [['retry'], ['leave'], ['retry'], ['leave'], ['leave']], 'a room that never was does not stay behind');
  // Here the game may still be there, and somebody is in it.
  await now(g, room('guest', 'lobby', ['Ayla', 'Ben']));
  await now(g, room('guest', 'failed', ['Ayla', 'Ben'], { error: 'The host cannot be reached.' }));
  await g.press('close');
  assert.deepEqual(await notes(g), [], 'closing the window is not leaving');
  await show(g);
  // The host is cut off while the others wait.
  await now(g, room('host', 'opening', ['Ayla', 'Ben'], { error: 'You seem to be offline.' }));
  assert.equal(await g.title(), 'Connection lost');
  assert.match((await g.texts('.room-wait p')).join(' '), /^You seem to be offline\. .* opens again by itself/);
  await g.press('room-leave');
  assert.equal(await g.text('.sure'), 'If you leave, the room closes for everybody.');
  assert.equal(await focused(g), 'room-stay');
  await g.press('room-leave');
  assert.deepEqual(await notes(g), [['leave']]);
});

/* ---- In the game ------------------------------------------------------------------------------------------ */

/* The middle of an online game between three people and a computer. Ayla is the host, and it is her turn. */
const PEOPLE = ['Ayla', 'Ben', 'Cleo'];
function table(hands, more) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, board: 'charted', players: 4 }, 1, 1, [...PEOPLE.map(name => ({ name, human: true })), { name: 'Mako', human: false, level: 'hard' }]);
  while (s.phase === 'setup') R.perform(s, IT.AI.next(s, s.current));
  s.players.forEach((p, id) => { p.hand = { ...S.emptyHand(), ...hands[id] }; });
  return Object.assign(s, { phase: 'main', turn: 9, dice: [3, 5] }, more);
}
/* The page sits down in this seat. */
async function sit(g, s, seat) {
  const seats = s.players.map((p, i) => ({ seat: i, kind: i < 3 ? 'human' : 'computer', name: p.name, level: i < 3 ? null : p.level, connected: true, away: false, host: !i, you: i === seat }));
  await g.page.evaluate(([info, state]) => { room = info; IT.game.enter(state, info.seat); },
    [{ ...room(seat ? 'guest' : 'host', 'playing'), seat, seats }, seat ? S.viewFor(s, seat) : s]);
}
/* Somebody makes a move, and the page in this seat hears about it. */
async function move(g, s, seat, action) {
  const { ok, error, events } = R.perform(s, action);
  assert.ok(ok, error);
  await g.page.evaluate(args => IT.game.receive(...args), [S.viewFor(s, seat), S.eventsFor(events, seat), { type: action.type, player: action.player }, false]);
}
const offer = (player, to) => ({ type: 'proposeTrade', player, give: { sheep: 1 }, get: { ore: 1 }, to });
const HANDS = [{ sheep: 2, ore: 1 }, { ore: 2, sheep: 1 }, { ore: 1, grain: 1 }, {}];
const busy = g => g.page.evaluate(() => document.querySelector('dialog').getAttribute('aria-busy'));

test('an offer from somebody else: one answer, and the host has to confirm it', {}, async g => {
  const s = table(HANDS);
  await sit(g, s, 1);
  await move(g, s, 1, offer(0, [1, 2]));
  assert.equal(await g.title(), 'Ayla offers you a trade');
  assert.equal(await g.text('.company'), 'Everyone is waiting for you and Cleo.');
  assert.match(await g.text('.clock'), /^(30|29) ?seconds left to answer/);
  await g.press('accept');
  assert.equal(await busy(g), 'true');
  await g.press('accept');
  await g.press('decline');
  const yes = { type: 'replyTrade', player: 1, accept: true };
  assert.deepEqual(await notes(g), [['request', yes]], 'asked once');
  await move(g, s, 1, { type: 'replyTrade', player: 2, accept: false });
  assert.equal(await busy(g), 'true', 'somebody else was quicker');
  await move(g, s, 1, yes);
  assert.equal(await g.title(), null);
  await move(g, s, 1, { type: 'closeTrade', player: 0, with: 1 });
  assert.ok((await g.texts('.toast')).some(t => t.startsWith('You traded with Ayla')));
});

test('the host can say no, and time can run out', {}, async g => {
  const s = table(HANDS);
  await sit(g, s, 2);
  await move(g, s, 2, offer(0, [1, 2]));
  await g.press('accept');
  assert.equal(await g.page.evaluate(() => IT.Dialogs.refused('That offer is gone.')), true);
  assert.equal(await busy(g), 'false');
  assert.equal(await g.text('.news'), 'That offer is gone.');
  await move(g, s, 2, { type: 'replyTrade', player: 2, accept: false });
  assert.equal(await g.title(), null);
  assert.ok((await g.texts('.toast')).some(t => t.startsWith('Time is up')), 'an answer that was not mine');
  assert.equal(await g.page.evaluate(() => IT.Dialogs.refused('Anything else')), false, 'nobody is waiting for that');
});

test('my own offer, as a guest', {}, async g => {
  const s = table(HANDS, { current: 1 });
  await sit(g, s, 1);
  await show(g, 'trade');
  assert.match(await g.text('#rivals-title + p'), /^Ayla 3 cards, Cleo 2 cards, Mako 0 cards$/);
  await g.count('give', { sheep: 1 });
  await g.count('get', { ore: 1 });
  await g.press('ask');
  assert.deepEqual(await notes(g), [['request', { ...offer(1, [0, 2, 3]), give: { ...S.emptyHand(), sheep: 1 }, get: { ...S.emptyHand(), ore: 1 } }]]);
  await move(g, s, 1, offer(1, [0, 2, 3]));
  assert.equal(await g.text('.deal:last-child .deal-note'), 'Waiting for Ayla, Cleo and Mako.');
  assert.equal(await g.page.getAttribute('dialog', 'aria-busy'), 'false', 'the host has answered');
  for (const [player, accept] of [[3, false], [0, true]]) await move(g, s, 1, { type: 'replyTrade', player, accept });
  assert.deepEqual(await g.texts('.answers li'), ['AylaTrade with Ayla', 'CleoThinking it over', 'MakoNo, thanks']);
  assert.equal(await g.text('.deal:last-child .deal-note'), 'Ayla agreed. Trade now, or wait for Cleo.');
  await g.press('with:0');
  const close = { type: 'closeTrade', player: 1, with: 0 };
  assert.deepEqual(await notes(g), [['request', close]]);
  await move(g, s, 1, close);
  assert.equal(await g.text('.deal:last-child .deal-note'), 'Ayla gave you 1 ore for 1 sheep. You both earned a link.');
});

test('a question does not wait until the rules are closed, unless you play alone', {}, async g => {
  const s = table(HANDS);
  await sit(g, s, 1);
  await show(g, 'rules');
  await move(g, s, 1, offer(0, [1]));
  assert.equal(await g.title(), 'Ayla offers you a trade');
  assert.equal(await g.text('.company'), 'Everyone is waiting for you.');
  await g.key('Escape');
  assert.deepEqual(await notes(g), [['request', { type: 'replyTrade', player: 1, accept: false }]]);
  await move(g, s, 1, { type: 'replyTrade', player: 1, accept: false });
  assert.equal(await g.title(), 'Rules');
  await g.press('close');

  const alone = S.create({ ...IT.DEFAULT_SETTINGS, players: 2 }, 1, 1);
  while (alone.phase === 'setup') R.perform(alone, IT.AI.next(alone, alone.current));
  alone.players[0].hand.ore = alone.players[1].hand.sheep = 1;
  await g.page.evaluate(() => { room = null; IT.game.goSolo(); });
  await g.stage(Object.assign(alone, { phase: 'main', current: 1, turn: 8 }));
  await show(g, 'rules');
  await g.rival(offer(1, [0]));
  assert.equal(await g.title(), 'Rules');
  await g.press('close');
  assert.equal(await g.title(), 'Mako offers you a trade');
  assert.equal((await g.texts('.company, .clock')).length, 0, 'no hurry');
});

/* Dialogs that open without a click in between are a bundle for the browser, and one Escape closes all of them. */
test('Escape may close more than one dialog, but it answers only once', {}, async g => {
  const s = table(HANDS), action = offer(0, [1]);
  await sit(g, s, 1);
  const { events } = R.perform(s, action);
  await g.page.evaluate(args => {
    for (const name of ['settings', 'rules']) IT.Dialogs.open(name);
    IT.game.receive(...args);
  }, [S.viewFor(s, 1), S.eventsFor(events, 1), { type: action.type, player: 0 }, false]);
  await g.key('Escape');                                // at once: a look at the page would count as a click
  assert.deepEqual(await notes(g), [['request', { type: 'replyTrade', player: 1, accept: false }]]);
  await move(g, s, 1, { type: 'replyTrade', player: 1, accept: false });
  assert.equal(await g.title(), 'Settings');
});

test('several people hand in cards at once, and a computer can take the seat of one', {}, async g => {
  const s = table([{ ore: 8 }, { clay: 9 }, { grain: 10 }, {}], { phase: 'discard', discards: { 0: 4, 1: 4, 2: 5 }, resumePhase: 'main' });
  await sit(g, s, 1);
  assert.equal(await g.title(), 'Hand in 4 cards');
  assert.match(await g.text('#discard-text'), /^Ayla rolled a 7\. You hold 9 cards/);
  assert.equal(await g.text('.company'), 'Everyone is waiting for you, Ayla and Cleo.');
  await g.count('cards', { clay: 4 });
  await move(g, s, 1, { type: 'discard', player: 0, cards: { ore: 4 } });
  assert.equal(await g.text('.company'), 'Everyone is waiting for you and Cleo.');
  assert.equal(await g.text('.dialog-foot .progress'), '4 of 4 chosen', 'the choice is still there');
  s.players[1].human = false;
  await move(g, s, 1, { type: 'discard', player: 2, cards: { grain: 5 } });
  assert.equal(await g.title(), null, 'the computer does it for me');
});

test('in the room while the game goes on', {}, async g => {
  const s = table(HANDS), change = (who, more) => g.page.evaluate(([who, more]) => { Object.assign(room.seats[who], more); IT.UI.update([]); }, [who, more]);
  await sit(g, s, 0);
  await show(g);
  assert.equal(await g.title(), `Room ${CODE}`);
  assert.deepEqual(await g.texts('.seat-who'), ['AylaHuman You, the host', 'BenHuman Playing', 'CleoHuman Playing', 'MakoBot Level: Hard']);
  await g.press('room-standin:1');
  assert.deepEqual(await notes(g), [['standIn', 1]]);
  await change(1, { away: true });
  await change(2, { connected: false });
  assert.deepEqual((await g.texts('.seat-who')).slice(1, 3), ['BenHuman Idle. The computer plays for them.', 'CleoHuman Connection lost. The computer takes over soon.']);
  assert.equal(await said(g), 'Cleo has lost the connection.');
  assert.equal((await g.texts('[data-do^="room-standin"]')).length, 0);
  await g.press('room-leave');
  assert.equal(await g.text('.sure'), 'If you leave, the game ends for everybody.');
  await g.press('room-stay');
  await g.press('close');

  await sit(g, s, 1);
  await change(1, { away: true });
  await show(g);
  assert.match(await g.text('.room-notice'), /^The computer is playing for you/);
  await g.press('room-back');
  assert.deepEqual(await notes(g), [['back']]);
  assert.equal(await g.title(), null);
});

test('the longest names fit, on a phone and on the smallest window', {}, async g => {
  const s = table(HANDS, { current: 1 });
  ['W'.repeat(14), 'Maximiliane-Jo', 'Wilhelmina Mae'].forEach((name, id) => { s.players[id].name = name; });
  const over = { ...structuredClone(s), phase: 'over', winner: 0 }, asked = structuredClone(s), asking = { ...structuredClone(s), current: 0 };
  R.perform(asked, offer(1, [0, 2, 3]));
  R.perform(asked, { type: 'replyTrade', player: 0, accept: true });
  R.perform(asking, offer(0, [1, 2]));
  const faces = { compose: [s, 'trade'], answers: [asked, 'trade'], offer: [asking, 'offer'], room: [s, 'online'], result: [over, 'result'] };
  for (const [what, [state, name]] of Object.entries(faces)) {
    await sit(g, state, 1);
    await g.page.evaluate(name => IT.Dialogs.isOpen(name) || IT.Dialogs.open(name), name);
    for (const width of [390, 320]) {
      await g.page.setViewportSize({ width, height: 800 });
      assert.deepEqual(await g.page.evaluate(() => {
        const dialog = document.querySelector('dialog'), body = dialog.querySelector('.dialog-body'), { left, right } = dialog.getBoundingClientRect();
        const out = [...dialog.querySelectorAll('h2, h3, h4, p, b, button, li, table')].filter(node => {
          const box = node.getBoundingClientRect();
          return node.checkVisibility() && !node.closest('.sr-only, .harbor') && (box.left < left || box.right > right);
        });
        return [body.scrollWidth <= body.clientWidth, out.map(node => node.textContent)];
      }), [true, []], `${what} at ${width}px`);
      assert.deepEqual(await g.clashes(), [], `${what} at ${width}px`);
    }
  }
});

/* ---- Before and after ----------------------------------------------------------------------------------------- */

test('the result: the host decides what comes next', { speed: 0.01 }, async g => {
  const s = table(HANDS, { current: 2, turn: 30 });
  s.players[2].cards = Array.from({ length: 8 }, () => ({ type: 'cache', turn: 1 }));
  R.perform(s, { type: 'endTurn', player: 2 });
  assert.equal(s.winner, null, 'not on the turn of somebody else');
  Object.assign(s, { current: 2, winner: 2, phase: 'over' });
  await sit(g, s, 1);
  await g.page.waitForSelector('#result-title');
  assert.equal(await g.title(), 'Cleo wins the island!');
  assert.match(await g.text('#result-text'), /8 hidden caches/, 'no longer a secret');
  assert.deepEqual(await g.texts('.score-table tbody th'), ['Cleo', 'Ayla', 'You', 'Mako']);
  assert.deepEqual(await g.texts('.dialog-foot > *'), ['Waiting for Ayla to start another game', 'Leave the Room', 'Play Again', 'View Board']);
  await g.press('room-leave');
  assert.deepEqual(await notes(g), [['leave']]);

  await sit(g, s, 0);
  await g.page.waitForSelector('#result-title');
  assert.deepEqual(await g.texts('.dialog-foot > *'), ['New Game', 'Play Again Here', 'Room', 'View Board']);
  await g.press('restart');
  await g.press('new');
  assert.deepEqual((await notes(g)).map(([name]) => name), ['again', 'regroup']);
});

test('the menu, and a new game that costs nothing', {}, async g => {
  await show(g, 'menu');
  assert.equal(await g.title(), 'Khantan');
  assert.deepEqual(await g.texts('button'), ['Play SoloAgainst 3 computer rivals', 'New GameChoose players, island and rules', 'Play OnlineWith friends, with or without bots', 'Settings', 'Rules', 'History', 'Tutorial']);
  await g.press('online');
  assert.equal(await g.title(), 'Play online');
  await g.press('close');
  const seed = () => g.page.evaluate(() => IT.game.state.rng.seed), first = await seed();
  await show(g, 'menu');
  await g.press('quick');
  assert.equal(await g.title(), null, 'the quick way: one press, and the game is there');
  assert.notEqual(await seed(), first);
  await g.press('new');
  assert.equal(await g.title(), 'New game');
  assert.equal(await focused(g), 'begin', 'Enter is enough for the same game as last time');
  await g.press('begin');
  assert.equal(await g.title(), null);
  await g.place('vertex', (await g.offered())[0]);
  await g.press('new');
  assert.match(await g.text('.dialog-foot .progress'), /ends the game on the table/);
  assert.notEqual(await focused(g), 'begin', 'now Enter must not end a game');
  await g.press('close');
  await show(g, 'menu');
  assert.match((await g.texts('button'))[0], /^Continue/);
});

test('settings that belong to the host', {}, async g => {
  const open = () => g.page.evaluate(() => [...new Set(all('input:not(:disabled)').map(i => i.name))]);
  await sit(g, table(HANDS), 1);
  await show(g, 'settings');
  assert.match(await g.text('.field-hint'), /Ayla chooses them in the waiting room/);
  assert.ok((await open()).every(name => ['confirm', 'minimap', 'theme', 'contrast', 'bigLabels', 'sound', 'cues', 'keys'].includes(name)), 'a guest has only these');
  await g.press('close');
  await sit(g, table(HANDS), 0);
  await show(g, 'settings');
  assert.deepEqual(await open(), ['level-3', 'pace', 'offers', 'confirm', 'minimap', 'theme', 'contrast', 'bigLabels', 'sound', 'cues', 'keys']);
  await g.pick('level-3', 'easy');
  assert.deepEqual(await notes(g), [['setLevel', 3, 'easy']], 'the only bot in this room');
});

/* ---- A new game against the computer ------------------------------------------------------------------------------ */

const PLAIN = { island: () => document.querySelector('.house-map').dataset.still, range: name => { const { value, ariaValueText } = document.querySelector(`input[name="${name}"]`); return [value, ariaValueText]; } };
const island = g => g.page.evaluate(PLAIN.island), range = (g, name) => g.page.evaluate(PLAIN.range, name);
const wishes = (g, ...names) => g.page.evaluate(names => names.map(name => IT.game.settings[name]), names);

test('a new game: players, their levels, the island and the rules', {}, async g => {
  await g.page.evaluate(() => { IT.game.reseed = () => asked.push(['reseed']); });
  await show(g, 'setup');
  const chosen = () => g.page.evaluate(() => all('input:checked').filter(i => i.name === 'map')[0].value);
  assert.equal(await chosen(), 'standard');
  const maps = [];
  for (const players of [2, 3, 4, 5, 6, 7]) {
    await g.pick('players', players);
    maps.push(await chosen());
    assert.deepEqual(await g.texts('.size i'), ['Suits ' + players], 'one size is marked');
  }
  assert.deepEqual(maps, ['small', 'standard', 'standard', 'large', 'huge', 'massive'], 'the island grows with the players');
  await g.pick('map', 'large');
  assert.match(await g.text('.house-note'), /Tight for 7 players/);
  await g.pick('players', 6);
  assert.deepEqual([await chosen(), ...await wishes(g, 'map', 'players')], ['large', 'large', 6], 'a choice stays');

  // Six numbers and a slider for it. Each is another island.
  const seen = [await island(g)];
  for (const [n, name] of IT.ABUNDANCE) {
    await g.press('abundance:' + n);
    assert.deepEqual(await g.texts('.stops [aria-pressed="true"]'), [name]);
    const [value, text] = await range(g, 'abundance');
    assert.equal(value, String(n));
    assert.ok(text.startsWith(`${n}, ${name}`), text);
    seen.push(await island(g));
  }
  assert.equal(new Set(seen).size, 5, 'Classic was there before');
  await g.pick('map', 'custom');
  await g.page.focus('input[name="tiles"]');
  await g.key('End');
  assert.deepEqual([(await range(g, 'tiles'))[1], ...await wishes(g, 'map', 'tiles')], ['91 tiles', 'custom', 91]);
  await g.key('ArrowLeft');
  assert.deepEqual([...await wishes(g, 'tiles'), await focused(g)], [90, 'house-tiles'], 'the keyboard stays on the slider');
  await g.press('shuffle');
  assert.deepEqual(await notes(g), [['reseed']]);

  // The levels of the rivals, all together and one by one. The game on the table goes on as it was until there is a new one.
  await g.pick('rivals', 'hard');
  await g.press('each');
  await g.pick('level-2', 'easy');
  assert.equal(await g.text('#h-rivals'), 'Mixed');
  await g.pick('goal', 15);
  await g.press('unfold');
  for (const [name, value] of [['timer', 90], ['wrecks'], ['apart'], ['fair'], ['opening', 'quick']]) await g.pick(name, value);
  assert.ok((await g.page.evaluate(() => IT.game.state.players.slice(1).map(p => p.level))).every(level => level === 'easy'));
  await g.press('begin');
  const s = await g.page.evaluate(() => IT.game.state);
  assert.deepEqual([s.players.length, s.tiles.length, s.limits.goal, s.phase], [6, 90, 15, 'roll']);
  assert.deepEqual(s.players.slice(1).map(p => p.level), ['hard', 'easy', 'hard', 'hard', 'hard']);
  const { abundance, timer, wrecks, apart, fair } = s.settings;
  assert.deepEqual([abundance, timer, wrecks, apart, fair], [100, 90, true, false, false]);
  assert.deepEqual([await g.text('#goal'), (await g.text('.vp')).replace(/\s/g, '')], ['First to 15 points wins the island', '2/15points']);

  // All of it is there again next time, and the charted island needs none of it.
  await g.page.reload();
  await show(g, 'setup');
  assert.deepEqual(await wishes(g, 'players', 'map', 'tiles', 'abundance', 'goal', 'timer', 'wrecks', 'apart', 'fair'), [6, 'custom', 90, 100, 15, 90, true, false, false]);
  await g.press('unfold');
  await g.pick('board', 'charted');
  assert.deepEqual(await g.texts('.size, .plenty, [data-do="shuffle"]'), []);
});

test('the market takes less where a port is open', {}, async g => {
  const s = table([{}, { ore: 2, timber: 3, grain: 1 }, {}, {}], { current: 1 });
  const edge = s.tiles.length && IT.Board.topo.coast.find(e => { const { a, b } = IT.Board.topo.edges[e]; return [a, b].every(v => !s.buildings[v]); });
  s.ports = [{ edge, kind: 'ore' }];
  s.buildings[IT.Board.topo.edges[edge].a] = { player: 1, type: 'outpost' };
  await sit(g, s, 1);
  await show(g, 'trade');
  assert.deepEqual(await g.texts('.choices.give .choice small'), ['Needs 4', 'Needs 4', 'Needs 4', '2 for 1', 'Needs 4']);
  await g.pick('take', 'clay');
  assert.equal(await g.text('[data-do="market"]'), 'Trade 2 ore for 1 clay');
});

/* ---- Sheets on small screens ------------------------------------------------------------------------------------ */

const UPRIGHT = [[320, 568], [375, 553], [375, 667], [390, 664], [390, 844], [430, 932], [768, 1024]];
const ASIDE = [[568, 320], [667, 331], [667, 375], [844, 390], [932, 430]];
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const SAFE = { upright: { top: 59, right: 0, bottom: 34, left: 0 }, aside: { top: 0, right: 59, bottom: 21, left: 59 } };

/* Turn or change the phone. It keeps some of its edges for itself, as an iPhone does, but not one this small. */
async function turn(g, [width, height]) {
  const insets = Math.min(width, height) < 390 || width === 768 ? { top: 0, right: 0, bottom: 0, left: 0 } : SAFE[width < height ? 'upright' : 'aside'];
  g.wire = g.wire || await g.page.context().newCDPSession(g.page);
  await g.page.setViewportSize({ width, height });
  await g.page.waitForFunction(h => innerHeight === h, height);         // Firefox tells the page a little later
  await g.wire.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await g.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  return insets;
}

/* Runs in the page. What is wrong with the dialog on top, for an eye and for a thumb? */
function inspect(safe) {
  const box = all('dialog', document).pop(), body = box.querySelector('.dialog-body') || box, wrong = [];
  // Firefox adds up positions in steps of a sixtieth of a pixel, and ends at 568.00003.
  const at = node => { const { left, right, top, bottom, width, height } = node.getBoundingClientRect(), round = n => Math.round(n * 100) / 100; return { left: round(left), right: round(right), top: round(top), bottom: round(bottom), width: round(width), height: round(height) }; };
  const say = (what, node) => wrong.push(`${what}: ${node.className || node.localName} "${words(node).slice(0, 24)}"`);
  const upright = innerWidth < innerHeight, sheet = at(box), full = box.matches('.full, .result');
  if (sheet.left < 0 || sheet.right > innerWidth || sheet.top < safe.top && !full && upright || sheet.bottom > innerHeight) say('leaves the window', box);
  if (Math.abs(sheet.bottom - innerHeight) > 1 || (!upright && Math.abs(sheet.right - innerWidth) > 1)) say('floats', box);
  if (body.scrollWidth > body.clientWidth) say('scrolls sideways', body);
  const shows = node => node.checkVisibility() && !node.closest('.sr-only, .harbor, svg, .leaving, [role="alert"]:empty') && getComputedStyle(node).clipPath !== 'inset(50%)';
  for (const node of all('h1, h2, h3, h4, p, b, small, button, li, th, td, label, legend, input, dd, dt', box).filter(shows)) {
    if (node.closest('.jump') && !node.matches('.jump')) continue;      // these are there to be pushed sideways
    const { left, right, top, bottom } = at(node);
    if (right > innerWidth - safe.right + 1 || left < safe.left * full - 1 || left < sheet.left || right > sheet.right) say('is cut off', node);
    if (node.closest('.dialog-head, .dialog-foot') && (top < safe.top * (full || !upright) || bottom > innerHeight - safe.bottom)) say('is under an edge', node);
  }
  for (const node of all('button, input', box).filter(shows)) {
    const { width, height } = at(node), least = innerHeight <= 360 ? 40 : 44;
    if (width < least - .5 || height < least - .5) say(`is only ${Math.round(width)} x ${Math.round(height)}`, node);
  }
  for (const node of all('.res-num', box).filter(shows)) if (at(node).height > 40 || at(node).right > at(node.parentNode).right) say('does not fit its card', node);
  const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let node; (node = text.nextNode());) {
    if (node.data.trim() && shows(node.parentElement) && parseFloat(getComputedStyle(node.parentElement).fontSize) < 13) say('is small', node.parentElement);
  }
  const foot = box.querySelector('.dialog-foot');
  if (foot && foot.checkVisibility() && at(foot).bottom > innerHeight) say('has lost its foot', foot);
  if (body.clientHeight < 90 && body.scrollHeight > body.clientHeight) say('leaves no room', body);
  return [...new Set(wrong)];
}

const LONG = ['W'.repeat(14), 'Maximiliane-Jo', 'Wilhelmina Mae'];
const RICH = [{ timber: 12, grain: 4, clay: 3, ore: 11, sheep: 2 }, { ore: 12, sheep: 3, grain: 2, clay: 10 }, { ore: 1, grain: 1, timber: 13 }, { clay: 11, sheep: 12 }];
const MUCH = { give: { timber: 12, grain: 4, clay: 3 }, get: { ore: 10, sheep: 2 } };
const long = more => { const s = table(RICH, more); LONG.forEach((name, id) => { s.players[id].name = name; }); return s; };
const CROWD = [...LONG, 'Briar*', 'Finch*', 'Lark*'];
/* Seven at the table. Three of them have a little. */
function crowd(more) {
  const seats = [...LONG, 'Mako', 'Tansy', 'Briar', 'Finch'].map((name, i) => ({ name, human: i < 3 }));
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players: 7 }, 1, 1, seats);
  s.players.forEach((p, i) => { p.hand = { ...S.emptyHand(), ...(RICH[i] || { timber: 13 }) }; });
  return Object.assign(s, { phase: 'main', turn: 9, dice: [3, 5] }, more);
}
const isOpen = (g, name) => g.page.evaluate(name => IT.Dialogs.isOpen() || IT.Dialogs.open(name), name);

/* Every dialog there is, with the longest names and with numbers above nine. */
const FULL_TABLE = {
  async market(g) { await sit(g, long({ current: 1 }), 1); await show(g, 'trade'); await g.pick('give', 'ore'); await g.pick('take', 'timber'); },
  async compose(g) { await sit(g, long({ current: 1 }), 1); await show(g, 'trade'); await g.count('give', { ore: 11 }); await g.count('get', { sheep: 10 }); },
  async answers(g) {
    const s = long({ current: 1 });
    R.perform(s, { type: 'proposeTrade', player: 1, give: { ore: 12, sheep: 1, grain: 2 }, get: { timber: 10 }, to: [0, 2, 3] });
    for (const [player, accept] of [[0, true], [3, false]]) R.perform(s, { type: 'replyTrade', player, accept });
    await sit(g, s, 1);
    await isOpen(g, 'trade');
  },
  discard: g => sit(g, long({ phase: 'discard', discards: { 0: 16, 1: 13, 2: 7 }, resumePhase: 'main' }), 1),
  steal: g => sit(g, long({ phase: 'steal', current: 1, stealFrom: [0, 2, 3], resumePhase: 'main' }), 1),
  async offer(g) { const s = long(); R.perform(s, { type: 'proposeTrade', player: 0, ...MUCH, to: [1, 2] }); await sit(g, s, 1); await isOpen(g, 'offer'); },
  async surge(g) { const s = long({ current: 1 }); s.players[1].cards = [{ type: 'surge', turn: 1 }]; await sit(g, s, 1); await show(g, 'surge'); },
  async settings(g) { await sit(g, long(), 1); await show(g, 'settings'); },
  async hosting(g) { await sit(g, long(), 0); await show(g, 'settings'); },
  async rules(g) { await sit(g, long(), 1); await show(g, 'rules'); },
  async menu(g) { await sit(g, long(), 1); await show(g, 'menu'); },
  async confirmNew(g) { await sit(g, long(), 0); await show(g, 'confirmNew'); },
  async confirmRestart(g) { await sit(g, long(), 0); await show(g, 'confirmRestart'); },
  async result(g) {
    const s = long({ phase: 'over', winner: 0, turn: 76 });
    s.players.forEach(p => Object.assign(p.stats, { collected: 188, trades: 17, robbed: 12 }));
    await sit(g, s, 0);
    await isOpen(g, 'result');
  },
  async setup(g) {
    await clear(g);
    await g.page.evaluate(() => { IT.game.setSetting('players', 7); IT.game.setSetting('map', 'custom'); });
    await show(g, 'setup');
    for (const command of ['each', 'unfold']) await g.press(command);
    await g.page.evaluate(() => { document.querySelector('.dialog-body').scrollTop = 0; });      // further down the picture covers what passes below it
  },
  async seven(g) { await now(g, room('host', 'lobby', CROWD, { settings: { players: 7, map: 'custom', tiles: 50, abundance: 60, wrecks: true } })); await show(g); },
  async sevenGuest(g) { await now(g, room('guest', 'lobby', CROWD, { settings: { players: 7, abundance: 60 } })); await show(g); },
  async sevenAnswers(g) {
    const s = crowd({ current: 1 });
    R.perform(s, { type: 'proposeTrade', player: 1, give: { ore: 12 }, get: { timber: 10 }, to: [0, 2, 3, 4, 5, 6] });
    for (const [player, accept] of [[0, true], [3, false], [6, true]]) R.perform(s, { type: 'replyTrade', player, accept });
    await sit(g, s, 1);
    await isOpen(g, 'trade');
  },
  async sevenResult(g) {
    const s = crowd({ phase: 'over', winner: 0, turn: 133 });
    s.players.forEach(p => Object.assign(p.stats, { collected: 188, trades: 17, robbed: 12 }));
    await sit(g, s, 0);
    await isOpen(g, 'result');
  },
  async door(g) { await now(g, null); await show(g); },
  async lobby(g) { await now(g, room('host', 'lobby', LONG)); await show(g); },
  async playing(g) { await sit(g, long(), 0); await show(g); }
};
/* On the way to the next one. */
const clear = g => g.page.evaluate(() => { room = null; IT.game.goSolo(); });

for (const name of Object.keys(FULL_TABLE)) {
  test(`on every small screen, upright and on its side: ${name}`, PHONE, async g => {
    await FULL_TABLE[name](g);
    const before = await g.title();
    for (const size of [...UPRIGHT, ...ASIDE]) {                        // one and the same dialog, while the phone changes
      const insets = await turn(g, size);
      assert.deepEqual(await g.page.evaluate(inspect, insets), [], size.join(' x '));
      assert.deepEqual(await g.clashes(), [], size.join(' x '));
    }
    assert.equal(await g.title(), before);
  });
}

test('what is used most needs no scrolling on a small iPhone', PHONE, async g => {
  const fits = () => g.page.evaluate(() => { const box = all('dialog', document).pop(); return !box.hasAttribute('data-below'); });
  for (const [width, height] of [[375, 553], [667, 331]]) {
    await turn(g, [width, height]);
    const s = table([{ timber: 12, ore: 4 }, { sheep: 3 }, {}, {}]);
    await clear(g);
    await g.stage(s.online ? { ...s, online: undefined } : s);
    await show(g, 'menu');
    assert.ok(await g.page.evaluate(() => { const m = document.querySelector('.menu'); return m.scrollHeight <= innerHeight; }), 'the menu');
    await g.press('close');
    await show(g, 'trade');
    await g.pick('give', 'timber');
    assert.ok(await g.page.evaluate(() => { const last = all('.choices.take .res-card').pop().getBoundingClientRect(); return last.bottom <= document.querySelector('.dialog-foot').getBoundingClientRect().top; }), 'the market');
    await g.count('get', { sheep: 1 });
    assert.ok(await fits(), 'an offer');
    await g.press('close');
  }
});

test('the two halves of a trade keep what is chosen, and turning the phone does as well', PHONE, async g => {
  const s = table(HANDS.map((h, id) => (id ? h : { timber: 4, ore: 4 })));
  await sit(g, s, 0);
  await show(g, 'trade');
  await g.pick('give', 'timber');
  await g.pick('take', 'clay');
  await g.count('give', { ore: 2 });
  await g.count('get', { sheep: 1 });
  await turn(g, [844, 390]);
  assert.equal(await g.text('[aria-selected="true"]'), 'Rivals');
  assert.equal(await g.text('[data-key="give.ore"]'), '2');
  await g.page.focus('#tab-rivals');
  await g.key('ArrowLeft');
  assert.equal(await focused(g), 'tab-market');
  assert.equal(await g.text('[data-do="market"]'), 'Trade 4 timber for 1 clay');
  await turn(g, [1180, 820]);                           // a tablet on its side is big enough for both
  assert.equal((await g.texts('[role="tab"]')).length, 0);
  assert.equal(await g.text('[data-key="get.sheep"]'), '1');
  assert.equal(await g.text('[data-do="market"]'), 'Trade 4 timber for 1 clay');
});

test('a thumb that hurries: every press of a stepper counts', PHONE, async g => {
  await sit(g, table([{}, { clay: 12 }, {}, {}], { phase: 'discard', discards: { 1: 6 }, resumePhase: 'main' }), 1);
  await turn(g, [375, 553]);
  const { x, y } = await g.page.evaluate(() => { const r = document.querySelector('.stepper:has([data-key="cards.clay"]) .more').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const start = Date.now() / 1000;
  for (let i = 0; i < 6; i++) {
    await g.wire.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: start + i * .08 });
    await g.wire.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: start + i * .08 + .03 });
  }
  assert.equal(await g.text('.progress'), '6 of 6 chosen');
});

/* One finger from here to there, and how long that takes, by the clock of the browser. */
async function drag(g, from, by, ms = 100, { lift = true } = {}) {
  const steps = 8, start = Date.now() / 1000, touch = (type, i, points) => g.wire.send('Input.dispatchTouchEvent', { type, touchPoints: points, timestamp: start + i * ms / steps / 1000 });
  await g.page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 1500)))));       // a dialog that has just opened has to be drawn
  await touch('touchStart', 0, [{ x: from[0], y: from[1] }]);
  for (let i = 1; i <= steps; i++) await touch('touchMove', i, [{ x: from[0] + by[0] * i / steps, y: from[1] + by[1] * i / steps }]);
  if (lift) await touch('touchEnd', steps + .1, []);
}
/* Two taps on one spot count as one if the second comes too soon. And what slides has to arrive first. */
const moment = g => g.page.waitForTimeout(450);
const spotOf = (g, q) => g.page.evaluate(q => { const r = all(q)[0].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, q);
const places = g => g.page.evaluate(() => { const box = all('dialog', document).pop(), { x, y } = box.getBoundingClientRect(); return [Math.round(x), Math.round(y), Math.round(box.querySelector('.dialog-body').scrollTop)]; });

test('a sheet can be swiped away, by its head and by its middle', { ...PHONE, needs: 'moments' }, async g => {
  await sit(g, table(RICH, { current: 1 }), 1);
  for (const [size, by] of [[[390, 844], [0, 300]], [[844, 390], [300, 0]]]) {
    await turn(g, size);
    for (const where of ['.dialog-head h2', '.dialog-body .field', '[role="radiogroup"]']) {
      await show(g, 'settings');
      await drag(g, await spotOf(g, where), by);
      assert.equal(await g.title(), null, `${where} at ${size}`);
    }
    await show(g, 'settings');
    const before = await g.page.evaluate(() => JSON.stringify(IT.game.settings)), home = await places(g);
    await drag(g, await spotOf(g, 'h2'), by.map(n => n / 6), 600);
    assert.deepEqual(await places(g), home, 'short and slow: back into place');
    await drag(g, await spotOf(g, 'h2'), by.map(n => -n / 3));
    assert.deepEqual(await places(g), home, 'the other way');
    await drag(g, await spotOf(g, 'h2'), by.map(n => n / 2), 600, { lift: false });
    const held = await places(g);
    assert.ok(Math.abs(held[0] - home[0]) + Math.abs(held[1] - home[1]) > 120, 'it follows the finger');
    await g.wire.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await g.page.waitForFunction(() => !document.querySelector('dialog').style.transform);      // nobody waits for this event, so it may be late
    assert.deepEqual(await places(g), home);
    assert.equal(await g.page.evaluate(() => JSON.stringify(IT.game.settings)), before);
    // Somebody who has changed their mind may press the button right away.
    await drag(g, await spotOf(g, 'h2'), by.map(n => n / 12), 90);
    assert.deepEqual(await places(g), home);
    await g.press('close');
    assert.equal(await g.title(), null);
  }
});

test('a swipe starts on a button without pressing it, and leaves a slider alone', PHONE, async g => {
  await turn(g, [844, 390]);
  await g.page.evaluate(() => { IT.game.setSetting('sound', true); IT.Audio.setVolume('master', 0.5); });
  await show(g, 'audio');
  await g.page.evaluate(() => document.querySelector('#audio-master').scrollIntoView({ block: 'center' }));
  await drag(g, await spotOf(g, '#audio-master'), [110, 0]);
  assert.equal(await g.title(), 'Audio Settings', 'the slider has moved, and not the sheet');
  assert.ok(await g.page.evaluate(() => IT.Audio.getSettings().master) > 0.5);
  await turn(g, [390, 844]);
  const side = () => g.text('[aria-selected="true"]');
  await g.press('close');
  await sit(g, table(RICH, { current: 1 }), 1);
  await show(g, 'trade');
  await drag(g, await spotOf(g, '#tab-rivals'), [0, 40], 500);
  assert.equal(await side(), 'Market');
  await g.page.evaluate(() => { document.querySelector('.half-hint').dataset.tip = 'A word of advice'; });
  await drag(g, await spotOf(g, '.half-hint'), [0, 40], 500);
  assert.ok(await g.page.evaluate(() => document.querySelector('#float-tip').hidden), 'no tooltip');
});

test('a finger on the slider: the island follows, and neither a repaint nor the sheet gets in between', PHONE, async g => {
  for (const host of [false, true]) {
    await clear(g);
    await turn(g, [390, 844]);
    if (host) await now(g, room('host', 'lobby', ['Ayla', 'Ben'], { settings: { abundance: 25 } }));
    await show(g, host ? 'online' : 'setup');
    await moment(g);
    await g.page.evaluate(() => document.querySelector('.plenty').scrollIntoView({ block: 'end' }));
    const spot = await g.page.evaluate(() => { const { x, y, width, height } = document.querySelector('input[name="abundance"]').getBoundingClientRect(); return [x + 14 + (width - 28) / 4, y + height / 2]; });
    const scroll = () => g.page.evaluate(() => document.querySelector('.dialog-body').scrollTop), top = await scroll(), before = await island(g);
    await notes(g);
    await drag(g, spot, [120, 60], 300, { lift: false });
    await g.page.waitForTimeout(200);
    const [value] = await range(g, 'abundance');
    assert.ok(+value > 50, value);
    assert.notEqual(await island(g), before);
    await g.page.evaluate(() => IT.UI.update([]));          // somebody else has moved
    assert.deepEqual([(await range(g, 'abundance'))[0], await scroll(), !!await g.title()], [value, top, true]);
    assert.equal(await g.text('.plenty output'), value);
    if (host) assert.ok((await notes(g)).some(([name, key]) => name === 'set' && key === 'abundance'), 'the others see it while it moves');
    await g.wire.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await g.page.waitForTimeout(100);
    if (host) assert.deepEqual((await notes(g)).pop(), ['set', 'abundance', +value]);
    else assert.deepEqual(await wishes(g, 'abundance'), [+value]);
    await g.press('close');
  }
});

test('swiping does not get in the way of scrolling', { ...PHONE, needs: 'scrolling' }, async g => {
  await turn(g, [390, 664]);
  await show(g, 'rules');
  const [x, y] = await g.page.evaluate(() => { const r = document.querySelector('.dialog-body').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }), home = await places(g);
  await drag(g, [x, y], [0, -150], 300);
  await g.page.waitForFunction(() => document.querySelector('.dialog-body').scrollTop > 60);
  await g.page.evaluate(() => { document.querySelector('.dialog-body').scrollTop = 400; });
  await drag(g, [x, y], [0, 100], 300);
  await g.page.waitForFunction(() => document.querySelector('.dialog-body').scrollTop < 360);
  const [left, top, scrolled] = await places(g);
  assert.deepEqual([left, top], home.slice(0, 2));
  assert.ok(scrolled > 0);
  await g.page.evaluate(() => new Promise(done => { let was; (function look() { const now = document.querySelector('.dialog-body').scrollTop; if (now === was) return done(); was = now; setTimeout(look, 5000); })(); }));
  // The chapters are pushed sideways, and the one that is being read is marked.
  await g.press('jump:trade');
  await g.page.waitForFunction(() => document.querySelector('.jump [aria-current]').dataset.do === 'jump:trade');
  await turn(g, [844, 390]);
  await g.page.evaluate(() => { document.querySelector('.jump').scrollLeft = 200; });
  await drag(g, await spotOf(g, '.jump'), [150, 0], 300);
  assert.equal(await g.title(), 'Rules');
  assert.deepEqual(await g.page.evaluate(() => [scrollX, scrollY, document.scrollingElement.scrollTop]), [0, 0, 0], 'the page stays where it is');
});

test('a question that has to be answered stays, and a tap beside a sheet closes the others', PHONE, async g => {
  const beside = [200, 20], s = more => table(RICH, more);
  for (const [state, name] of [[s({ phase: 'discard', discards: { 1: 13 }, resumePhase: 'main' })], [s({ phase: 'steal', current: 1, stealFrom: [0, 2], resumePhase: 'main' })]]) {
    await sit(g, state, 1);
    await turn(g, [390, 844]);
    const title = await g.title();
    await drag(g, await spotOf(g, 'h2'), [0, 400]);
    await g.page.touchscreen.tap(...beside);
    assert.equal(await g.title(), title);
  }
  await sit(g, s({ current: 1 }), 1);
  await show(g, 'trade');
  await moment(g);
  await g.page.touchscreen.tap(...beside);
  assert.equal(await g.title(), null);

  // A question on top of something to read: only the upper one goes.
  await clear(g);
  await g.place('vertex', (await g.offered())[0]);
  await show(g, 'rules');
  await show(g, 'confirmRestart');
  await drag(g, await spotOf(g, 'dialog:last-of-type h2'), [0, 300]);
  assert.equal(await g.title(), 'Restart this game?');
  await g.press('close');
  assert.equal(await g.title(), 'Rules');
  await drag(g, await spotOf(g, 'h2'), [0, 300]);
  assert.equal(await g.title(), null);
});

test('with motion, a sheet slides out and is gone', { ...PHONE, reducedMotion: 'no-preference' }, async g => {
  await turn(g, [390, 844]);
  await show(g, 'settings');
  await moment(g);
  await drag(g, await spotOf(g, 'h2'), [0, 300]);
  assert.equal(await g.page.evaluate(() => IT.Dialogs.isOpen()), false, 'the game goes on at once');
  await g.page.waitForFunction(() => !document.querySelector('dialog'));
  await show(g, 'settings');
  await moment(g);
  await g.press('close');
  await show(g, 'settings');
  assert.equal(await g.page.evaluate(() => document.querySelectorAll('dialog').length), 1);
});

test('the keyboard of a phone covers neither the field nor its button', PHONE, async g => {
  /* Chromium cannot open one, so the visual viewport says what it would say on an iPhone. */
  const keyboard = (height, offset = 0) => g.page.evaluate(([height, offset]) => {
    for (const [name, value] of [['height', innerHeight - height - offset * !height], ['offsetTop', offset]]) Object.defineProperty(visualViewport, name, { value, configurable: true });
    visualViewport.dispatchEvent(new Event('resize'));
  }, [height, offset]);
  const hidden = qs => g.page.evaluate(qs => qs.filter(q => {
    const { top, bottom, left, right } = document.querySelector(q).getBoundingClientRect(), low = visualViewport.offsetTop + visualViewport.height;
    const there = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return !(top >= visualViewport.offsetTop && bottom <= low && there && there.closest(q));
  }), qs);
  const seen = async (...qs) => { for (let i = 0; i < 10 && (await hidden(qs)).length; i++) await g.page.waitForTimeout(60); return hidden(qs); };      // it may take a moment
  await show(g);
  for (const [size, tall] of [[[375, 553], 260], [[390, 844], 336], [[320, 568], 253], [[667, 331], 200], [[844, 390], 220]]) {
    await turn(g, size);
    for (const offset of [0, 60]) {
      await g.page.focus('#room-name');
      await keyboard(tall, offset);
      assert.deepEqual(await seen('#room-name'), [], `the name at ${size}`);
      await g.page.focus('#room-code');
      const lost = await seen('#room-code', '[data-do="room-join"]');
      if (lost.length) assert.fail(`the code at ${size}, offset ${offset}: ` + await g.page.evaluate(() => {
        const body = document.querySelector('dialog .dialog-body'), at = q => { const { top, bottom } = document.querySelector(q).getBoundingClientRect(); return [top, bottom].map(Math.round); };
        const c = document.querySelector('#room-code').getBoundingClientRect(), there = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2);
        return JSON.stringify({ front: document.hasFocus(), focus: document.activeElement.id, typing: !!document.querySelector('.typing'), scroll: [body.scrollTop, body.clientHeight, body.scrollHeight], body: at('dialog .dialog-body'), code: at('#room-code'),
          view: [visualViewport.offsetTop, visualViewport.height, innerHeight], keyboard: document.querySelector('.typing, dialog').style.cssText, there: there && there.outerHTML.slice(0, 90) });
      }));
      await keyboard(0);
    }
    assert.ok(await g.page.evaluate(() => Math.abs(document.querySelector('dialog').getBoundingClientRect().bottom - innerHeight) < 1), 'and down again');
  }
  await g.press('close');
  await g.page.evaluate(code => { invited = code; }, CODE);
  await show(g);
  for (const [size, tall] of [[[375, 553], 260], [[667, 331], 200]]) {
    await turn(g, size);
    await g.page.focus('#room-name');
    await keyboard(tall);
    assert.deepEqual(await seen('#room-name', '[data-do="room-join"]'), [], `an invitation at ${size}`);
    await keyboard(0);
  }
  assert.ok(await g.page.evaluate(() => all('input').every(i => parseFloat(getComputedStyle(i).fontSize) >= 16)), 'no zooming in');
});
