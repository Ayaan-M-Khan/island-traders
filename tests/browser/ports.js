/* ports.js: ports and shipwrecks on the page: how they look, pointing at them with a mouse, a finger and the
 * keys, trading there, and the same with somebody else in another window.
 *
 *   node --test tests/browser/ports.js
 */
'use strict';

const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const { IT, launch, open, path, scene, watched } = require('./page.js');
const { story, stage, middle } = require('./online.js');

const browser = launch();
after(async () => { const b = await browser; if (b.close) await b.close(); });

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const LYING = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const THREE = { timber: 3, grain: 3, clay: 3, ore: 3, sheep: 3 };

/* The usual scene, but one home of players 0 and 1 is on the shore, each at a port. A road takes player 0 on to a
 * wreck. The ore port and the other wreck are still free. */
const WRECKS = [{ edge: path(4, 17), give: { res: 'ore', n: 2 }, get: { res: 'sheep', n: 1 }, done: [] }, { edge: path(48, 49), give: { res: 'clay', n: 3 }, get: { res: 'grain', n: 2 }, done: [] }];
const PORTS = [{ edge: path(0, 5), kind: 'timber' }, { edge: path(50, 51), kind: 'any' }, { edge: path(46, 52), kind: 'ore' }];
function move(s, player, from, to, old, road) {
  delete s.buildings[from];
  delete s.roads[path(...old)];
  s.buildings[to] = { player, type: 'outpost' };
  s.roads[path(...road)] = player;
  return s;
}
const shore = () => move(move(scene([THREE, THREE], { ports: PORTS, wrecks: WRECKS }), 0, 43, 0, [43, 44], [4, 5]), 1, 32, 50, [32, 41], [50, 53]);

function check(name, options, play) {
  it(name, { timeout: 90000 }, async t => {
    const b = await browser;
    if (typeof b === 'string') return t.skip(b);
    const g = await open(b, options);
    g.at = q => g.page.evaluate(q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, q);
    g.label = q => g.page.getAttribute(q, 'aria-label');
    try { await watched(name, () => [g.page], async () => play(g)); } finally { await g.close(); }
    assert.deepEqual(g.problems, [], 'the console stays empty');
  });
}

describe('Ports and shipwrecks', () => {
  check('the map shows whose ports they are, and the market takes their rate by itself', {}, async g => {
    await g.stage(shore());
    assert.deepEqual(await g.page.evaluate(() => [...document.querySelectorAll('.port')].map(p => [p.classList.contains('is-open'), p.classList.contains('is-mine'), p.style.getPropertyValue('--pc'), p.querySelector('text').textContent])),
      [[true, true, IT.SEATS[0].color, '2:1'], [true, false, IT.SEATS[1].color, '3:1'], [false, false, '', '2:1']]);
    assert.equal(await g.label('[data-port="0"]'), 'Timber port: 2 timber for 1 of your choice. Open to you.');
    assert.equal(await g.label('[data-port="1"]'), 'Trading port: 3 of a kind for 1 of your choice. Open to Mako.');
    assert.equal(await g.label('[data-port="2"]'), 'Ore port: 2 ore for 1 of your choice. Nobody is here yet.');
    await g.press('trade');
    await g.pick('give', 'timber');                 // 3 would not be enough at 4 to 1
    await g.pick('take', 'clay');
    await g.press('market');
    const { players, log } = await g.state();
    assert.deepEqual([players[0].hand.timber, players[0].hand.clay], [1, 4]);
    assert.equal(log.at(-1).text, 'You traded 2 timber for 1 clay at the timber port.');
  });

  check('with a mouse: a port explains itself and a wreck trades, once in a round', {}, async g => {
    await g.stage(shore());
    const click = async q => { const { x, y } = await g.at(q + ' .port-plate'); await g.page.mouse.click(x, y); };
    await click('[data-port="2"]');
    assert.equal(await g.title(), 'Ore port');
    assert.match(await g.text('dialog .dialog-body'), /2ore.*1of your choice.*Nobody trades here yet\. Build an outpost at one of its two corners.*takes 4 ore/);
    await g.press('close');
    await click('[data-port="1"]');
    assert.match(await g.text('dialog .dialog-body'), /Only Mako can trade here/);
    await g.press('close');
    await click('[data-port="0"]');
    assert.match(await g.text('dialog .dialog-body'), /This port is open to you/);
    await g.press('go:trade');
    assert.equal(await g.title(), 'Trade');
    await g.press('close');

    await click('[data-wreck="1"]');
    assert.match(await g.text('dialog .progress'), /You need a road or a building/);
    assert.match(await g.text('dialog .dialog-body'), /To reach it, build a road/);
    await g.poke('wreck:1');
    assert.equal((await g.state()).players[0].hand.clay, 3);
    await g.press('close');
    await click('[data-wreck="0"]');
    await g.press('wreck:0');
    const { players, wrecks } = await g.state();
    assert.deepEqual([players[0].hand.ore, players[0].hand.sheep, wrecks[0].done], [1, 4, [0]]);
    assert.match(await g.text('dialog .progress'), /You took 1 sheep and earned a trade link\./);
    assert.match(await g.text('dialog .quay-access'), /Traded in this round: you\./);
    assert.ok(await g.page.getAttribute('dialog [data-do="wreck:0"]', 'aria-disabled'));
    await g.press('close');
    assert.ok(await g.page.isVisible('.wreck.is-used'));
  });

  check('the trade dialog lists the wrecks in reach', {}, async g => {
    await g.stage(shore());
    await g.press('trade');
    assert.deepEqual(await g.texts('.wreck-offers small'), ['2 ore for 1 sheep']);
    await g.press('wreck:0');
    assert.match(await g.text('dialog .deal-note'), /You took 1 sheep/);
    assert.match(await g.text('.wreck-offers small'), /in this round/);
  });

  check('with the keyboard: one tab stop, arrows along the shore, and back again after the dialog', {}, async g => {
    await g.stage(shore());
    await g.page.focus('[data-port="0"]');
    const round = [];
    for (let i = 0; i < 5; i++) {
      round.push(await g.page.evaluate(() => JSON.stringify({ ...document.activeElement.dataset, tip: 0, x: 0, y: 0 })));
      assert.equal(await g.page.evaluate(() => document.querySelectorAll('.map-shore [tabindex="0"]').length), 1);
      await g.key('ArrowRight');
    }
    assert.equal(new Set(round).size, 5, 'all of them');
    assert.equal(await g.page.evaluate(() => document.activeElement.dataset.port), '0', 'and round again');
    await g.key('Enter');
    assert.equal(await g.title(), 'Timber port');
    await g.key('Escape');
    assert.equal(await g.title(), null);
    assert.equal(await g.page.evaluate(() => document.activeElement.dataset.port), '0');
  });

  check('an outpost at a port opens it: the sails are set, and there is news about it', {}, async g => {
    const s = shore();
    s.roads[path(45, 46)] = 0;
    await g.stage(s);
    await g.press('outpost');
    await g.place('vertex', 46);
    await g.state();
    assert.ok(await g.page.evaluate(() => document.querySelector('[data-port="2"]').matches('.is-open.is-mine') && !!document.querySelector('[data-port="2"] [href="#pt-sloop-sails"]')));
    assert.match(await g.page.evaluate(() => document.querySelector('#toasts').textContent), /Ore port open: 2 ore for 1 of your choice/);
  });

  for (const [name, device] of [['a phone', PHONE], ['a phone on its side', LYING]]) {
    check(`on ${name} a tap next to a sign is enough, and everything in the dialog fits`, device, async g => {
      await g.stage(shore());
      for (const [q, title] of [['[data-port="0"]', 'Timber port'], ['[data-wreck="0"]', 'Shipwreck']]) {
        const { x, y, h } = await g.at(q + ' .port-plate');
        await g.page.touchscreen.tap(x, y + h / 2 + 4);
        assert.equal(await g.title(), title);
        assert.deepEqual(await g.clashes(), []);
        assert.ok(await g.page.evaluate(() => [...document.querySelectorAll('dialog *')].every(n => n.scrollWidth <= n.clientWidth + 1 || n.closest('svg') || getComputedStyle(n).display === 'inline')));
        if (q.includes('wreck')) await g.press('wreck:0');
        await g.press('close');
        await g.page.waitForFunction(() => !document.querySelector('dialog'));
      }
      assert.deepEqual((await g.state()).wrecks[0].done, [0]);
      // Close up the ship is far from its sign, and can be touched as well.
      for (let i = 0; i < 3; i++) await g.press('zoom:in');
      const [x, y] = await g.page.evaluate(() => {
        const port = document.querySelector('[data-port="1"]');
        const ship = port.querySelector('.port-ship').getBoundingClientRect();
        IT.Camera.seek([IT.Camera.toMap(ship.x + ship.width / 2, ship.y + ship.height / 2)]);
        const sail = new DOMPoint(8, -20).matrixTransform(port.querySelector('.port-ship').getScreenCTM());
        return [sail.x, sail.y];
      });
      await g.page.touchscreen.tap(x, y);
      assert.equal(await g.title(), 'Trading port');
    });
  }

  for (const [tiles, players] of [[19, 4], [37, 5], [61, 6], [91, 7]]) {
    check(`on ${tiles} tiles every sign can be read and lies on the water, on a phone and close up`, { ...PHONE, settings: { map: 'custom', tiles, players, wrecks: true, opening: 'quick' } }, async g => {
      const look = () => g.page.evaluate(() => {
        const topo = IT.Board.topoOf(IT.game.state), m = document.querySelector('#board-map').getScreenCTM(), panel = document.querySelector('.board-panel').getBoundingClientRect();
        const middles = topo.hexes.map(h => ({ x: m.a * h.x + m.e, y: m.d * h.y + m.f }));
        return [...document.querySelectorAll('.port-sign')].map(sign => {
          const plate = sign.querySelector('.port-plate'), shape = plate.getBBox(), at = plate.getScreenCTM();      // the exact place: getBoundingClientRect() of Firefox is up to a pixel larger
          const r = { left: at.a * shape.x + at.e, top: at.d * shape.y + at.f, right: at.a * (shape.x + shape.width) + at.e, bottom: at.d * (shape.y + shape.height) + at.f }, x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
          return { font: 13.5 * m.a * +sign.parentNode.parentNode.style.getPropertyValue('--sign'), inside: r.left >= panel.left - 1 && r.right <= panel.right + 1, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
            land: Math.min(...middles.map(p => Math.hypot(p.x - x, p.y - y))) / m.a };
        });
      });
      const signs = await look();
      for (const s of signs) assert.ok(s.font >= 9.99 && s.inside && s.land > 52, JSON.stringify(s));
      const over = signs.flatMap((a, i) => signs.slice(i + 1).filter(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3));
      assert.deepEqual(over, [], 'none lies on another');
      for (let i = 0; i < 3; i++) await g.press('zoom:in');
      assert.ok((await look()).every(s => s.font >= 9.99 && s.font < 40));
    });
  }

  /* Every picture of a ship, and every sign, against everything else near the shore, on islands of all sizes. */
  for (const [name, device] of [['a computer', { viewport: { width: 1440, height: 900 } }], ['a phone', PHONE], ['a phone on its side', LYING]]) {
    check(`on ${name} no ship covers a sign, a dock, a building, a road or another ship, and all are on the map`, device, async g => {
      for (const tiles of [19, 27, 37, 48, 61, 75, 91]) for (const seed of [3, 4]) {
        const found = await g.page.evaluate(({ tiles, seed }) => {
          const { game } = IT;
          Object.assign(game.settings, { players: 4, map: 'custom', tiles, wrecks: true, opening: 'quick' });
          game.nextSeed = seed;
          game.newGame();
          game.hold(true);
          const s = game.state, topo = IT.Board.topoOf(s);
          s.ports.forEach(({ edge }, i) => { const { a, b } = topo.edges[edge]; if (!s.buildings[a] && !s.buildings[b]) s.buildings[i % 2 ? a : b] = { player: i % 4, type: i % 3 ? 'outpost' : 'haven' }; s.roads[edge] = i % 4; });
          s.wrecks.forEach(({ edge }, i) => { s.roads[edge] = i % 4; });
          IT.UI.newBoard();
          const box = n => n.getBoundingClientRect(), map = box(document.querySelector('.board-map')), all = [];
          document.querySelectorAll('.port, .wreck').forEach((n, i) => {
            all.push(['ship', i, box(n.querySelector('.port-ship'))], ['sign', i, box(n.querySelector('.port-plate'))]);
            const dock = n.querySelector('[href="#pt-dock"]');
            if (dock) all.push(['dock', i, box(dock)]);
          });
          for (const n of document.querySelectorAll('.map-buildings > *')) all.push(['building', -1, box(n)]);
          for (const n of document.querySelectorAll('.map-roads > *')) all.push(['road', -1, box(n)]);
          const wrong = [];
          for (const [what, i, r] of all) {
            if (what !== 'ship' && what !== 'sign') continue;
            if (r.left < map.left || r.right > map.right || r.top < map.top || r.bottom > map.bottom) wrong.push(what + ' off the map');
            for (const [other, j, q] of all) {
              if (r === q || (what === 'sign' && other === 'dock' && i === j)) continue;      // it hangs at the end of its dock
              const over = Math.min(r.right, q.right) - Math.max(r.left, q.left), down = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top);
              // The corners of a slanting road or dock are empty, and two signs may touch.
              if (Math.min(over, down) > (what === 'ship' && other !== 'road' && other !== 'dock' ? 1.5 : 4)) wrong.push(`${what} ${i} on ${other} ${j}: ${Math.min(over, down).toFixed(1)}`);
            }
          }
          return wrong;
        }, { tiles, seed });
        assert.deepEqual(found, [], `${tiles} tiles, island ${seed}`);
      }
    });
  }

  /* What can be used looks and behaves like it, and what is only there to look at does not. */
  check('a port or wreck that one points at lights up with its two corners, and nothing else at sea can be pointed at', {}, async g => {
    await g.stage(shore());
    const lit = () => g.page.evaluate(() => {
      const m = document.querySelector('#board-map').getScreenCTM(), { vertices } = IT.Board.topoOf(IT.game.state);
      const ends = [...document.querySelectorAll('.port-access .access-ring')].map(n => { const r = n.getBoundingClientRect(), x = (r.x + r.width / 2 - m.e) / m.a, y = (r.y + r.height / 2 - m.f) / m.d; return vertices.findIndex(v => Math.hypot(v.x - x, v.y - y) < 2); });
      return [[...document.querySelectorAll('.is-lit')].map(n => n.dataset.port || 'wreck ' + n.dataset.wreck).join(), ends.sort((a, b) => a - b)];
    });
    for (const [q, name, ends] of [['[data-port="2"]', '2', [46, 52]], ['[data-wreck="1"]', 'wreck 1', [48, 49]]]) for (const part of ['.port-plate', '.port-ship']) {
      const { x, y } = await g.at(`${q} ${part}`);
      await g.page.mouse.move(x, y);
      assert.deepEqual(await lit(), [name, ends], q + part);
      assert.equal(await g.page.evaluate(([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor, [x, y]), 'pointer');
      await g.page.mouse.move(5, 5);
      assert.deepEqual(await lit(), ['', []]);
    }
    await g.page.focus('[data-port="0"]');
    await g.key('ArrowRight');
    assert.deepEqual(await lit(), ['1', [50, 51]], 'and with the keys');
    const sea = await g.page.evaluate(() => [...document.querySelectorAll('.map-sea *')].filter(n => getComputedStyle(n).pointerEvents !== 'none').length);
    assert.equal(sea, 0);
  });

  check('a finger on a port shows the corners too, for a moment longer than the dialog', PHONE, async g => {
    await g.stage(shore());
    const { x, y } = await g.at('[data-port="2"] .port-plate');
    await g.page.touchscreen.tap(x, y);
    assert.equal(await g.title(), 'Ore port');
    assert.equal(await g.page.evaluate(() => document.querySelectorAll('.is-lit .port-plate, .port-access .access-ring').length), 3);
    assert.equal(await g.page.evaluate(() => { document.querySelector('dialog [data-do="close"]').click(); return document.querySelectorAll('.is-lit').length; }), 1);
    await g.page.waitForFunction(() => !document.querySelector('.is-lit, .port-access'));
  });

  for (const [name, device, least, most] of [['a computer', { viewport: { width: 1440, height: 900 } }, 12, 24], ['a phone', PHONE, 10, 20]]) {
    check(`on ${name} the ratio is ${least} to ${most} pixels high at every zoom, and the ships show as much as fits`, device, async g => {
      for (const tiles of [19, 91]) {
        await g.page.evaluate(tiles => { Object.assign(IT.game.settings, { players: 4, map: 'custom', tiles, wrecks: true, opening: 'quick' }); IT.game.nextSeed = 3; IT.game.newGame(); IT.game.hold(true); }, tiles);
        const seen = new Set();
        for (let i = 0; i < 9; i++) {
          const now = await g.page.evaluate(() => {
            const shows = q => [...document.querySelectorAll('.port')].filter(p => getComputedStyle(p.querySelector(q)).display !== 'none').length, all = document.querySelectorAll('.port').length;
            return { pixels: IT.Camera.pixels(), fonts: [...document.querySelectorAll('.port-sign text')].map(n => 13.5 * n.getScreenCTM().a), levels: ['.ship-far', '.ship-usual', '.ship-more'].map(q => shows(q) / all).join() };
          });
          assert.ok(now.fonts.every(f => f >= least - .05 && f <= most + .05), `${tiles} tiles at ${now.pixels}: ${now.fonts[0]}`);
          assert.equal(now.levels, now.pixels < .85 ? '1,0,0' : now.pixels > 1.7 ? '0,1,1' : '0,1,0');
          seen.add(now.levels);
          if (await g.page.evaluate(() => document.querySelector('[data-do="zoom:in"]').hasAttribute('aria-disabled'))) break;
          await g.press('zoom:in');
          await g.page.waitForFunction(() => !document.querySelector('.is-moving'));
        }
        assert.ok(seen.size >= 2 && seen.has('0,1,1'), 'from plain to rich');
      }
    });
  }

  check('ships float, but not while something lies over the map, and never for those who want no motion', { reducedMotion: 'no-preference' }, async g => {
    await g.stage(shore());
    const ship = () => g.page.evaluate(() => { const { animationName, animationPlayState } = getComputedStyle(document.querySelector('.port-ship')); return [animationName, animationPlayState]; });
    assert.deepEqual(await ship(), ['port-float', 'running']);
    await g.press('rules');
    assert.deepEqual(await ship(), ['port-float', 'paused']);
    await g.press('close');
    await g.page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal((await ship())[0], 'none');
  });
});

describe('Ports with other people', () => {
  story('a guest trades at a port and at a wreck, and everybody sees it', async ({ table }) => {
    const [ayla, ben] = await table('Ayla', 'Ben'), people = [{ name: 'Ayla', human: true }, { name: 'Ben', human: true }];
    const wreck = { edge: path(52, 53), give: { res: 'ore', n: 2 }, get: { res: 'sheep', n: 2 }, done: [] };
    await stage(ayla, move(middle(1, { ports: [{ edge: path(50, 51), kind: 'grain' }], wrecks: [wreck] }, [THREE, THREE], people), 1, 32, 50, [32, 41], [50, 53]));
    await ben.page.reload();      // the shore is sent only with the first look at a game
    await ben.until(() => IT.game.state.ports.length === 1 && !!document.querySelector('.port.is-mine'));
    await ayla.until(() => !!document.querySelector('.port.is-open:not(.is-mine)'));
    assert.match(await ayla.run(() => document.querySelector('.port').getAttribute('aria-label')), /Open to Ben/);

    await ben.press('trade');
    await ben.page.click('label:has(input[name="give"][value="grain"])');
    await ben.page.click('label:has(input[name="take"][value="ore"])');
    await ben.page.click('dialog [data-do="market"]');
    await ben.until(() => IT.game.state.players[1].hand.ore === 4);
    await ben.reads('You traded 2 grain for 1 ore at the grain port.');
    await ayla.reads('Ben traded 2 grain for 1 ore at the grain port.');
    await ben.page.click('dialog [data-do="close"]');
    await ben.sees(null);

    await ben.run(() => IT.PortArt.inspect('wreck', 0));
    await ben.press('wreck:0');
    await ben.until(() => /You took 2 sheep/.test(document.querySelector('dialog .progress').textContent));
    await ayla.reads('Ben traded 2 ore for 2 sheep at a shipwreck.');
    const real = await ayla.state(), view = await ben.state();
    assert.deepEqual([real.players[1].hand.ore, real.players[1].hand.sheep, real.wrecks[0].done], [2, 5, [1]]);
    assert.deepEqual([view.wrecks, view.ports, view.players[1].hand], [real.wrecks, real.ports, real.players[1].hand]);

    // His own page refuses a second time. A page that does not is refused by the host.
    assert.match((await ben.run(() => IT.game.act({ type: 'wreckTrade', wreck: 0, player: 1 }))).error, /in this round/);
    await ben.run(() => { IT.Rules.validate = () => null; return IT.game.act({ type: 'wreckTrade', wreck: 0, player: 1 }); });
    await ben.until(() => /in this round/.test(document.querySelector('#toasts').textContent + document.querySelector('dialog').textContent));
    assert.deepEqual((await ayla.state()).players[1].hand, real.players[1].hand);

    // The next round brings a new offer, the same one for both.
    await ayla.run(() => { IT.game.actFor(1, { type: 'endTurn' }); });
    await ben.until(() => !IT.game.state.wrecks[0].done.length);
    assert.deepEqual((await ben.state()).wrecks, (await ayla.state()).wrecks);
    await ben.reads('The tide brings new offers to the shipwrecks.');
  });
});
