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
const { IT, launch, open } = require('./page.js');

const { State: S, Rules: R, RESOURCES: RES } = IT;
const browser = launch();

function test(name, options, play) {
  it(name, { timeout: 30000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    try {
      await g.page.evaluate(cardboard);
      await play(g);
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
  for (const name of ['open', 'join', 'leave', 'retry', 'set', 'setLevel', 'addBot', 'free', 'start', 'again', 'regroup', 'standIn', 'back', 'request']) IT.Room[name] = note(name);
  addEventListener('submit', note('submit'), true);      // a frame around the page may forbid forms, so there should be none
  Object.assign(IT.Room, {
    info: () => structuredClone(room), invite: () => invited, savedName: () => 'Ayla', share() {},
    isHost: () => !!room && room.role === 'host', isGuest: () => !!room && room.role === 'guest'
  });
}

const CODE = 'K7M2Q', LINK = 'https://example.org/play/#join-' + CODE;
/* What info() would say. `people` are names, or seats with something special about them. A name with a star is a bot.
 * Seats that are left are free in the waiting room. In a game there is no free seat, so Mako has it. */
function room(role, status, people = [], { settings, ...more } = {}) {
  const you = role === 'host' ? 0 : 1, rest = status === 'playing' ? 'Mako*' : { kind: 'open', name: '', connected: false };
  const seats = people.length ? Array.from({ length: 4 }, (_, seat) => {
    const who = people[seat] || rest, { name, ...special } = typeof who === 'string' ? { name: who } : who, bot = name.endsWith('*');
    return { seat, kind: bot ? 'computer' : 'human', name: name.replace('*', ''), level: bot ? 'easy' : null, connected: true, away: false, host: !seat, you: seat === you, ...special };
  }) : [];
  const here = seats.filter(s => s.kind === 'human' && s.connected).length;
  return {
    role, status, code: CODE, seat: you, error: '', link: LINK, seats, canStart: role === 'host' && status === 'lobby' && here > 1,
    settings: { players: 4, fill: false, board: 'balanced', ...settings }, ...more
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
  await g.pick('board', 'charted');
  await g.press('room-add:3');
  await g.press('room-free:Ben & <i>Co</i>');
  await g.press('room-start');
  assert.deepEqual(await notes(g), [['set', 'players', 3], ['set', 'fill', true], ['set', 'board', 'charted'], ['addBot'], ['free', 1], ['start']]);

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
  assert.deepEqual(await say(['Ayla', 'Mako*', 'Tansy*', 'Sable*'], FILL), ['It takes two people to start. Share the code.', 'greyed out']);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Mako*', 'Tansy*'], FILL), ['Starts with 2 humans and 2 bots.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Mako*']), ['Starts with 2 humans and 1 bot.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben']), ['Starts with 2 humans, no bots.', null]);
  assert.deepEqual(await say(['Ayla', 'Ben', 'Cleo', 'Dov']), ['Starts with 4 humans, no bots.', null]);
  // Somebody whose line is down does not play, and a bot has the seat if bots fill the empty ones.
  assert.deepEqual(await say(['Ayla', gone('Ben'), 'Mako*']), ['It takes two people to start, and Ben has lost the connection.', 'greyed out']);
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
  const sent = [{ title: 'Island Traders', text: `Join my room ${CODE} in Island Traders.`, url: LINK }];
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
  assert.deepEqual(await g.texts('.room-facts div'), ['Players4', 'Fill empty seats with AIOff', 'IslandBalanced']);
  assert.equal((await g.texts('.room-cols :is(input, button), [data-do="room-start"]')).length, 0, 'nothing here can be changed');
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
  assert.deepEqual(await g.texts('.dialog-foot > *'), ['Waiting for Ayla to start another game', 'Leave the Room', 'View Board']);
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
  assert.equal(await g.title(), 'Island Traders');
  assert.deepEqual(await g.texts('button'), ['Play SoloAgainst 3 computer rivals', 'Play OnlineWith friends, with or without bots', 'Settings', 'Rules']);
  await g.press('online');
  assert.equal(await g.title(), 'Play online');
  await g.press('close');
  await g.press('new');
  assert.equal(await g.title(), null, 'nothing was lost, so nothing was asked');
  await g.press('new');
  assert.equal(await g.title(), null);
  await g.place('vertex', (await g.offered())[0]);
  await g.press('new');
  assert.equal(await g.title(), 'Start a new game?');
  await g.press('close');
  await show(g, 'menu');
  assert.match((await g.texts('button'))[0], /^Continue/);
});

test('settings that belong to the host', {}, async g => {
  const open = () => g.page.evaluate(() => [...new Set(all('input:not(:disabled)').map(i => i.name))]);
  await sit(g, table(HANDS), 1);
  await show(g, 'settings');
  assert.match(await g.text('.field-group'), /Ayla chooses in the waiting room/);
  assert.ok((await open()).every(name => ['confirm', 'sound', 'volume', 'keys'].includes(name)), 'a guest has only these');
  await g.press('close');
  await sit(g, table(HANDS), 0);
  await show(g, 'settings');
  assert.deepEqual(await open(), ['level-3', 'pace', 'offers', 'confirm', 'sound', 'keys'], 'no volume while the sound is off');
  await g.pick('level-3', 'easy');
  assert.deepEqual(await notes(g), [['setLevel', 3, 'easy']], 'the only bot in this room');
  await g.pick('sound');
  assert.ok((await open()).includes('volume'));
});
