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
const { IT, launch, open, path, scene, watched } = require('./page.js');
const { missing, together } = require('./engines.js');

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
    if (typeof b === 'string' || missing(options.needs)) return t.skip(missing(options.needs) || b);
    const g = await open(b, options);
    if (options.bare) await g.page.evaluate(() => { IT.game.state.ports = []; IT.UI.newBoard(); });      // no ships in the way
    try { await watched(name, () => [g.page], async () => play(Object.assign(g, await tools(g)))); } finally { await g.close(); }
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
    zoom: () => page.evaluate(() => IT.Camera.zoom()),
    /* What the map shows of the sea and the land. At the start that is all of it. */
    frame: () => page.getAttribute('#board-map', 'viewBox'),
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
    async rest() {        // a flight shows itself with its first frame, so the look comes two frames later
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.waitForFunction(() => !document.querySelector('.is-moving'));
    },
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
    /* Bring a place there, with one finger, as often as it takes. At the edge of the map it may stop a little before. */
    async bring(place) {
      const centre = await g.centre();
      let last = null, still = 0;
      for (let i = 0; i < 24; i++) {
        const at = await g.spot(place), dx = centre.x - at.x, dy = centre.y - at.y, far = Math.hypot(dx, dy), part = Math.min(1, 90 / far);
        if (far < 3) return centre;
        still = last && apart(last, at) < 1 ? still + 1 : 0;
        last = at;
        if (still === 3 && far < 40) return at;
        // So little may be a finger that slips. Two of them mean it.
        if (far < 14) await g.fingers([-25, 25].map(n => ({ x: centre.x + n, y: centre.y })), [-25, 25].map(n => ({ x: centre.x + n + dx, y: centre.y + dy })));
        else await g.fingers([{ x: centre.x - dx * part / 2, y: centre.y - dy * part / 2 }], [{ x: centre.x + dx * part / 2, y: centre.y + dy * part / 2 }], { steps: 10 });
        await g.rest();
      }
      assert.fail(`the place ${place.id} cannot be brought to the middle: it is at ${JSON.stringify(await g.spot(place))}, the middle at ${JSON.stringify(centre)}, zoom ${await g.zoom()}`);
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

describe('The map', { concurrency: together(2) }, () => {
  /* ---- Looking closer ---- */

  check('two fingers zoom around the point between them, and take it along', { ...PHONE, bare: true }, async g => {
    const whole = await g.frame();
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
    assert.equal(await g.frame(), whole);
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

  check('the map glides on after a flick, and stops under a finger', { ...PHONE, needs: 'moments', reducedMotion: 'no-preference' }, async g => {
    await g.press('zoom:in');
    await g.press('zoom:in');
    await g.rest();
    assert.ok(await g.zoom() > 2, 'the second tap hits plus as well, and not the minus that has just come');
    const c = await g.centre();
    await g.page.evaluate(() => addEventListener('pointerup', () => { window.left = document.querySelector('.ba-island').getBoundingClientRect().x; }, true));
    const flick = async () => {
      await g.touch('touchStart', [{ x: c.x + 70, y: c.y }]);
      for (let i = 1; i <= 6; i++) await Promise.all([g.touch('touchMove', [{ x: c.x + 70 - i * 20, y: c.y }]), pause(16)]);
      // The page looks for itself when the finger leaves. Asking it takes time, and a finger that waits does not flick.
      await g.touch('touchEnd', []);
      return g.page.evaluate(() => left);
    };
    const before = await flick();
    await g.rest();
    assert.ok(before - (await g.page.evaluate(() => document.querySelector('.ba-island').getBoundingClientRect().x)) > 15);
    await flick();
    await g.tapAt(c);
    await g.rest();
    assert.equal(await g.bar(), false, 'that tap only stopped the map');
  });

  check('buttons, keys, wheel and mouse', { bare: true }, async g => {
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
    const whole = await g.frame();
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
    assert.equal(await g.frame(), whole);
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

  check('fingers that move, or are too many, or are far from any place, choose nothing', { ...PHONE, bare: true, settings: { confirm: false } }, async g => {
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
    while (await g.zoom() < 3.9) await g.press('zoom:in');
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

  /* ---- Large islands ---- */

  const DESK = { viewport: { width: 1440, height: 900 } };
  const large = (tiles, players = 7) => ({ settings: { players, map: 'custom', tiles } });
  const here = g => g.page.evaluate(() => { const t = IT.Board.topoOf(IT.game.state); return { vertices: t.vertices.map(({ x, y }) => ({ x, y })), hexes: t.hexes.map(({ x, y }) => ({ x, y })) }; });
  const pixels = g => g.page.evaluate(() => document.querySelector('#board-map').getScreenCTM().a);
  /* A few pieces for everybody, and my turn. */
  const settle = g => g.page.evaluate(() => {
    const s = IT.game.state, t = IT.Board.topoOf(s);
    Object.assign(s, { buildings: {}, roads: {} });
    IT.UI.newBoard();
    s.players.forEach((p, id) => {
      const v = t.vertices.find((v, i) => i >= id * 29 + 8 && !s.buildings[v.id] && !v.adj.some(a => s.buildings[a]));
      s.buildings[v.id] = { player: id, type: id % 2 ? 'haven' : 'outpost' };
      s.roads[v.edges[0]] = id;
      for (const r of IT.RESOURCES) p.hand[r] = id ? 0 : 3;
    });
    Object.assign(s, { phase: 'main', turn: 9, dice: [3, 5], current: 0 });
    IT.game.hold(true);
    IT.UI.update([]);
  });

  for (const [name, device] of [['a phone', PHONE], ['a phone on its side', LYING], ['a desk', DESK]]) {
    check(`every size is whole at the start, and as large as the small one close up, on ${name}`, device, async g => {
      const closest = async () => {
        while (!await g.page.getAttribute('[data-do="zoom:in"]', 'aria-disabled')) await g.press('zoom:in');
        return pixels(g);
      };
      const small = await closest();
      for (const tiles of [37, 50, 61, 91]) {
        await g.page.evaluate(tiles => { for (const [k, v] of Object.entries({ players: 7, map: 'custom', tiles })) IT.game.setSetting(k, v); IT.game.newGame(); }, tiles);
        const { vertices } = await here(g), over = await Promise.all(['.plaques', '.prompt', '.turn-pill', '.log-strip', '.zoom'].map(q => g.box(q)));
        const panel = await g.box('.board-panel'), inside = (p, r) => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom;
        assert.equal(await g.page.locator('.ba-tile').count(), tiles);
        for (const v of vertices) {
          const at = await g.spot(v);
          assert.ok(inside(at, panel) && !over.some(r => inside(at, r)), `${tiles} tiles: a corner at ${at.x}, ${at.y}`);
        }
        assert.ok(await closest() >= small * .999, `${tiles} tiles: ${await pixels(g)} pixels per unit, and ${small} on the small island`);
        await g.press('zoom:all');
        assert.equal(await g.page.isVisible('[data-do="zoom:all"]'), false);
      }
    });
  }

  check('on a phone the first tap on a large island goes closer, and afterwards the map goes back', { ...PHONE, ...large(91) }, async g => {
    const { vertices } = await here(g), i = 200, at = await g.spot(vertices[i]), before = await pixels(g);
    assert.ok(before < .35);
    await g.tapAt(at);
    assert.ok(await g.bar(), 'it asks');
    assert.ok(await pixels(g) > .7, 'the map has come closer');
    const aimed = await g.page.evaluate(() => spot(document.querySelector('.pick.is-aimed')));
    assert.ok(apart(aimed, vertices[i]) < 1);
    assert.ok(Math.abs((await g.spot(vertices[i])).x - at.x) < 2, 'the place is still under the finger');
    // The neighbour is a whole finger away now.
    const next = await g.page.evaluate(i => IT.Board.topoOf(IT.game.state).vertices[i].adj[0], i), to = await g.spot(vertices[next]);
    await pause(400);
    await g.tapAt(to);
    assert.ok(apart(await g.page.evaluate(() => spot(document.querySelector('.pick.is-aimed'))), vertices[next]) < 1);
    await g.page.evaluate(() => IT.game.hold(true));
    await g.press('aim:yes');
    assert.ok(await pixels(g) > .7, 'the road comes next, in the same place');
    assert.equal(await g.page.locator('.pick').count(), (await g.page.evaluate(i => IT.Board.topoOf(IT.game.state).vertices[i].edges.length, next)));
    const road = await g.page.evaluate(() => { const r = document.querySelector('.pick').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await pause(400);
    await g.tapAt(road);
    await g.press('aim:yes');
    assert.ok(Math.abs(await pixels(g) - before) < .001, 'and then the whole island again');
    // Not if the player has moved the map in the meantime.
    await settle(g);
    await g.press('road');
    assert.ok(await pixels(g) > .5);
    await g.press('zoom:in');
    const mine = await pixels(g);
    await g.key('Escape');
    assert.equal(await pixels(g), mine);
  });

  check('without the question, a tap on places that small asks all the same', { ...PHONE, settings: { players: 7, map: 'massive', confirm: false } }, async g => {
    await g.tapAt(await g.spot((await here(g)).vertices[100]));
    assert.ok(await g.bar());
    assert.deepEqual(await g.page.evaluate(() => IT.game.state.buildings), {});
  });

  for (const [name, device] of [['a phone', PHONE], ['a phone on its side', LYING], ['a desk', DESK]]) {
    check(`the map in the corner shows where one is, and goes where one points, on ${name}`, { ...device, ...large(91) }, async g => {
      await settle(g);
      const visible = () => g.page.isVisible('.minimap');
      assert.equal(await visible(), false, 'the whole island is in view');
      await g.press('zoom:in');
      await g.press('zoom:in');
      assert.ok(await visible());
      const covers = await g.page.evaluate(() => {
        const m = document.querySelector('.minimap').getBoundingClientRect(), panel = document.querySelector('.board-panel').getBoundingClientRect();
        const over = [...document.querySelectorAll('.zoom, .plaques, .prompt, .turn-pill, .log-strip, .dashboard, .topbar')].filter(node => {
          const r = node.getBoundingClientRect();
          return getComputedStyle(node).clipPath === 'none' && r.width && r.left < m.right && r.right > m.left && r.top < m.bottom && r.bottom > m.top;
        }).map(node => node.className);
        return { over, inside: m.left >= panel.left && m.right <= panel.right && m.top >= panel.top && m.bottom <= panel.bottom };
      });
      assert.deepEqual(covers, { over: [], inside: true });
      const colors = await g.page.evaluate(() => IT.SEATS.filter(s => !document.querySelector('.mini-pieces').innerHTML.includes(`fill="${s.color}"`)).length);
      assert.equal(colors, 0, 'pieces of all seven');
      /* Where a place of the island is on the small map, and what lies in the middle of the large one. */
      const mini = p => g.page.evaluate(({ x, y }) => { const q = new DOMPoint(x, y).matrixTransform(document.querySelector('.minimap svg').getScreenCTM()); return { x: q.x, y: q.y }; }, p);
      const centre = async () => g.under(await g.centre()), near = device === DESK ? 60 : 30;      // the words on a desk leave it to the eye what the middle is
      const { hexes } = await here(g);
      const go = p => (device === DESK ? g.page.mouse.click(p.x, p.y) : g.tapAt(p));
      for (const h of [hexes[30], hexes[70]]) {
        await go(await mini(h));
        await g.rest();
        assert.ok(apart(await centre(), h) < near, `${JSON.stringify(await centre())} is not ${h.x}, ${h.y}`);
        const view = await g.page.evaluate(() => { const r = document.querySelector('.mini-view').getBoundingClientRect(), q = new DOMPoint(r.x + r.width / 2, r.y + r.height / 2).matrixTransform(document.querySelector('.minimap svg').getScreenCTM().inverse()); return { x: q.x, y: q.y }; });
        assert.ok(apart(view, h) < 30, 'and the frame is there');
      }
      const from = await mini(hexes[70]), to = await mini(hexes[35]);
      if (device === DESK) { await g.page.mouse.move(from.x, from.y); await g.page.mouse.down(); await g.page.mouse.move(to.x, to.y, { steps: 6 }); await g.page.mouse.up(); } else await g.fingers([from], [to]);
      await g.rest();
      assert.ok(apart(await centre(), hexes[35]) < near, 'a drag goes along');
      assert.equal(await g.bar(), false);
      await g.page.focus('.minimap');
      await g.key('ArrowRight');
      await g.rest();
      assert.ok((await centre()).x > hexes[35].x + 20, 'and so do the arrow keys');
      await g.page.evaluate(() => { IT.game.settings.minimap = false; IT.UI.update([]); });
      assert.equal(await visible(), false);
      await g.page.evaluate(() => { IT.game.settings.minimap = true; IT.UI.update([]); });
      assert.ok(await visible());
      await g.press('zoom:all');
      assert.equal(await visible(), false);
    });
  }

  check('a middle sized island needs no map in the corner', { ...DESK, ...large(37, 5) }, async g => {
    await g.press('zoom:in');
    await g.press('zoom:in');
    assert.equal(await g.page.isVisible('.minimap'), false);
  });

  check('a move touches nothing on the map but what it changes, and the map stays light', { ...DESK, ...large(91) }, async g => {
    await settle(g);
    const changes = await g.page.evaluate(async () => {
      const seen = [], watch = new MutationObserver(list => seen.push(...list)), map = document.querySelector('#board-map');
      watch.observe(map, { subtree: true, childList: true, attributes: true });
      IT.UI.update([]);
      const idle = watch.takeRecords().length;
      const t = IT.Board.topoOf(IT.game.state), e = t.edges.find(e => IT.game.state.roads[e.id] === undefined).id;
      IT.game.state.roads[e] = 3;
      IT.UI.update([]);
      const built = watch.takeRecords().filter(r => r.type === 'childList').length;
      // What the browser has to keep in mind: what is there, and the copies that <use> makes.
      const weigh = node => 1 + [...node.children].reduce((sum, n) => sum + weigh(n), 0) + (node.localName === 'use' ? weigh(document.querySelector(node.getAttribute('href'))) : 0);
      return { idle, built, tiles: weigh(document.querySelector('.map-tiles')) };
    });
    assert.deepEqual([changes.idle, changes.built], [0, 1]);
    assert.ok(changes.tiles < 91 * 8, `${changes.tiles} nodes for the tiles`);
  });

  check('ports and wrecks answer to the mouse, a finger and the keyboard', { ...PHONE, ...large(61) }, async g => {
    const asked = () => g.page.evaluate(() => { const a = window.asked; window.asked = []; return a; });
    await g.page.evaluate(() => {
      window.asked = [];
      const { coast } = IT.Board.topoOf(IT.game.state);
      IT.game.state.ports = [{ edge: coast[0], kind: 'any' }, { edge: coast[9], kind: 'ore' }];
      IT.game.state.wrecks = [{ edge: coast[20], give: { res: 'ore', n: 1 }, get: { res: 'clay', n: 1 }, done: [] }];
      IT.PortArt.layer = (state, topo) => ['port', 'wreck'].map(kind => state[kind + 's'].map(({ edge }, i) => {
        const a = topo.vertices[topo.edges[edge].a], b = topo.vertices[topo.edges[edge].b], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        return `<g class="${kind}" role="button" aria-label="${kind} ${i}" data-${kind}="${i}" transform="translate(${x + x * .2} ${y + y * .2})"><circle r="26" fill="#fff"/></g>`;
      })).flat();
      IT.PortArt.inspect = (kind, i) => window.asked.push([kind, i]);
      IT.UI.newBoard();
    });
    assert.equal(await g.page.evaluate(() => document.querySelector('.map-shore').compareDocumentPosition(document.querySelector('.map-tokens')) & 4), 4, 'below the numbers');
    const at = q => g.page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, q);
    await g.tapAt(await at('[data-port="1"]'));
    assert.deepEqual([await asked(), await g.bar()], [[['port', 1]], false]);
    await g.tapAt(await at('[data-wreck="0"]'));
    assert.deepEqual(await asked(), [['wreck', 0]]);
    const p = await at('[data-port="0"]');
    await g.page.mouse.click(p.x, p.y);
    assert.deepEqual(await asked(), [['port', 0]]);
    await g.page.focus('[data-port="0"]');
    await g.key('ArrowRight');
    await g.key('Enter');
    assert.deepEqual(await asked(), [['port', 1]]);
    assert.deepEqual(await g.page.evaluate(() => [...document.querySelectorAll('.port, .wreck')].map(n => n.getAttribute('tabindex'))), ['-1', '0', '-1']);
  });

  /* ---- Movement ---- */

  check('goods fly home after a roll and between traders, and leave nothing behind', { ...DESK, settings: { players: 7, map: 'massive' }, reducedMotion: 'no-preference', speed: 1 }, async g => {
    await settle(g);
    const flights = events => g.page.evaluate(events => {
      const before = JSON.stringify([...document.querySelectorAll('.game-screen > *')].map(n => n.getBoundingClientRect()));
      IT.Render.animate(IT.game.state, events);
      const same = before === JSON.stringify([...document.querySelectorAll('.game-screen > *')].map(n => n.getBoundingClientRect()));
      return { n: document.querySelectorAll('.flights i').length, same };
    }, events);
    const gone = () => g.page.waitForFunction(() => !document.querySelector('.flights i, .fx-ring, .fx-chips, .gain'), null, { timeout: 8000 });
    const paid = await g.page.evaluate(() => {
      const s = IT.game.state, t = IT.Board.topoOf(s), v = +Object.keys(s.buildings).find(v => s.buildings[v].player === 0), h = t.vertices[v].hexes.find(h => s.tiles[h].token);
      return { type: 'produce', hexes: [h], paid: [{ player: 0, vertex: v, res: s.tiles[h].terrain, n: 2 }] };
    });
    assert.deepEqual(await flights([paid]), { n: 2, same: true });
    await gone();
    assert.deepEqual(await flights([{ type: 'trade', player: 2, with: 5 }]), { n: 2, same: true });
    await gone();
    assert.equal((await flights([{ type: 'trade', player: 2 }])).n, 0, 'rivals at the market are left in peace');
    await flights([{ type: 'build', player: 1, piece: 'outpost', vertex: 5 }, { type: 'raiderRoll' }, { type: 'win', player: 0 }]);
    await gone();
    await g.page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal((await flights([paid, { type: 'trade', player: 2, with: 5 }])).n, 0);
  });

  /* The map in the corner appears in the middle of it, which once made the whole island be measured and drawn again. */
  check('91 tiles under two fingers: nothing is drawn anew and no ship changes before they are lifted', { ...PHONE, settings: { map: 'custom', tiles: 91, players: 7, wrecks: true, opening: 'quick' } }, async g => {
    await g.page.evaluate(() => {
      window.changes = [];
      new MutationObserver(all => all.forEach(m => changes.push(m.attributeName))).observe(document.querySelector('#board-map'), { attributes: true, attributeFilter: ['viewBox'] });
      new MutationObserver(all => all.forEach(m => changes.push(m.attributeName))).observe(document.querySelector('.map-shore'), { attributes: true });
    });
    const at = r => [{ x: 195 - r, y: 330 - r }, { x: 195 + r, y: 330 + r }];
    await g.fingers(at(20), at(100), { steps: 20, stay: true });
    await g.page.waitForFunction(() => !document.querySelector('.minimap').hidden);
    assert.deepEqual(await g.page.evaluate(() => changes), []);
    await g.touch('touchEnd', []);
    await g.rest();
    assert.ok((await g.page.evaluate(() => changes)).includes('viewBox'));
    assert.ok(await g.page.evaluate(() => !document.querySelector('.map-shore').matches('.is-far')));
  });

  for (const [width, height] of [[1280, 720], [1366, 768]]) {
    check(`${width}x${height}: a narrow dashboard leaves more sea and still has all that a turn needs`, { viewport: { width, height }, settings: { map: 'custom', tiles: 91, players: 7, wrecks: true, opening: 'quick' } }, async g => {
      const s = scene([PLENTY]);
      s.players[0].cards = ['scout', 'surge', 'guard', 'builder', 'cache'].map(type => ({ type, turn: 1 }));
      await g.stage(s);
      const look = () => g.page.evaluate(() => {
        const dash = document.querySelector('.dashboard'), r = dash.getBoundingClientRect();
        const needed = ['road', 'outpost', 'haven', 'card', 'trade', 'roll', 'end', 'play:scout', 'play:surge', 'play:guard', 'play:builder'].filter(name => {
          const b = dash.querySelector(`[data-do="${name}"]`).getBoundingClientRect(), top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return !(b.left >= r.left && b.right <= r.right && b.bottom <= r.bottom && top && top.closest(`[data-do="${name}"]`));
        });
        const cut = [...dash.querySelectorAll('.build-name, .dev-name, .dev-state, .turn-row .btn, .res-name, .stat')].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.textContent.trim());
        return { board: document.querySelector('.board-panel').offsetWidth, needed, cut, long: dash.scrollHeight - dash.clientHeight };
      });
      const wide = await look();
      await g.press('slim');
      const slim = await look();
      assert.ok(slim.board >= wide.board + 110, `${wide.board}, then ${slim.board}`);
      assert.deepEqual([slim.needed, slim.cut, slim.long], [[], [], 0]);
      assert.equal(await g.page.getAttribute('[data-do="slim"]', 'aria-pressed'), 'true');
      await g.press('road');
      assert.equal(await g.page.getAttribute('[data-do="road"]', 'aria-pressed'), 'true');
      await g.page.reload();
      await g.page.waitForSelector('.dash-body', { state: 'attached' });
      assert.ok(await g.page.evaluate(() => document.querySelector('.game-screen').matches('.is-slim')), 'the choice is remembered');
    });
  }
});

after(async () => { const b = await browser; if (b.close) await b.close(); });
