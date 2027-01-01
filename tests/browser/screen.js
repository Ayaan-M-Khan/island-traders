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
const { IT, launch, open, path, deal, scene } = require('./page.js');

const { State: S } = IT;
const browser = launch();

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true };
const PLENTY = { timber: 3, grain: 3, clay: 3, ore: 3, sheep: 3 };
const myTurn = s => s.current === 0 && s.phase === 'roll';

/* One subject is one test, in a window of its own. The console has to stay empty. */
function check(name, options, play) {
  it(name, { timeout: 60000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    try { await play(Object.assign(g, tools(g))); } finally { await g.close(); }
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
const names = g => g.texts('.plaque-name > span:first-child');
const sent = g => g.page.evaluate(() => sent);

/* ---- The tests --------------------------------------------------------------------------------------- */

describe('The game screen', { concurrency: 4 }, () => {
  check('a held key or a double press counts once, and free roads are not lost by accident', {}, async g => {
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
    assert.equal(await g.title(), 'Start a new game?', 'the second click does not close it again');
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
    for (let i = 0; i < 30; i++) { await g.keys('Tab'); stops.push(await g.focus()); }
    assert.equal(stops.filter(at => at === 'Road spot').length, 1);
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

  check('a finger opens tooltips too, but not on buttons', PHONE, async g => {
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

  check('on a phone, what you need next is in sight, and the bar hides nothing', PHONE, async g => {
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
    await g.page.evaluate(() => scrollTo(0, 9999));
    for (const q of ['.turn-bar [data-do=roll]', '.turn-bar [data-do=end]']) assert.ok(await g.inSight(q), q);
    await g.press('road');
    const bar = await g.box('.turn-bar');
    for (const { y } of await g.page.evaluate(() => [...document.querySelectorAll('.pick')].map(p => p.getBoundingClientRect().toJSON()))) {
      assert.ok(y > 0 && y < bar.y - 20, 'every path is in sight');
    }
    await g.keys('Escape');
    // All round the page with the Tab key. Nothing it stops at lies under the bar.
    for (let i = 0; i < 24; i++) {
      await g.keys('Tab');
      const hidden = await g.page.evaluate(() => {
        const a = document.activeElement, at = a.getBoundingClientRect(), bar = document.querySelector('.turn-bar');
        return !bar.contains(a) && a !== document.body && (at.bottom > bar.getBoundingClientRect().top + 1 || at.top < 0) ? a.outerHTML.slice(0, 120) : '';
      });
      assert.equal(hidden, '');
    }
  });

  /* Every size on its own: the page is no longer than the window where it should not be, and the two
   * buttons that are pressed every turn stay where they are, whatever happens around them. */
  for (const [name, options, fits] of [
    ['a laptop', { viewport: { width: 1440, height: 900 } }, true],
    ['a small laptop', { viewport: { width: 1280, height: 720 } }, true],
    ['a low window', { viewport: { width: 1280, height: 650 } }, true],
    ['a tablet on its side', { viewport: { width: 1024, height: 768 } }, true],
    ['a tablet', TABLET, false],
    ['a phone', PHONE, false]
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
        await g.page.evaluate(() => scrollTo(0, 0));
        const roll = await g.box('[data-do=roll]'), end = await g.box('[data-do=end]'), now = [roll.y, end.y, end.x];
        first = first || now;
        assert.ok(now.every((at, i) => Math.abs(at - first[i]) < 1), `${moment}: ${now}, not ${first}`);
        if (fits) {
          assert.ok(await g.inSight('[data-do=roll]') && await g.inSight('[data-do=end]'), moment);
          assert.deepEqual(await g.page.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.scrollWidth]), [options.viewport.height, options.viewport.width], moment);
        }
        const cut = await g.page.evaluate(() => [...document.querySelectorAll('.stat, .dash-title, .hand-size, .build-name, .plaque, .plaque-stats, .turn-row .btn, .dash-head, .tools .btn')]
          .filter(n => n.checkVisibility() && n.scrollWidth > n.clientWidth + 1).map(n => n.className + ': ' + n.textContent.trim().slice(0, 50)));
        assert.deepEqual(cut, [], moment);
        assert.deepEqual(await g.clashes(), [], moment);
      }
    });
  }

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
          const at = node.getBoundingClientRect(), box = node.closest('.plaque, .dash-turn, .dash-body, .board-panel').getBoundingClientRect();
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
