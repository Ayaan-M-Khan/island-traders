/* screen.js: how the game screen behaves, for the keyboard, for fingers, for the ear, on small
 * windows, and in an online game where you may sit in any seat.
 *
 *   node --test tests/browser/screen.js
 *
 * flows.js tests the moves, and this file what happens around them. Most of it began as a complaint
 * from a playtest. Online games need no network here: the page gets the state that the host would
 * send, and a room that exists only on paper.
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { IT, launch, open, path, deal, scene, watched } = require('./page.js');
const { ENGINE, missing, together } = require('./engines.js');

const { State: S } = IT;
const browser = launch();

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true };
const PLENTY = { timber: 3, grain: 3, clay: 3, ore: 3, sheep: 3 };
const myTurn = s => s.current === 0 && s.phase === 'roll';

/* The small screens: phones and a tablet upright, phones on their side, and the same with the bars of a browser. */
const SMALL = ['320x568', '375x553', '375x667', '390x664', '390x844', '430x932', '768x1024', '568x300', '568x320', '667x375', '844x390', '932x430'];
const finger = size => { const [width, height] = size.split('x').map(Number); return { viewport: { width, height }, hasTouch: true, isMobile: true }; };

/* One subject is one test, in a window of its own. The console has to stay empty. */
function check(name, options, play) {
  it(name, { timeout: 60000 }, async t => {
    const b = await browser;
    if (typeof b === 'string' || missing(options.needs)) return t.skip(missing(options.needs) || b);
    const g = await open(b, options);
    try { await watched(name, () => [g.page], async () => play(Object.assign(g, tools(g)))); } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}

/* ---- What these tests look at ------------------------------------------------------------------- */

function tools({ page }) {
  return {
    /* What has the focus: the command of a button, the first words of a place, or an id. */
    focus: () => page.evaluate(() => {
      const a = document.activeElement;
      return a.dataset.do || (a.getAttribute('aria-label') || '').split(/ \d| to /)[0] || a.id || a.tagName;
    }),
    focusOn: q => page.evaluate(q => document.querySelector(q).focus(), q),
    keys: async (...keys) => { for (const key of keys) await page.keyboard.press(key); },
    /* Enter twice, or a finger twice on one spot, 90 ms apart by the clock of the browser. So it is a
     * double press on a busy machine as well. */
    async double(spot) {
      const wire = await page.context().newCDPSession(page), now = Date.now() / 1000;
      const send = (kind, what, late) => wire.send(`Input.dispatch${kind}Event`, { ...what, timestamp: now + late });
      const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
      for (const late of [0, .09]) {
        if (spot) await send('Touch', { type: 'touchStart', touchPoints: [{ x: spot[0], y: spot[1] }] }, late);
        else await send('Key', { type: 'keyDown', ...enter }, late);
        if (spot) await send('Touch', { type: 'touchEnd', touchPoints: [] }, late + .03);
        else await send('Key', { type: 'keyUp', ...enter }, late + .03);
      }
    },
    tip: () => page.evaluate(() => (document.querySelector('#float-tip').hidden ? null : document.querySelector('#float-tip').innerText.replace(/\n/g, ' | '))),
    box: q => page.evaluate(q => { const { x, y, width, height, right, bottom } = document.querySelector(q).getBoundingClientRect(); return { x, y, width, height, right, bottom }; }, q),
    /* Everything a screen reader has been told since the last time. */
    async said() {
      return page.evaluate(() => {
        const live = document.querySelector('#live'), lines = [...live.children].filter(p => !p.heard);
        lines.forEach(p => { p.heard = true; });
        return lines.map(p => p.textContent);
      });
    },
    /* A notch and a home bar, as a phone has them. */
    async notch({ width, height }) {
      const wire = await page.context().newCDPSession(page);
      await wire.send('Emulation.setSafeAreaInsetsOverride', { insets: width > height ? { left: 59, right: 59, top: 0, bottom: 21 } : { top: 59, bottom: 34, left: 0, right: 0 } });
    },
    /* A finger on the middle of something for so many milliseconds. */
    async hold(q, ms) {
      const wire = await page.context().newCDPSession(page), { x, y, width, height } = await page.locator(q).filter({ visible: true }).first().boundingBox();
      await wire.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
      if (ms > 300) await wire.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });      // it stays: see engines.js
      await page.waitForTimeout(ms);
      await wire.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    /* Whatever is wrong with the layout of a small screen, in words. `edges` are the insets of the safe area. */
    flaws: (edges = {}) => page.evaluate(({ top = 0, right = 0, bottom = 0, left = 0 }) => {
      const found = [], root = document.documentElement, screen = document.querySelector('.game-screen'), name = n => n.dataset.do || n.id || n.className.baseVal || n.className;
      const show = n => n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !n.closest('.toasts') && n.getBoundingClientRect().width > 1;
      scrollTo(50, 50);
      if (scrollX || scrollY || root.scrollHeight > innerHeight || root.scrollWidth > innerWidth) found.push('the page scrolls');
      for (const n of [screen, ...screen.querySelectorAll('.dock, .topbar, .plaques, .dashboard')]) {
        if (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) found.push(name(n) + ' has more in it than it shows');
      }
      const buttons = [...screen.querySelectorAll('button')].filter(show).map(n => ({ n, at: n.getBoundingClientRect() }));
      for (const { n, at } of buttons) {
        if (at.left < left - .5 || at.top < top - .5 || at.right > innerWidth - right + .5 || at.bottom > innerHeight - bottom + .5) found.push(name(n) + ' is under the edge');
        if (at.width < (n.matches('.plaque .cover') && innerWidth < 340 ? 38 : 44) || at.height < (n.matches('.placing .btn, .plaque .cover') ? 40 : 43.5)) found.push(`${name(n)} is only ${at.width} x ${at.height}`);
        const there = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2);
        if (!there || !n.contains(there)) found.push(name(n) + ' is covered');
      }
      buttons.forEach((a, i) => buttons.slice(i + 1).forEach(b => {
        if (Math.min(a.at.right, b.at.right) - Math.max(a.at.left, b.at.left) > 1 && Math.min(a.at.bottom, b.at.bottom) - Math.max(a.at.top, b.at.top) > 1) found.push(name(a.n) + ' lies on ' + name(b.n));
      }));
      for (const n of screen.querySelectorAll('.prompt h2, .rolled, .turn-row .btn, .placing p, .res-card, .hand-size, .build-name, .build .cost, .plaque-points')) {
        if (show(n) && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2)) found.push('cut off: ' + n.textContent.trim());
      }
      for (const n of screen.querySelectorAll('.tab > b, .tab > .icon')) {
        const at = n.getBoundingClientRect(), tab = n.parentElement.getBoundingClientRect();      // the count at its corner may stick out
        if (at.width && (at.left < tab.left + 1 || at.right > tab.right - 1)) found.push('sticks out: ' + n.parentElement.textContent);
      }
      const over = screen.querySelector('.prompt h2'), dock = screen.querySelector('.dock').getBoundingClientRect(), at = over.getBoundingClientRect();
      if (show(over) && at.bottom > dock.top + 1 && at.right > dock.left) found.push('the dock covers the prompt');
      // The whole island, and the words stay off it.
      const sea = document.querySelector('.board-panel').getBoundingClientRect(), high = Math.max(sea.top, ...[...screen.querySelectorAll('.prompt h2, .log-strip')].filter(show)
        .map(n => n.getBoundingClientRect()).filter(at => at.left < sea.right - 1 && at.right > sea.left + 1).map(at => at.bottom));
      for (const n of document.querySelectorAll('.ba-tile')) {
        const at = n.getBoundingClientRect();
        if (at.left < sea.left || at.right > sea.right || at.top < high - 1 || at.bottom > Math.min(sea.bottom, innerHeight - bottom)) { found.push('a tile is out of sight'); break; }
      }
      return found;
    }, edges),
    /* Is this thing in the window, all of it, with nothing on top of it in the middle? */
    inSight: q => page.evaluate(q => {
      const node = document.querySelector(q), { left, right, top, bottom } = node.getBoundingClientRect();
      const there = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && !!there && (node.contains(there) || there.contains(node));
    }, q)
  };
}

/* ---- Online, on paper ------------------------------------------------------------------------------- */

const NAMES = ['Ayla', 'Ben', 'Cleo', 'Dimitri'];
const seats = (names = NAMES) => names.map((name, i) => ({ name, human: i !== 3 }));

/* Sit down in a seat of an online game: the page gets what the host would send, and a room to go with
 * it. `who` changes what the room says about somebody, and the rest what it says about itself. */
async function sit(g, s, seat, { who = {}, paused = false, ...more } = {}) {
  const room = {
    role: seat ? 'guest' : 'host', status: 'playing', code: 'K7M2Q', error: '', link: '', canStart: false, settings: {}, pending: false, seat,
    seats: s.players.map((p, i) => ({ seat: i, kind: p.human ? 'human' : 'computer', name: p.name, connected: true, away: false, host: i === 0, you: i === seat, ...who[i] })),
    ...more
  };
  await g.page.evaluate(([view, seat, room, paused]) => {
    window.room = room;
    window.sent = [];
    Object.assign(IT.Room, {
      info: () => room, isGuest: () => room.role === 'guest', isHost: () => room.role === 'host', share() {}, back() { sent.push('back'); },
      request(action) {
        sent.push(action.type);
        room.pending = true;
        return { ok: true, pending: true, error: null, events: [] };
      }
    });
    IT.game.enter(view, seat, paused);
  }, [S.viewFor(s, seat), seat, room, paused]);
}
/* Somebody has made a move at the host, and everyone hears about it. */
async function hear(g, s, seat, action) {
  const { ok, error, events } = IT.Rules.perform(s, action);
  assert.ok(ok, error);
  await g.page.evaluate(([view, events, action, mine]) => {
    if (mine) room.pending = false;
    IT.game.receive(view, events, action, false);
  }, [S.viewFor(s, seat), S.eventsFor(events, seat), action, action.player === seat]);
}
/* Load the dice, so that the next roll is no seven. Returns what it will be. */
function safeRoll(s) {
  for (;; s.rng.seed++) {
    const copy = structuredClone(s);
    IT.Rules.perform(copy, { type: 'roll', player: s.current });
    if (copy.phase === 'main') return copy.dice[0] + copy.dice[1];
  }
}
/* Seven at the table on 91 tiles, each with two outposts, two roads and a lot of cards. */
function seven(more, people) {
  const s = S.create({ ...IT.DEFAULT_SETTINGS, players: 7, goal: 15 }, 3, 3, people);
  while (s.phase === 'setup') IT.Rules.perform(s, IT.AI.next(s, s.current));
  s.players.forEach((p, i) => { p.hand = { ...PLENTY, ore: i }; p.links = i; p.cards = [{ type: 'scout', turn: 1 }]; });
  return Object.assign(s, { phase: 'main', turn: 99, dice: [3, 5], longestRoad: { player: 4, length: 14 }, network: { player: 6, links: 6 } }, more);
}
const names = g => g.texts('.plaque-name > span:first-child');
const sent = g => g.page.evaluate(() => sent);

/* ---- The tests --------------------------------------------------------------------------------------- */

describe('The game screen', { concurrency: together(4) }, () => {
  check('a held key or a double press counts once, and free roads are not lost by accident', { needs: 'moments' }, async g => {
    // Three cards' worth of resources, and Enter held down on "Buy Card".
    await g.stage(scene([PLENTY]));
    await g.focusOn('[data-do=card]');
    for (let i = 0; i < 5; i++) await g.page.keyboard.down('Enter');
    await g.page.keyboard.up('Enter');
    assert.equal((await g.state()).players[0].cards.length, 1);

    // The Builder card sends the keyboard to the map. A second Enter right away was not meant for that.
    await g.stage(scene([]));
    await g.stage(s => { s.players[0].cards = [{ type: 'builder', turn: 1 }]; });
    await g.focusOn('[data-do="play:builder"]');
    await g.double();
    let s = await g.state();
    assert.deepEqual([s.freeRoads, await g.focus()], [2, 'Road spot']);
    await g.page.waitForTimeout(400);
    await g.page.keyboard.down('Enter');
    await g.page.keyboard.down('Enter');
    await g.page.keyboard.up('Enter');
    assert.equal((await g.state()).freeRoads, 1, 'one road for one press');

    // Ending the turn gives the other road up. That takes a second press, by key or by mouse.
    await g.keys('e');
    s = await g.state();
    assert.deepEqual([s.phase, s.current, s.freeRoads], ['main', 0, 1]);
    assert.equal(await g.text('.toast:last-child'), 'You still have 1 free road. End the turn again to give it up.');
    await g.press('end');
    assert.equal((await g.state()).turn, 10);
  });

  check('a double click is one click, and not a complaint', {}, async g => {
    await g.stage(scene([PLENTY], { phase: 'roll' }));
    await g.rig(3, 5);
    await g.page.dblclick('[data-do=roll]');
    assert.deepEqual([(await g.state()).phase, await g.texts('.toast.bad')], ['main', []]);
    await g.page.dblclick('[data-do=new]');
    assert.equal(await g.title(), 'New game', 'the second click does not close it again');
    await g.press('close');
    await g.page.dblclick('[data-do=end]');
    await g.until(s => s.turn > 9);
    assert.deepEqual(await g.texts('.toast.bad'), []);
  });

  check('the keyboard goes where the game goes', {}, async g => {
    await g.stage(scene([{ ...PLENTY, timber: 2, clay: 2 }, { ore: 2 }], { phase: 'roll' }));
    await g.keys('Tab');
    assert.equal(await g.focus(), 'menu', 'the logo is the first stop');
    await g.focusOn('[data-do=roll]');
    await g.rig(3, 5);
    await g.keys('Enter');
    assert.equal(await g.focus(), 'end');
    // To the map and back to the button that led there, whether a road was built or not.
    await g.keys('1');
    assert.equal(await g.focus(), 'Road spot');
    await g.keys('ArrowRight', 'Enter');
    assert.equal(await g.focus(), 'road');
    await g.keys('3', 'Escape');
    assert.equal(await g.focus(), 'haven');
    // The next turn begins at the dice. A seven leads to the map, and the raider back from it.
    await g.keys('e');
    await g.until(myTurn);
    assert.equal(await g.focus(), 'roll');
    await g.stage(s => deal(s, [{}, { ore: 2 }]));
    await g.rig(3, 4);
    await g.keys('Enter');
    assert.equal(await g.focus(), 'Move the raider');
    await g.page.waitForTimeout(400);
    await g.keys('Enter');
    assert.notEqual((await g.state()).raider, 9);
    // The map itself is no stop for the Tab key, and all its places together are one.
    await g.stage(scene([PLENTY]));
    await g.keys('1');
    const stops = [];
    // Firefox goes from the last button to its own, and not back to the first. So there the way begins at the first one.
    if (ENGINE === 'firefox') for (let i = 0; i < 30; i++) await g.keys('Shift+Tab');
    for (let i = 0; i < 30; i++) { await g.keys('Tab'); stops.push(await g.focus()); }
    assert.equal(stops.filter(at => at === 'Road spot').length, 1, stops.join(', '));
    assert.ok(!stops.includes('board-map'));
    // A browser may draw a box round whatever has the focus. Here a ring in the shape of the place does that.
    await g.keys('1');
    await g.keys('1');
    assert.deepEqual(await g.page.evaluate(() => {
      document.querySelector('.pick').focus();
      const { outlineStyle, boxShadow } = getComputedStyle(document.querySelector('.pick'));
      return [outlineStyle, boxShadow];
    }), ['none', 'none']);
  });

  check('a screen reader hears whose turn it is, every move once, and what you got', {}, async g => {
    await g.stage(scene([{ timber: 1, grain: 1, ore: 1, sheep: 1 }, { clay: 1 }], { phase: 'roll' }));
    assert.equal((await g.said()).pop(), 'Your turn. Roll the dice.');
    await g.rig(1, 3);
    await g.press('roll');
    assert.deepEqual(await g.said(), ['You rolled 4. You received 1 grain and 1 sheep. Mako received 1 grain.', 'Build, trade or end your turn.']);
    await g.stage(s => { s.deck.push('cache'); });
    await g.press('card');
    assert.deepEqual(await g.said(), ['You drew Hidden Cache', 'You bought a development card.']);
    await g.stage(s => { s.phase = 'raider'; s.resumePhase = 'main'; deal(s, [{}, { clay: 1 }]); });
    await g.said();
    await g.place('hex', 0);
    assert.deepEqual((await g.said())[0], 'You sent the raider to a grey peak (10). You took 1 clay from Mako.');
    await g.press('end');
    await g.until(myTurn);
    const heard = await g.said();
    assert.equal(heard.filter(line => line === 'Your turn. Roll the dice.').length, 1);
    assert.equal(heard[heard.length - 1], 'Your turn. Roll the dice.');
    // What lies on the map, in words.
    assert.deepEqual(await g.texts('#holdings li'), [
      'Outpost beside red pit 6, green pasture 4 and the Barrens', 'Outpost beside golden terrace 4, green pasture 5 and green pasture 11',
      'Road between red pit 6 and green pasture 4', 'Road between golden terrace 4 and green pasture 11'
    ]);
  });

  check('the focus has a ring for the keyboard, and none after a click', {}, async g => {
    const ring = () => g.page.evaluate(() => {
      const a = document.activeElement;
      return getComputedStyle(a.matches('input') ? a.nextElementSibling : a).outlineStyle;
    });
    for (const [command, hand] of [['settings', {}], ['rules', {}], ['trade', { timber: 4 }], ['trade', { timber: 3 }]]) {
      await g.stage(scene([hand]));
      await g.press(command);
      assert.equal(await ring(), 'none', command + ', by mouse');
      await g.keys('Escape');
      await g.focusOn(`[data-do=${command}]`);
      await g.keys('Enter');
      assert.equal(await ring(), 'solid', command + ', by key');
      // For Safari the focus stays visible wherever a click moves it. Other browsers only think so after a key.
      await g.page.evaluate(() => dispatchEvent(new PointerEvent('pointerdown')));
      assert.equal(await ring(), 'none', command + ', by key and then by mouse');
      await g.keys('Escape');
    }
  });

  check('tooltips come and go with the pointer, the keyboard and the finger', {}, async g => {
    await g.stage(scene([PLENTY]));
    await g.hover('card');
    assert.match(await g.tip(), /^Draw a development card/);
    await g.press('card');
    assert.equal(await g.tip(), null, 'it has been read');
    await g.hover('road');
    assert.match(await g.tip(), /^A road joins/);
    await g.page.mouse.move(640, 5);
    await g.keys('1', 'Escape');
    assert.equal(await g.tip(), null);
    await g.keys('Tab');
    assert.match(await g.tip(), /An outpost goes/, 'one stop on from Build Road');
    // A rival's move redraws everything. The tooltip that is being read stays.
    await g.stage(s => { s.players[1].hand.ore = 1; });
    assert.match(await g.tip(), /An outpost goes/);
  });

  check('a finger opens tooltips too, but not on buttons', { ...TABLET, viewport: { width: 1024, height: 768 } }, async g => {
    await g.stage(scene([PLENTY]));
    await g.page.tap('.plaque:nth-child(2) .plaque-points');
    assert.equal(await g.tip(), 'Victory points that everyone can see');
    await g.page.tap('[data-do=rules]');
    assert.equal(await g.tip(), null);
  });

  check('the log tells a roll as one story and steps aside when a place is needed', {}, async g => {
    await g.stage(scene([PLENTY, {}], { phase: 'roll' }));
    await g.rig(1, 3);
    await g.press('roll');
    assert.deepEqual(await g.texts('#log-list .new'), ['You rolled 4.', 'You received 1 grain and 1 sheep.', 'Mako received 1 grain.']);
    await g.press('log');
    assert.equal(await g.page.isVisible('#log-full'), true);
    await g.press('road');
    assert.equal(await g.page.isVisible('#log-full'), false);
    assert.equal(await g.text('#log-more'), 'Show all');
  });

  check('a Raider Guard shows: no warning about the hand, and the right word on the raided tile', {}, async g => {
    const tip = () => g.page.evaluate(() => document.querySelectorAll('.map-tips > *')[4].dataset.tip);
    await g.stage(scene([{ timber: 9 }], { raider: 4 }));
    assert.match(await g.text('.hand-size'), /9 cards: a 7 costs you half/);
    assert.equal(await tip(), 'The raider is here: this tile pays nothing');
    await g.stage(s => { s.players[0].cards = [{ type: 'guard', turn: 1 }]; });
    await g.press('play:guard');
    assert.equal(await g.text('.hand-size'), '9 cards');
    assert.equal(await tip(), 'The raider is here: this tile pays only you, thanks to Raider Guard');
    await g.stage(s => { s.players[0].guardUntil = 10; });
    await g.press('end');
    await g.until(s => s.turn > 9);
    assert.equal(await tip(), 'The raider is here: this tile pays nothing');
  });

  check('on a phone, what you need next is in sight, and the dock hides nothing', PHONE, async g => {
    // The landing. Two taps on two places are two moves, however near, and a double tap is one.
    await g.place('vertex', 18);
    await g.page.waitForTimeout(400);
    await g.place('edge', path(18, 9));
    assert.equal((await g.state()).roads[path(18, 9)], 0);
    await g.until(s => IT.State.waitingOn(s).includes(0));
    const [corner] = await g.offered();
    await g.double(await g.where('vertex', corner));
    assert.equal((await g.state()).buildings[corner], undefined, 'it shows the piece and asks');
    await g.page.waitForTimeout(400);
    await g.press('aim:yes');
    const { buildings, setup } = await g.state();
    assert.deepEqual([buildings[corner].player, setup.vertex, setup.need], [0, corner, 'road']);

    await g.stage(scene([PLENTY]));
    await g.press('road');
    const dock = await g.box('.dock'), words = await g.box('#prompt-title');
    for (const { y } of await g.page.evaluate(() => [...document.querySelectorAll('.pick')].map(p => p.getBoundingClientRect().toJSON()))) {
      assert.ok(y > words.bottom && y < dock.y - 20, 'every path is in sight');
    }
    await g.keys('Escape');
    // All round the page with the Tab key. Nothing it stops at is out of sight.
    for (let i = 0; i < 24; i++) {
      await g.keys('Tab');
      assert.equal(await g.page.evaluate(() => {
        const a = document.activeElement, at = a.getBoundingClientRect();
        return a !== document.body && (at.bottom > innerHeight || at.top < 0 || !at.width) ? a.outerHTML.slice(0, 120) : '';
      }), '');
    }
  });

  /* Every size on its own: the page is no longer than the window where it should not be, and the two
   * buttons that are pressed every turn stay where they are, whatever happens around them. */
  for (const [name, options] of [
    ['a laptop', { viewport: { width: 1440, height: 900 } }],
    ['a small laptop', { viewport: { width: 1280, height: 720 } }],
    ['a low window', { viewport: { width: 1280, height: 650 } }],
    ['a tablet on its side', { viewport: { width: 1024, height: 768 } }],
    ['a tablet', TABLET],
    ['a phone', PHONE]
  ]) {
    check(`${name}: nothing is cut off, and the turn buttons do not move`, options, async g => {
      const wide = { timber: 12, grain: 11, clay: 10, ore: 12, sheep: 13 }, cards = ['scout', 'surge', 'guard', 'builder', 'cache'].map(type => ({ type, turn: 1 }));
      const moments = {
        'the first roll': scene([], { phase: 'roll', dice: null }),
        'a large hand': Object.assign(scene([wide, { ore: 1 }]), { turn: 99, longestRoad: { player: 1, length: 14 }, network: { player: 2, links: 17 } }),
        'a rival’s turn': scene([{}, { ore: 2 }], { current: 1 }),
        'awards': Object.assign(scene([{}]), { longestRoad: { player: 0, length: 5 }, network: { player: 0, links: 5 } }),
        'free roads': scene([{}], { freeRoads: 2 })
      };
      moments['a large hand'].players[0].cards = cards;
      let first = null;
      for (const moment in moments) {
        await g.stage(moments[moment]);
        const roll = await g.box('[data-do=roll]'), end = await g.box('[data-do=end]'), now = [roll.y, end.y, end.x];
        first = first || now;
        assert.ok(now.every((at, i) => Math.abs(at - first[i]) < 1), `${moment}: ${now}, not ${first}`);
        assert.ok(await g.inSight('[data-do=roll]') && await g.inSight('[data-do=end]'), moment);
        assert.deepEqual(await g.page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]), [options.viewport.height, options.viewport.width], moment);
        const cut = await g.page.evaluate(() => [...document.querySelectorAll('.stat, .dash-title, .hand-size, .build-name, .plaque, .plaque-stats, .turn-row .btn, .dash-head, .tools .btn')]
          .filter(n => n.checkVisibility() && n.scrollWidth > n.clientWidth + 1).map(n => n.className + ': ' + n.textContent.trim().slice(0, 50)));
        assert.deepEqual(cut, [], moment);
        assert.deepEqual(await g.clashes(), [], moment);
      }
    });
  }

  for (const size of SMALL) {
    check(`${size}: one screen, with everything in its place whatever happens`, finger(size), async g => {
      const { viewport } = finger(size), lying = viewport.width > viewport.height, wide = { timber: 12, grain: 11, clay: 10, ore: 12, sheep: 13 };
      const edges = lying ? { left: 59, right: 59, bottom: 21 } : { top: 59, bottom: 34 };
      const long = ['Þórður Ægisson', 'Zoë', 'WWWWWWWWWWWWWW', 'Dimitri'];      // the widest name ends in dots where the prompt needs it
      const big = Object.assign(scene([wide, { ore: 1 }]), { turn: 99, longestRoad: { player: 1, length: 14 }, network: { player: 2, links: 17 } });
      big.players[0].cards = ['scout', 'surge', 'guard', 'builder', 'cache'].map(type => ({ type, turn: 1 }));
      const moments = {
        landing: async () => {},
        'before a roll': () => g.stage(scene([PLENTY], { phase: 'roll' })),
        async 'after a roll'() { await g.stage(scene([PLENTY, { ore: 1 }], { phase: 'roll' })); await g.rig(5, 6); await g.press('roll'); },
        'a large hand': () => g.stage(big),
        'a place is needed': async () => { await g.stage(scene([PLENTY])); await g.press('road'); },
        'two players': () => g.stage(scene([PLENTY], { players: 2 })),
        'a raider': () => g.stage(scene([PLENTY, { ore: 1 }], { phase: 'raider', resumePhase: 'main' })),
        async paused() { await g.stage(scene([PLENTY])); await g.press('pause'); },
        async 'game over'() { await g.page.evaluate(() => IT.game.setPaused(false)); await g.stage(Object.assign(scene([PLENTY]), { phase: 'over', winner: 1 })); await g.page.waitForSelector('dialog.result'); await g.page.evaluate(() => IT.Dialogs.parts.dismiss()); },
        online: () => sit(g, scene([{ ore: 6, grain: 6 }, PLENTY, { ore: 2 }], { seats: seats(long), turn: 99 }), 1, { who: { 2: { connected: false } } })
      };
      let first = null;
      for (const notch of lying || viewport.height > 600 ? [false, true] : [false]) {
        if (notch) { await g.page.reload(); await g.notch(viewport); }      // and away from the table of the online game
        first = null;
        for (const moment in moments) {
          if (notch && moment === 'landing') continue;
          await moments[moment]();
          const where = moment + (notch ? ', with a notch' : '');
          assert.deepEqual(await g.flaws(notch ? edges : {}), [], where);
          assert.deepEqual(await g.clashes(), [], where);
          if (moment === 'game over') continue;       // other buttons stand there now
          const now = [await g.box('[data-do=roll]'), await g.box('[data-do=end]')].flatMap(({ x, y, width, height }) => [x, y, width, height]);
          assert.ok(now[3] >= 46 && now[7] >= 46, where + ': the turn buttons are large');
          assert.deepEqual(now, first = first || now, where + ': the turn buttons stay');
        }
      }
      if (size === '375x553') assert.ok((await g.box('.board-panel')).height >= 295);
    });
  }

  /* What a player in a seat of their own sees: all seven, their points and how many cards they hold. */
  for (const size of [...SMALL, '1024x768', '1280x650', '1280x720', '1440x900', '1920x1080']) {
    const touch = SMALL.includes(size), [width, height] = size.split('x').map(Number);
    check(`${size}: seven at the table`, touch ? finger(size) : { viewport: { width, height } }, async g => {
      const people = ['Þórður Ægisson', 'Zoë', 'WWWWWWWWWWWWWW', 'Dimitri', 'Briar', 'Finch', 'Lark'].map((name, i) => ({ name, human: i < 4 }));
      await g.page.evaluate(() => { IT.Clock.info = () => ({ seat: IT.game.seat, left: 8400, total: 60000 }); });
      for (const moment of ['alone', 'online', 'a raider']) {
        if (moment === 'online') await sit(g, seven({}, people), 1, { who: { 2: { connected: false }, 3: { away: true } } });
        else await g.stage(seven(moment === 'alone' ? {} : { phase: 'raider', resumePhase: 'main' }));
        if (touch) assert.deepEqual(await g.flaws(), [], moment);
        assert.deepEqual(await g.clashes(), [], moment);
        const all = await g.page.evaluate(() => [...document.querySelectorAll('.plaque')].map(p => {
          const { left, right, top, bottom } = p.getBoundingClientRect(), shows = q => [...p.querySelectorAll(q)].some(n => n.checkVisibility({ visibilityProperty: true }) && n.getBoundingClientRect().width > 4);
          const there = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          return left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight && p.contains(there) && shows('.plaque-name > span') && shows('.plaque-points') && shows('.plaque-stats li, .mark');
        }));
        assert.deepEqual(all, Array(7).fill(true), moment);
        const clock = await g.page.evaluate(() => [...document.querySelectorAll('.game-screen .turn-clock')].filter(n => n.getBoundingClientRect().width > 20 && !n.closest('.turn-pill') === (innerWidth < 1000 || innerHeight <= 520)).map(words));
        assert.deepEqual(clock, ['0:09'], moment);
        assert.deepEqual(await g.page.evaluate(() => {
          const at = q => [...document.querySelectorAll(q)].map(n => n.getBoundingClientRect()), pill = at('.turn-pill')[0], inside = at('.turn-pill .turn-clock')[0];
          const over = at('.plaque').some(p => at('.ba-tile').some(t => Math.min(p.right, t.right) - Math.max(p.left, t.left) > 12 && Math.min(p.bottom, t.bottom) - Math.max(p.top, t.top) > 12));
          return [pill.width > 20 && inside.right > pill.right, over];
        }), [false, false], `${moment}: the clock is whole, and no player lies on the island`);
      }
    });
  }

  check('a turn timer ticks by itself, turns gold, and is heard once', {}, async g => {
    const time = info => g.page.evaluate(info => { IT.Clock.info = () => info; }, info), shown = () => g.texts('.turn-pill .turn-clock');
    const gold = () => g.page.evaluate(() => !!document.querySelector('.turn-pill .turn-clock.short')), beat = () => g.page.waitForTimeout(700);
    await g.stage(scene([PLENTY]));
    assert.deepEqual(await shown(), [], 'no timer, no clock');
    await time({ seat: 0, left: 61000, total: 90000 });
    await beat();
    assert.deepEqual([await shown(), await gold()], [['1:01'], false]);
    await g.said();
    for (const [left, text] of [[9800, '0:10'], [8100, '0:09'], [1500, '0:02']]) {
      await time({ seat: 0, left, total: 90000 });
      await beat();
      assert.deepEqual([await shown(), await gold()], [[text], true]);
    }
    assert.deepEqual(await g.said(), ['Ten seconds left.'], 'once is enough');

    // The trade dialog covers it, so it has one as well.
    await g.press('trade');
    assert.equal(await g.text('.dialog-head .turn-clock'), '0:02');
    assert.equal(await g.text('.dialog-head [role="status"]'), 'Ten seconds left.');
    await g.press('close');
    await time({ seat: 2, left: 5000, total: 90000 });
    await beat();
    assert.deepEqual([await shown(), await g.said()], [['0:05'], []], 'the time of somebody else is nothing to announce');
    await g.page.hover('.turn-pill .turn-clock');
    assert.equal(await g.tip(), 'The time that Tansy has left');
    await time(null);
    await beat();
    assert.deepEqual(await shown(), []);
  });

  check('the goal of this game stands wherever a goal is named', {}, async g => {
    await g.stage(seven());
    assert.deepEqual([await g.text('#goal'), (await g.text('.vp')).replace(/\s/g, '')], ['First to 15 points wins the island', '2/15points']);
    await g.page.evaluate(() => IT.Dialogs.open('rules'));
    assert.match(await g.text('#rules-win + p'), /15 points on your own turn/);
    for (const text of [/Two to seven can play/, /Massive91 tiles6 or 7 players/, /0, Scarce.*100, Crazy/, /Sheep2 sheep1 of your choice/, /Shipwreck Traders/, /turn timer/]) assert.match(await g.text('.rules'), text);
    await g.key('Escape');
    await g.page.evaluate(() => IT.Dialogs.open('menu'));
    assert.match(await g.text('.menu p'), /first to reach 15 points/);
  });

  for (const size of ['390x664', '667x375']) {
    check(`${size}: a turn by finger, from the landing to the end of the turn`, finger(size), async g => {
      const sheet = async title => assert.equal(await g.title(), title);
      await g.place('vertex', 18);
      await g.page.waitForTimeout(400);
      await g.place('edge', path(18, 9));
      assert.equal((await g.state()).roads[path(18, 9)], 0);

      const s = scene([{ ...PLENTY, timber: 7 }, { ore: 2 }], { phase: 'roll' });
      s.players[0].cards = [{ type: 'surge', turn: 1 }, { type: 'guard', turn: 1 }];
      await g.stage(s);
      await g.rig(1, 3);
      await g.page.tap('[data-do=roll]');
      assert.equal((await g.state()).phase, 'main');
      // Build a road from the sheet: it makes way for the map.
      await g.page.tap('.tab[data-do=build]');
      await sheet('Build');
      await g.page.tap('dialog [data-do=road]');
      await sheet(null);
      await g.place('edge', path(9, 8));
      assert.equal((await g.state()).roads[path(9, 8)], 0);
      // The card is bought in the sheet, which says what it was.
      await g.stage(t => { t.deck.push('cache'); });
      await g.page.tap('.tab[data-do=build]');
      await g.page.tap('dialog [data-do=card]');
      await sheet('Build');
      assert.match(await g.text('.drawn'), /You drew Hidden Cache/);
      await g.page.tap('dialog [data-do=close]');
      // Trade with the market.
      await g.page.tap('.tab[data-do=trade]');
      const before = (await g.state()).players[0].hand.ore;
      await g.pick('give', 'timber');
      await g.pick('take', 'ore');
      await g.press('market');
      assert.equal((await g.state()).players[0].hand.ore, before + 1);
      if (await g.title()) await g.press('close');
      // Play a card.
      await g.page.tap('.tab[data-do=cards]');
      await sheet('Your cards');
      await g.page.tap('dialog [data-do="play:guard"]');
      assert.ok((await g.state()).players[0].guardUntil > 9);
      await sheet(null);
      await g.page.tap('[data-do=end]');
      await g.until(t => t.turn > 9);
    });
  }

  check('every sheet says what it should, keeps up with the game, and closes', finger('390x664'), async g => {
    const s = scene([{ timber: 9, ore: 1 }, { ore: 2 }], { phase: 'roll', longestRoad: { player: 1, length: 6 } });
    s.players[0].cards = [{ type: 'scout', turn: 1 }, { type: 'cache', turn: 1 }];
    await g.stage(s);
    const open = async (q, title) => { await g.page.tap(q); assert.equal(await g.title(), title); };
    const inside = () => g.text('dialog'), shut = async () => { await g.page.tap('dialog [data-do=close]'); assert.equal(await g.title(), null); };

    await open('.tab[data-do=build]', 'Build');
    assert.match(await inside(), /Roll the dice/);
    assert.match(await inside(), /Road 13 left.*Outpost 3 left.*Haven 4 left.*Development card/);
    const change = (phase, hand) => g.page.evaluate(([phase, hand]) => {
      IT.game.state.phase = phase;
      Object.assign(IT.game.state.players[0].hand, hand);
      IT.UI.update([]);
    }, [phase, hand]);
    await change('main', { clay: 1 });
    assert.equal(await g.page.getAttribute('dialog [data-do=road]', 'aria-disabled'), null, 'it is possible while the sheet is open');
    assert.match(await g.text('dialog .offer:nth-child(3)'), /You need 2 more grain and 2 more ore/);
    await shut();

    await open('.tab[data-do=cards]', 'Your cards');
    assert.match(await inside(), /Scout.*Move the raider.*Hidden Cache.*Worth 1 victory point/);
    await shut();

    await open('.cover[data-do=hand]', 'Your hand');
    assert.match(await inside(), /11 cards\. If a 7 is rolled now, you lose 5 of them/);
    assert.match(await inside(), /The market takes 4 for 1/);
    assert.match(await inside(), /Longest road.*Mako/);
    await change('main', { timber: 0, ore: 0, clay: 0, grain: 2 });
    assert.match(await inside(), /2 cards\. With more than/);
    await shut();

    await open('.plaque:nth-child(2) [data-do=players]', 'Players');
    assert.match(await inside(), /First to 10 points wins.*You.*Mako.*the longest road.*Tansy.*Sable/);
    await shut();

    await g.stage(scene([PLENTY], { phase: 'roll' }));
    await g.rig(1, 3);
    await g.press('roll');
    await open('.tab[data-do=log]', 'Game log');
    assert.match(await inside(), /Round 3.*You rolled 4/);
    await shut();

    await open('.topbar [data-do=more]', 'More');
    for (const q of ['pause', 'new', 'restart', 'rules', 'settings', 'online']) assert.ok(await g.page.isVisible(`dialog [data-do="go:${q}"]`), q);
    await g.page.locator('dialog input[name=master]').evaluate(n => { n.value = 30; n.dispatchEvent(new Event('change', { bubbles: true })); });
    await g.page.tap('dialog label:has([name=sound])');
    assert.deepEqual(await g.page.evaluate(() => [IT.Audio.getSettings().master, IT.game.settings.sound]), [0.3, true]);
    await g.page.tap('dialog [data-do="go:pause"]');
    assert.deepEqual([await g.title(), await g.page.evaluate(() => IT.game.paused)], [null, true]);
    assert.equal(await g.text('.topbar [data-do=more]'), 'More');
  });

  check('a finger that rests on a button reads its tooltip and presses nothing', finger('390x664'), async g => {
    await g.stage(scene([PLENTY], { phase: 'roll' }));
    await g.hold('[data-do=roll]', 700);
    assert.ok(await g.tip());
    assert.equal((await g.state()).phase, 'roll');
    await g.hold('[data-do=roll]', 60);
    assert.equal((await g.state()).phase, 'main');
    // A grey button that is tapped says why, unless that was the second half of a double tap.
    await g.page.waitForTimeout(600);
    await g.hold('[data-do=roll]', 60);
    assert.deepEqual(await g.texts('.toast'), ['You have already rolled this turn.']);
    // News can be read, whatever their kind: no colour from a sheet gets in.
    const ink = await g.page.evaluate(() => ['', 'good', 'bad'].map(kind => { IT.UI.toast('News', kind); return getComputedStyle(document.querySelector('.toast:last-child')).color; }));
    assert.equal(new Set(ink).size, 1, ink.join());
  });

  check('turning the phone keeps the game, the open sheet and the focus', finger('390x844'), async g => {
    await g.stage(scene([PLENTY]));
    await g.press('build');
    await g.focusOn('dialog [data-do=card]');
    const before = await g.state();
    await g.page.setViewportSize({ width: 844, height: 390 });
    assert.deepEqual([await g.title(), await g.focus()], ['Build', 'card']);
    assert.deepEqual(await g.state(), before);
    await g.press('close');
    await g.focusOn('[data-do=end]');
    await g.press('road');
    const spots = await g.offered();
    await g.page.setViewportSize({ width: 390, height: 844 });
    assert.deepEqual(await g.offered(), spots, 'the map still waits for a place');
    // To a desktop and back: players, words and news find their places.
    await g.page.setViewportSize({ width: 1280, height: 720 });
    assert.deepEqual(await g.state(), before);
    assert.ok(await g.page.isVisible('.vp'));
    await g.page.setViewportSize({ width: 390, height: 844 });
    assert.deepEqual([await g.state(), await g.flaws()], [before, []]);
  });

  /* ---- Online ---- */

  check('online you may sit in any seat, and the screen is yours all the same', {}, async g => {
    const s = scene([{ timber: 1 }, { grain: 2 }, PLENTY, { ore: 1 }], { seats: seats(), current: 2, phase: 'roll', raider: 9 });
    s.players[0].cards = [{ type: 'cache', turn: 1 }];
    await sit(g, s, 2);
    await g.state();                  // compares hand, points, plaques and map with the state, seen from seat 2
    assert.deepEqual(await names(g), ['Ayla', 'Ben', 'You', 'Dimitri']);
    assert.equal(await g.text('#turn-pill'), 'Your turn, round 3');
    assert.equal(await g.page.evaluate(() => document.querySelector('.seat').style.getPropertyValue('--pc') === IT.SEATS[2].color), true);
    await g.said();

    const total = safeRoll(s);
    await g.press('roll');
    assert.deepEqual(await sent(g), ['roll']);
    await hear(g, s, 2, { type: 'roll', player: 2 });
    await g.state();
    assert.equal(await g.text('.rolled'), `You rolled ${total}`);
    assert.match((await g.said())[0], new RegExp(`^You rolled ${total}\\.`));
    await g.press('road');
    assert.deepEqual(await g.offered(), S.roadSpots(s, 2).sort((a, b) => a - b));
    await g.key('Escape');

    // Somebody else's turn. What is a secret stays one.
    await hear(g, s, 2, { type: 'endTurn', player: 2 });
    assert.equal(await g.text('#turn-pill'), 'Dimitri’s turn, round 3');
    assert.equal(await g.text('.rolled'), `You rolled ${total}`, 'the dice still show what you rolled');
    assert.match(await g.why('roll'), /^It is Dimitri’s turn/);
    Object.assign(s, { current: 0, phase: 'steal', resumePhase: 'main', stealFrom: [1] });
    s.raider = 1;
    await g.said();
    await hear(g, s, 2, { type: 'steal', player: 0, target: 1 });
    await g.state();
    const words = (await g.said()).join(' ') + (await g.read()).join(' ');
    assert.match(words, /Ayla took a card from Ben/);
    assert.doesNotMatch(words, /took 1 grain|Hidden Cache\./);
  });

  for (const [where, options] of [['a phone', PHONE], ['a tablet', TABLET], ['a laptop', { viewport: { width: 1440, height: 900 } }]]) {
    check(`online, names of every kind fit on ${where}`, options, async g => {
      const wide = ['WWWWWWWWWWWWWW', 'Þórður Ægisson', 'Zoë', '<b>Ann</b>&amp;'];
      for (const current of [0, 2]) {
        const s = scene(Array(3).fill({ ore: 6, grain: 6 }), { seats: seats(wide), phase: 'roll', current, turn: 99, network: { player: 0, links: 5 }, longestRoad: { player: 1, length: 12 } });
        s.players[3].guardUntil = 200;
        const total = safeRoll(s);
        IT.Rules.perform(s, { type: 'roll', player: current });
        await sit(g, s, 2, { who: { 1: { connected: false } } });
        assert.deepEqual(await names(g), [wide[0], wide[1], 'You', wide[3]], 'a name is never markup');
        assert.equal(await g.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        const out = await g.page.evaluate(() => [...document.querySelectorAll('.plaque > *, .plaque .marks, .turn-pill, .rolled, .hand-size, .stat, .dash-title > *')].filter(node => {
          const at = node.getBoundingClientRect(), box = node.closest('.plaque, .dash-turn, .dash-body, .board-panel, .game-screen').getBoundingClientRect();
          return at.width && (at.left < box.left - 1 || at.right > box.right + 1);
        }).map(node => node.className + ': ' + node.textContent.trim().slice(0, 60)));
        assert.deepEqual(out, [], 'nothing sticks out of its box');
        assert.deepEqual(await g.clashes(), []);
        assert.match(await g.page.evaluate(() => document.querySelector('.rolled').innerText), new RegExp(` rolled ${total}$`));
      }
      assert.equal(await g.page.evaluate(() => document.querySelector('.plaque-name').dataset.tip), wide[0]);
    });
  }

  check('online, a move that is on its way counts once, and comes back if the host says no', {}, async g => {
    const s = scene([{}, {}, PLENTY], { seats: seats(), current: 2, phase: 'raider', resumePhase: 'main', raider: 9 });
    await sit(g, s, 2);
    assert.equal((await g.offered()).length, 18);
    await g.place('hex', 4);
    assert.deepEqual(await g.offered(), [], 'the places go out');
    await g.place('hex', 5);
    assert.deepEqual(await sent(g), ['moveRaider']);
    // Meanwhile other people's news arrive. The answer is still to come.
    await g.page.evaluate(() => IT.game.receive(IT.game.state, [], null, false));
    assert.deepEqual(await g.offered(), []);
    // No: everything is as before. Yes: the board follows.
    await g.page.evaluate(() => { room.pending = false; IT.UI.toast('The host says no.', 'bad'); IT.UI.update([]); });
    assert.equal((await g.offered()).length, 18);
    await g.place('hex', 10);
    await hear(g, s, 2, { type: 'moveRaider', player: 2, hex: 10 });
    assert.equal((await g.state()).raider, 10);
  });

  check('online, whoever cannot play is told why, and what to do about it', {}, async g => {
    const s = scene([{}, {}, PLENTY], { seats: seats(), current: 2 });
    const veil = async () => [await g.text('#veil h2'), await g.text('#veil .btn').catch(() => '')];
    await sit(g, s, 2, { paused: true });
    assert.deepEqual(await veil(), ['Ayla has paused the game', '']);
    assert.match(await g.why('end'), /^The game is paused/);
    assert.match(await g.why('pause'), /^Only Ayla, the host, can pause/);
    await sit(g, s, 2, { status: 'reconnecting' });
    assert.deepEqual(await veil(), ['Reconnecting…', 'Open the room']);
    assert.match(await g.why('end'), /^The connection is gone/);
    await sit(g, s, 2, { who: { 2: { away: true } } });
    if (await g.title()) await g.key('Escape');
    assert.deepEqual(await veil(), ['The computer plays for you', 'Take my seat back']);
    await g.press('back');
    assert.deepEqual(await sent(g), ['back']);
    await sit(g, s, 2);
    assert.equal(await g.page.isVisible('#veil'), false);

    // A guest cannot do what would concern everyone, and may still do the rest.
    for (const [command, what] of [['new', 'start another game'], ['restart', 'restart this game'], ['pause', 'pause this game']]) {
      assert.equal(await g.why(command), `Only Ayla, the host, can ${what}.`);
      await g.poke(command);
      assert.equal(await g.title(), null);
      assert.ok((await g.texts('#toasts .toast')).includes(`Only Ayla, the host, can ${what}.`));
    }
    assert.equal(await g.why('settings'), null);
    assert.equal(await g.page.getAttribute('[data-do=online]', 'aria-label'), 'Room K7M2Q, 3 players here');
  });

  check('online, everyone sees who is being waited for and who is gone', {}, async g => {
    const s = scene([{ ore: 1 }, { ore: 1 }, PLENTY, { ore: 1 }], { seats: seats(), current: 2 });
    const thinking = () => g.page.evaluate(() => [...document.querySelectorAll('.is-thinking .plaque-name > span:first-child')].map(words));
    await sit(g, s, 2, { who: { 0: { connected: false }, 1: { away: true } } });
    assert.deepEqual(await g.texts('.plaque .mark'), ['Their line has dropped. They may be back in a moment', 'Away. The computer plays for them', 'Computer player']);
    await hear(g, s, 2, { type: 'proposeTrade', player: 2, give: { timber: 1 }, get: { ore: 1 }, to: [0, 1, 3] });
    assert.deepEqual(await thinking(), ['Ayla', 'Ben', 'Dimitri']);
    await hear(g, s, 2, { type: 'replyTrade', player: 0, accept: false });
    assert.equal(await g.page.textContent('#prompt-title'), 'Ben and Dimitri are thinking it over');
    assert.deepEqual(await thinking(), ['Ben', 'Dimitri']);
    await hear(g, s, 2, { type: 'replyTrade', player: 1, accept: false });
    await hear(g, s, 2, { type: 'replyTrade', player: 3, accept: true });
    assert.deepEqual(await thinking(), []);
  });

  check('single keys can be switched off', {}, async g => {
    await g.stage(scene([PLENTY], { phase: 'roll' }));
    await g.hover('roll');
    assert.match(await g.tip(), /\(R\)$/);
    await g.page.evaluate(() => { IT.game.settings.keys = false; IT.UI.update([]); });
    await g.keys('r', 'p');
    assert.equal((await g.state()).phase, 'roll');
    await g.hover('end');
    assert.doesNotMatch(await g.tip(), /\(E\)/);
  });
});

after(async () => { const b = await browser; if (b.close) await b.close(); });
