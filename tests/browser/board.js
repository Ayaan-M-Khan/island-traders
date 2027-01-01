/* board.js: the map under fingers, the mouse, the wheel and the keys: looking closer, moving about, and
 * choosing places on it.
 *
 *   node --test tests/browser/board.js
 *
 * Fingers are real touches, sent through the browser's own wire. Where something ought to be on the screen
 * is always read off the map itself, with getScreenCTM().
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { IT, launch, open, path, scene } = require('./page.js');

const { topo } = IT.Board;
const browser = launch();

const PHONE = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };
const LYING = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const PLENTY = { timber: 3, grain: 3, clay: 3, ore: 3, sheep: 3 };
const RAID = { phase: 'raider', resumePhase: 'main' };
const AROUND = [[12, 0], [0, 12], [-12, 0], [0, -12], [8.4, 8.4], [-8.4, -8.4]];
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const pause = ms => new Promise(done => setTimeout(done, ms));

function check(name, options, play) {
  it(name, { timeout: 150000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    try { await play(Object.assign(g, await tools(g))); } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}

async function tools({ page, press }) {
  const wire = await page.context().newCDPSession(page);
  const touch = (type, points) => wire.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  const g = {
    /* Fingers go from one list of points to another and are lifted, unless they are to stay. */
    async fingers(from, to, { steps = 8, stay = false } = {}) {
      await touch('touchStart', from);
      for (let i = 1; i <= steps; i++) await touch('touchMove', from.map((p, n) => ({ x: p.x + (to[n].x - p.x) * i / steps, y: p.y + (to[n].y - p.y) * i / steps })));
      if (!stay) await touch('touchEnd', []);
    },
    touch,
    /* Two taps on one spot, 90 ms apart by the clock of the browser. */
    async twice(p) {
      const now = Date.now() / 1000;
      for (const late of [0, .09]) {
        await wire.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p], timestamp: now + late });
        await wire.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: now + late + .03 });
      }
    },
    tapAt: p => page.touchscreen.tap(p.x, p.y),
    zoom: () => page.evaluate(() => 612 / document.querySelector('#board-map').viewBox.baseVal.width),
    /* What lies under this spot of the window, in units of the map, and back. */
    under: p => page.evaluate(({ x, y }) => { const q = new DOMPoint(x, y).matrixTransform(document.querySelector('#board-map').getScreenCTM().inverse()); return { x: q.x, y: q.y }; }, p),
    spot: p => page.evaluate(({ x, y }) => { const q = new DOMPoint(x, y).matrixTransform(document.querySelector('#board-map').getScreenCTM()); return { x: q.x, y: q.y }; }, { x: p.x, y: p.y }),
    /* The place that a finger has aimed at, or null. */
    aimed: () => page.evaluate(() => {
      const node = document.querySelector('.pick.is-aimed');
      if (!node) return null;
      return places()[document.querySelector('#board-map').dataset.picks].find(p => apart(p, spot(node)) < 2).id;
    }),
    box: q => page.evaluate(q => { const { left, right, top, bottom } = document.querySelector(q).getBoundingClientRect(); return { left, right, top, bottom }; }, q),
    bar: () => page.isVisible('.aim'),
    rest: () => page.waitForFunction(() => !document.querySelector('.is-moving')),
    /* The middle of what nothing lies over. */
    async centre() { const { left, right, top, bottom } = await g.free(); return { x: (left + right) / 2, y: (top + bottom) / 2 }; },
    free: () => page.evaluate(() => {
      const map = document.querySelector('.board-panel').getBoundingClientRect(), free = { left: map.left, right: map.right, top: map.top, bottom: map.bottom };
      for (const q of ['.plaques', '.log-strip', '.turn-pill', '.prompt']) {
        const node = document.querySelector(q);
        if (!node || !node.checkVisibility() || getComputedStyle(node).clipPath !== 'none') continue;
        const r = node.getBoundingClientRect();
        if (r.right <= free.left || r.left >= free.right || r.bottom <= free.top || r.top >= free.bottom) continue;
        if (r.height > 100) free.left = r.right;
        else if (r.top > (map.top + map.bottom) / 2) free.bottom = r.top;
        else free.top = r.bottom;
      }
      return free;
    }),
    /* Bring a place there, with one finger, as often as it takes. */
    async bring(place) {
      const centre = await g.centre();
      for (let i = 0; i < 24; i++) {
        const at = await g.spot(place), dx = centre.x - at.x, dy = centre.y - at.y, far = Math.hypot(dx, dy), part = Math.min(1, 90 / far);
        if (far < 3) return centre;
        // So little may be a finger that slips. Two of them mean it.
        if (far < 14) await g.fingers([-25, 25].map(n => ({ x: centre.x + n, y: centre.y })), [-25, 25].map(n => ({ x: centre.x + n + dx, y: centre.y + dy })));
        else await g.fingers([{ x: centre.x - dx * part / 2, y: centre.y - dy * part / 2 }], [{ x: centre.x + dx * part / 2, y: centre.y + dy * part / 2 }], { steps: 10 });
        await g.rest();
      }
      assert.fail(`the place ${place.id} cannot be brought to the middle`);
    }
  };
  /* Take the aim back. Where the last tap or the next one is near that button, a player this quick would
   * only have tapped twice. */
  g.takeBack = async finger => {
    const at = await g.box('[data-do="aim:no"]'), near = finger && apart(finger, middle({ x: at.left, y: at.top }, { x: at.right, y: at.bottom })) < 130;
    if (near) await pause(370);
    await press('aim:no');
    if (near) await pause(370);
  };
  /* Tap beside one place after the other, and then again on the next side. The aim has to go along. Where two
   * of them are less than 24 pixels apart, a tap goes as far as the middle between them, or it would mean the other. */
  g.sweep = async (places, all, when) => {
    let last = { x: 0, y: 0 };
    for (const [dx, dy] of AROUND) {
      for (const place of places) {
        if (places.length === 1 && await g.aimed() !== null) await g.takeBack(await g.spot(place));
        let at = await g.spot(place);
        // The bar lies over some places, and the map that made room for it has moved others under the players.
        const covered = await page.evaluate(({ x, y }) => [0, -13].some(up => {
          const top = document.elementFromPoint(x, y + up);
          return !top || !!top.closest('.aim, .plaques, .topbar');
        }), at);
        if (covered || (await g.bar() && at.y > (await g.box('.aim')).top - 20)) { await g.takeBack(at); at = await g.spot(place); }
        const nextTo = all.filter(p => p !== place).map(p => apart(p, place)), pixels = await page.evaluate(() => document.querySelector('#board-map').getScreenCTM().a);
        const near = Math.min(1, Math.min(...nextTo) * pixels * .45 / 12);
        const finger = { x: at.x + dx * near, y: at.y + dy * near };
        if (apart(finger, last) < 26) await pause(370);      // two taps, not a double one
        last = finger;
        await g.tapAt(finger);
        assert.equal(await g.aimed(), place.id, `${when}, ${dx}, ${dy} beside ${place.id}`);
      }
    }
  };
  return g;
}

const spots = { vertex: topo.vertices, hex: topo.hexes, edge: topo.edges.map(e => ({ id: e.id, ...middle(topo.vertices[e.a], topo.vertices[e.b]) })) };

describe('The map', { concurrency: 2 }, () => {
  /* ---- Looking closer ---- */

  check('two fingers zoom around the point between them, and take it along', PHONE, async g => {
    const c = await g.centre(), from = [{ x: c.x - 40, y: c.y }, { x: c.x + 40, y: c.y }], point = await g.under(c);
    const to = [{ x: c.x - 70, y: c.y + 30 }, { x: c.x + 110, y: c.y + 30 }];
    await g.fingers(from, to, { steps: 12 });
    await g.rest();
    assert.ok(Math.abs(await g.zoom() - 2.25) < .03, `zoom ${await g.zoom()}`);
    assert.ok(apart(await g.spot(point), middle(...to)) < 2);
    // A finger more or less moves nothing.
    const before = await g.under(c), a = { x: c.x - 30, y: c.y }, b = { x: c.x + 60, y: c.y + 20 };
    await g.fingers([a, b], [a, b], { steps: 1, stay: true });
    await g.touch('touchEnd', [b]);
    await g.touch('touchStart', [a, b]);
    await g.touch('touchEnd', []);
    await g.rest();
    assert.ok(apart(await g.under(c), before) < .5);
    // Together again, and much further than there is anything to see.
    await g.fingers([{ x: c.x - 90, y: c.y }, { x: c.x + 90, y: c.y }], [{ x: c.x - 10, y: c.y }, { x: c.x + 10, y: c.y }]);
    await g.rest();
    assert.equal(await g.page.getAttribute('#board-map', 'viewBox'), '-306 -282 612 564');
    await g.fingers([{ x: c.x - 15, y: c.y }, { x: c.x + 15, y: c.y }], [{ x: c.x - 170, y: c.y }, { x: c.x + 170, y: c.y }]);
    await g.rest();
    assert.ok(Math.abs(await g.zoom() - 4) < .01);
    assert.equal(await g.page.evaluate(() => visualViewport.scale), 1, 'the page itself does not zoom');
    assert.equal(await g.page.evaluate(() => scrollY), 0, 'or scroll');
    assert.equal(await g.bar(), false, 'and nothing was chosen');
  });

  check('one finger moves the map, every corner can be in the middle, and the island is never lost', PHONE, async g => {
    const c = await g.centre();
    await g.fingers([c], [{ x: c.x + 80, y: c.y }]);
    assert.equal(await g.zoom(), 1);
    assert.ok(Math.abs((await g.under(c)).x) < .1, 'the whole island stays where it is');
    await g.press('zoom:in');
    await g.press('zoom:in');
    const from = { x: c.x + 50, y: c.y }, to = { x: c.x - 60, y: c.y - 70 }, point = await g.under(from);
    await g.fingers([from], [to], { steps: 24 });
    await g.rest();
    assert.ok(apart(await g.spot(point), to) < 2, 'what was under the finger still is');
    for (const way of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]]) {
      for (let i = 0; i < 7; i++) await g.fingers([{ x: c.x - 70 * way[0], y: c.y - 70 * way[1] }], [{ x: c.x + 70 * way[0], y: c.y + 70 * way[1] }], { steps: 3 });
      await g.rest();
      const at = await g.under(c);
      assert.ok(Math.min(...topo.hexes.map(h => apart(h, at))) < 80, `there is a tile or its beach in the middle, not ${at.x}, ${at.y}`);
    }
    for (const v of topo.vertices.filter(v => v.hexes.length === 1).filter((_, i) => i % 2)) await g.bring(v);
    assert.equal(await g.aimed(), null);
  });

  check('the map glides on after a flick, and stops under a finger', { ...PHONE, reducedMotion: 'no-preference' }, async g => {
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.rest();
    const c = await g.centre();
    const flick = async () => {
      await g.touch('touchStart', [{ x: c.x + 70, y: c.y }]);
      for (let i = 1; i <= 6; i++) await Promise.all([g.touch('touchMove', [{ x: c.x + 70 - i * 20, y: c.y }]), pause(16)]);
      const before = await g.page.evaluate(() => document.querySelector('.ba-island').getBoundingClientRect().x);
      await g.touch('touchEnd', []);
      return before;
    };
    const before = await flick();
    await g.rest();
    assert.ok(before - (await g.page.evaluate(() => document.querySelector('.ba-island').getBoundingClientRect().x)) > 15);
    await flick();
    await g.tapAt(c);
    await g.rest();
    assert.equal(await g.bar(), false, 'that tap only stopped the map');
  });

  check('buttons, keys, wheel and mouse', {}, async g => {
    assert.equal(await g.page.isVisible('[data-do="zoom:all"]'), false);
    await g.key('+');
    assert.ok(Math.abs(await g.zoom() - 1.587) < .01);
    await g.press('zoom:in');
    await g.press('zoom:in');
    assert.ok(Math.abs(await g.zoom() - 4) < .01);
    assert.equal(await g.page.getAttribute('[data-do="zoom:in"]', 'aria-disabled'), 'true');
    await g.key('-');
    assert.ok(Math.abs(await g.zoom() - 2.52) < .01);
    await g.press('zoom:all');
    assert.equal(await g.zoom(), 1);
    await g.page.evaluate(() => { IT.game.settings.keys = false; IT.UI.update([]); });
    await g.key('+');
    assert.equal(await g.zoom(), 1);
    // The wheel keeps the point under the pointer.
    const at = { x: 620, y: 300 }, point = await g.under(at);
    await g.page.mouse.move(at.x, at.y);
    await g.page.mouse.wheel(0, -100);
    await g.page.waitForFunction(() => document.querySelector('#board-map').viewBox.baseVal.width < 500);
    await g.rest();
    assert.ok(apart(await g.spot(point), at) < 1);
    await g.page.keyboard.down('Control');
    for (let i = 0; i < 6; i++) await g.page.mouse.wheel(0, -8);
    await g.page.keyboard.up('Control');
    await g.page.waitForFunction(() => document.querySelector('#board-map').viewBox.baseVal.width < 320);
    await g.rest();
    assert.ok(apart(await g.spot(point), at) < 1);
    // A drag from a place moves the map and chooses nothing. A click does.
    const [id] = await g.offered(), corner = topo.vertices.map(v => v).sort((a, b) => apart(a, point) - apart(b, point))[0];
    assert.notEqual(id, undefined);
    const from = await g.spot(corner);
    await g.page.mouse.move(from.x, from.y);
    await g.page.mouse.down();
    await g.page.mouse.move(from.x - 50, from.y + 30, { steps: 5 });
    await g.page.mouse.up();
    await g.rest();
    assert.ok(apart(await g.spot(corner), { x: from.x - 50, y: from.y + 30 }) < 3);
    assert.deepEqual((await g.state()).buildings, {});
    await g.place('vertex', corner.id);
    assert.equal((await g.state()).buildings[corner.id].player, 0, 'one click places');
    // The next game begins with the whole island.
    await g.page.evaluate(() => IT.game.newGame());
    assert.equal(await g.zoom(), 1);
  });

  for (const [width, height] of [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [2560, 1080]]) {
    check(`the buttons lie over the sea at ${width} x ${height}`, { viewport: { width, height } }, async g => {
      const hit = await g.page.evaluate(() => {
        const z = document.querySelector('.zoom').getBoundingClientRect(), log = document.querySelector('.log-strip').getBoundingClientRect(), out = [];
        const over = r => r.left < z.right && r.right > z.left && r.top < z.bottom && r.bottom > z.top;
        for (const q of ['.ba-compass', '.log-strip', '.turn-pill']) if (over(document.querySelector(q).getBoundingClientRect())) out.push(q);
        const m = document.querySelector('#board-map').getScreenCTM();
        for (const v of IT.Board.topo.vertices) {        // the beach is some 20 units wide
          const x = m.a * v.x + m.e, y = m.d * v.y + m.f, r = 22 * m.a;
          if (over({ left: x - r, right: x + r, top: y - r, bottom: y + r })) out.push('corner ' + v.id);
        }
        return { out, size: [...document.querySelectorAll('.zoom button')].filter(b => b.checkVisibility()).map(b => b.offsetWidth + 'x' + b.offsetHeight), gap: log.top - z.bottom };
      });
      assert.deepEqual(hit.out, []);
      assert.deepEqual(hit.size, ['44x44', '44x44']);
    });
  }

  check('a double tap where there is nothing to choose zooms in, and out again', PHONE, async g => {
    await g.stage(scene([PLENTY]));
    const tile = topo.hexes[10], at = await g.spot(tile);
    await g.twice(at);
    assert.ok(await g.zoom() > 2);
    assert.ok(apart(await g.spot(tile), at) < 1);
    await pause(400);
    await g.twice(at);
    assert.equal(await g.zoom(), 1);
  });

  check('turning the phone keeps what one was looking at, and the whole island stays whole', PHONE, async g => {
    const size = (width, height) => g.page.setViewportSize({ width, height }).then(() => g.page.waitForFunction(w => innerWidth === w, width)).then(() => pause(150));
    await g.press('zoom:in');
    await g.press('zoom:in');
    const corner = topo.vertices[30];
    await g.bring(corner);
    const zoom = await g.zoom();
    await size(844, 390);
    const map = await g.box('#board-map');
    assert.ok(apart(await g.spot(corner), { x: (map.left + map.right) / 2, y: (map.top + map.bottom) / 2 }) < 60);
    assert.ok(Math.abs(await g.zoom() - zoom) < .001);
    await g.press('zoom:all');
    await size(390, 664);
    assert.equal(await g.page.getAttribute('#board-map', 'viewBox'), '-306 -282 612 564');
  });

  /* ---- Choosing ---- */

  check('a finger aims, moves the aim, takes it back, and places with the second tap or the button', PHONE, async g => {
    const built = async () => Object.keys((await g.state()).buildings).map(Number);
    await g.tap('vertex', 18);
    assert.deepEqual([await g.aimed(), await g.bar(), await g.text('[data-do="aim:yes"]'), await built()], [18, true, 'Place outpost', []]);
    assert.match(await g.page.textContent('.aim + [role=status]'), /^Outpost spot \d+ of 54, beside .* press Place outpost\.$/);
    assert.ok(await g.page.isVisible('.is-aimed .pick-ghost') && await g.page.isVisible('.is-aimed .pick-ring'));
    await g.tap('vertex', 30);
    assert.equal(await g.aimed(), 30);
    await g.takeBack();
    assert.deepEqual([await g.aimed(), await g.bar(), await built()], [null, false, []]);
    // Where the bar would lie on the place, the map makes room. Afterwards it is back where it was.
    const before = await g.spot(topo.vertices[52]);
    await g.tap('vertex', 52);
    assert.ok((await g.spot(topo.vertices[52])).y < (await g.box('.aim')).top - 15);
    await g.takeBack();
    assert.ok(apart(await g.spot(topo.vertices[52]), before) < .5);
    // A dialog, and Escape.
    await g.tap('vertex', 18);
    await g.page.evaluate(() => IT.Dialogs.open('rules'));
    assert.equal(await g.aimed(), null);
    await g.key('Escape');
    await g.tap('vertex', 18);
    await g.key('Escape');
    assert.equal(await g.aimed(), null);
    await pause(400);
    // Two quick taps are one. The next one places.
    await g.twice(await g.spot(topo.vertices[18]));
    assert.deepEqual([await g.aimed(), await built()], [18, []]);
    await pause(400);
    await g.tap('vertex', 18);
    assert.deepEqual([await built(), await g.bar()], [[18], false]);
    await pause(400);
    await g.tap('edge', path(18, 9));
    assert.equal(await g.text('[data-do="aim:yes"]'), 'Build road');
    await g.press('aim:yes');
    assert.equal((await g.state()).roads[path(18, 9)], 0);
    await g.stage(scene([PLENTY], RAID));
    await g.tap('hex', 3);
    assert.equal(await g.text('[data-do="aim:yes"]'), 'Move raider here');
    await g.stage(scene([PLENTY]));
    assert.equal(await g.bar(), false, 'the game has moved on');
  });

  check('without the question one tap places, and still no double tap does it twice', { ...PHONE, settings: { confirm: false } }, async g => {
    await g.twice(await g.spot(topo.vertices[18]));
    const { buildings, roads, setup } = await g.state();
    assert.deepEqual([Object.keys(buildings), roads, setup.need], [['18'], {}, 'road']);
    await pause(400);
    await g.tap('edge', path(18, 9));
    assert.equal((await g.state()).roads[path(18, 9)], 0);
  });

  check('fingers that move, or are too many, or are far from any place, choose nothing', { ...PHONE, settings: { confirm: false } }, async g => {
    const at = await g.spot(topo.vertices[25]), other = await g.spot(topo.vertices[36]);
    await g.fingers([at], [{ x: at.x + 40, y: at.y }]);
    await g.fingers([at, other], [at, other], { steps: 1 });
    // One finger rests, and a second one taps.
    await g.touch('touchStart', [at]);
    await g.touch('touchStart', [at, other]);
    await g.touch('touchEnd', [at]);
    await g.touch('touchEnd', []);
    await g.touch('touchStart', [at]);
    await g.touch('touchCancel', []);
    const coast = topo.vertices[0], sea = await g.spot(coast);
    await g.tapAt({ x: sea.x, y: sea.y - 45 });
    assert.deepEqual((await g.state()).buildings, {});
    await g.tapAt({ x: at.x + 3, y: at.y });
    assert.ok((await g.state()).buildings[25]);
  });

  for (const [kind, name, stage] of [
    ['vertex', 'corner', null],
    ['edge', 'path', () => scene([PLENTY])],
    ['vertex', 'outpost to upgrade', () => scene([PLENTY])],
    ['hex', 'tile', () => scene([PLENTY], RAID)]
  ]) {
    for (const [where, device] of [['upright', PHONE], ['on its side', LYING]]) {
      check(`a tap beside a place means that place (${name}), on a phone ${where}`, device, async g => {
        if (stage) await g.stage(stage());
        if (name === 'path') await g.press('road');
        if (name.startsWith('outpost')) await g.press('haven');
        const places = (await g.offered()).map(id => spots[kind][id]);
        assert.ok(places.length > 1);
        await g.sweep(places, places, 'from afar');
        await g.takeBack();
        await g.press('zoom:in');
        await g.press('zoom:in');
        for (const place of places.filter((_, i) => i % Math.ceil(places.length / 7) === 0)) {
          const centre = await g.bring(place);
          const close = [];
          for (const p of places) if (apart(await g.spot(p), centre) < 75) close.push(p);
          await g.sweep(close, places, 'close up');
          if (await g.bar()) await g.takeBack(centre);
        }
      });
    }
  }

  /* ---- The map follows ---- */

  check('places out of view come into view, for a new choice and for the keyboard', PHONE, async g => {
    await g.stage(scene([PLENTY]));
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.bring(topo.vertices[0]);
    await g.press('haven');
    const seen = async v => { const p = await g.spot(v), free = await g.free(); return p.x > free.left + 20 && p.x < free.right - 20 && p.y > free.top && p.y < free.bottom; };
    assert.deepEqual([await seen(topo.vertices[18]), await seen(topo.vertices[43])], [true, true]);
    await g.key('Escape');
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.bring(topo.vertices[18]);
    await g.key('3');
    for (const key of ['ArrowDown', 'ArrowUp']) {
      await g.key(key);
      const at = await g.page.evaluate(() => spot(document.activeElement));
      assert.ok(await seen(at), key);
    }
    assert.equal(await g.page.evaluate(() => document.querySelector('.board-panel').scrollTop), 0);
    // Enter places at once, without the question.
    await g.key('Enter');
    assert.equal(Object.values((await g.state()).buildings).filter(b => b.type === 'haven').length, 1);
  });

  check('a tap shows the tooltip of a tile, close up as well, and a movement none', PHONE, async g => {
    const tip = () => g.page.evaluate(() => (document.querySelector('#float-tip').hidden ? null : document.querySelector('#float-tip').textContent));
    await g.stage(scene([PLENTY]));
    const tile = topo.hexes[10];
    await g.tapAt(await g.spot(tile));
    assert.match(await tip(), /^[A-Z].*: pays/);
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.press('zoom:in');
    assert.equal(await tip(), null);
    const c = await g.bring(tile);
    assert.equal(await tip(), null);
    await g.tapAt(c);
    assert.match(await tip(), /: pays/);
    const box = await g.box('#float-tip'), { width, height } = g.page.viewportSize();
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height);
    await g.fingers([c], [{ x: c.x + 60, y: c.y }]);
    assert.equal(await tip(), null);
  });
});

after(async () => { const b = await browser; if (b.close) await b.close(); });
