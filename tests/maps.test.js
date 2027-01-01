/* maps.test.js: the islands. Their geometry at every size, and what the abundance slider and its two switches promise.
 *
 * Run with: node --test tests/maps.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./load.js');

const IT = load();
const { Board: B, RESOURCES: RES } = IT;

const SIZES = [19, 28, 37, 50, 61, 76, 91], PRESETS = IT.ABUNDANCE.map(([at]) => at), SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const SWITCHES = [[true, true], [true, false], [false, true], [false, false]].map(([apart, fair]) => ({ apart, fair }));
const KNOWN = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

const house = (tiles, more) => ({ ...IT.DEFAULT_SETTINGS, map: 'custom', tiles, ...more });
const island = (tiles, more, seed) => B.generate(house(tiles, more), seed).tiles;
const numbers = tiles => tiles.filter(t => t.token).map(t => t.token).sort((a, b) => a - b);
const total = list => list.reduce((a, b) => a + b, 0);
const produce = tiles => total(tiles.map(t => B.pips(t.token)));
const isHot = t => t.token === 6 || t.token === 8;
const hotPairs = tiles => total(B.topoFor(tiles.length).hexes.map(h => h.neighbors.filter(n => n > h.id && isHot(tiles[h.id]) && isHot(tiles[n])).length));
const means = tiles => RES.map(r => { const own = tiles.filter(t => t.terrain === r); return produce(own) / own.length; });
const gap = tiles => Math.max(...means(tiles)) - Math.min(...means(tiles));
const average = (list, of) => total(list.map(of)) / list.length;

/* Calls back for every preset, size and position of the switches. */
function everywhere(check) {
  for (const size of SIZES) for (const abundance of PRESETS) for (const switches of SWITCHES) {
    check({ size, abundance, ...switches, label: JSON.stringify({ size, abundance, ...switches }) });
  }
}

/* ---- Geometry ------------------------------------------------------------------------------- */

test('every size from 19 to 91 is one island with one shore around it', () => {
  for (let size = 19; size <= 91; size++) {
    const { hexes, vertices, edges, coast } = B.topoFor(size);
    assert.equal(hexes.length, size);
    assert.equal(new Set(hexes.map(h => h.q + ',' + h.r)).size, size, 'no tile twice');
    assert.equal(vertices.length - edges.length + hexes.length, 1, size + ' tiles without a hole');

    const reached = new Set([0]);
    for (const id of reached) for (const n of hexes[id].neighbors) reached.add(n);
    assert.equal(reached.size, size, size + ' tiles in one piece');

    for (const h of hexes) {
      assert.deepEqual([new Set(h.vertices).size, new Set(h.edges).size], [6, 6]);
      assert.ok(h.neighbors.every(n => hexes[n].neighbors.includes(h.id)));
    }
    for (const v of vertices) assert.ok(v.adj.every(n => vertices[n].adj.includes(v.id)) && v.edges.length === v.adj.length);

    assert.deepEqual([...coast].sort((a, b) => a - b), edges.filter(e => e.hexes.length === 1).map(e => e.id), 'the whole coast, each path once');
    coast.forEach((id, i) => {
      const e = edges[id], next = edges[coast[(i + 1) % coast.length]];
      assert.ok([e.a, e.b].some(v => v === next.a || v === next.b), 'the walk along the coast has no jumps and ends where it began');
    });
  }
});

test('the named sizes, the size that suits the players, and limits for a custom size', () => {
  const size = settings => B.tilesFor({ ...IT.DEFAULT_SETTINGS, ...settings });
  assert.deepEqual(['small', 'standard', 'large', 'huge', 'massive'].map(map => size({ map })), [19, 19, 37, 61, 91]);
  assert.deepEqual([2, 3, 4, 5, 6, 7].map(players => size({ map: 'auto', players })), [19, 19, 19, 37, 61, 91]);
  assert.deepEqual([5, 19, 44, 91, 500].map(tiles => size({ map: 'custom', tiles })), [19, 19, 44, 91, 91]);
  assert.equal(size({ map: 'massive', board: 'charted' }), 19);
});

/* ---- Numbers -------------------------------------------------------------------------------- */

test('every preset, size and switch: terrain in its shares, legal numbers, and the same island for the same seed', () => {
  everywhere(({ size, abundance, apart, fair, label }) => {
    for (const seed of SEEDS.slice(0, 3)) {
      const tiles = island(size, { abundance, apart, fair }, seed), barrens = Math.round(size / 19), land = size - barrens;
      assert.equal(tiles.length, size, label);
      assert.equal(tiles.filter(t => t.terrain === 'barrens').length, barrens, label);
      for (const r of RES) {
        const due = land * IT.TERRAIN_COUNTS[r] / 18;
        assert.ok(Math.abs(tiles.filter(t => t.terrain === r).length - due) < 1, `${label} ${r}`);
      }
      for (const t of tiles) {
        if (t.terrain === 'barrens') assert.equal(t.token, null, label);
        else assert.ok(Number.isInteger(t.token) && t.token >= 2 && t.token <= 12 && t.token !== 7, `${label} ${t.token}`);
      }
      assert.deepEqual(island(size, { abundance, apart, fair }, seed), tiles, label);
    }
    assert.notDeepEqual(island(size, { abundance, apart, fair }, 1), island(size, { abundance, apart, fair }, 2), label);
  });
});

test('Classic on 19 tiles deals exactly the known numbers, and close to them on larger islands', () => {
  for (const switches of SWITCHES) {
    for (const seed of SEEDS) assert.deepEqual(numbers(island(19, { abundance: 25, ...switches }, seed)), KNOWN);
    for (const size of SIZES) {
      const tiles = island(size, { abundance: 25, ...switches }, 1), dealt = numbers(tiles);
      assert.equal(B.plenty(house(size, { abundance: 25, ...switches }), tiles), 1);
      for (const n of new Set(KNOWN)) {
        const due = KNOWN.filter(k => k === n).length * dealt.length / 18, has = dealt.filter(k => k === n).length;
        assert.ok(Math.abs(has - due) <= 1.5, `${size} tiles: ${has} times ${n} instead of ${due}`);
      }
    }
  }
});

test('the presets do what their names say', () => {
  everywhere(({ size, abundance, apart, fair, label }) => {
    const dealt = numbers(island(size, { abundance, apart, fair }, 1)), share = list => dealt.filter(n => list.includes(n)).length / dealt.length;
    const rare = share([2, 3, 11, 12]), good = share([4, 5, 6, 8, 9, 10]), best = share([5, 6, 8, 9]);      // Classic has a third, two thirds and 4 of 9
    if (abundance === 0) assert.ok(rare > 0.5 && best < 0.3, label);
    if (abundance === 50) assert.ok(rare < 0.25 && best > 0.55, label);
    if (abundance === 75) assert.ok(good > 0.9 && best > 0.7, label);
    if (abundance === 100) assert.ok(good === 1 && best > 0.9, label);
    const low = share([2, 3, 4, 5, 6]);
    assert.ok(Math.abs(low - 0.5) < 0.12, `${label}: numbers below and above 7 are balanced, ${low}`);
  });
});

test('the production grows all along the slider, in small steps, and plenty() knows it', () => {
  for (const size of SIZES) for (const apart of [true, false]) {
    const at = abundance => B.plenty(house(size, { abundance, apart }), size), steps = Array.from({ length: 101 }, (_, a) => at(a));
    for (let a = 1; a <= 100; a++) {
      assert.ok(steps[a] >= steps[a - 1], `${size} tiles at ${a}`);
      assert.ok(steps[a] - steps[a - 1] < 0.08, `${size} tiles: a jump of ${steps[a] - steps[a - 1]} at ${a}`);
    }
    const wait = size < 30 ? 10 : 5;        // a small island has only some twenty changes to spread over the slider
    for (let a = wait; a <= 100; a++) assert.ok(steps[a] > steps[a - wait], `${size} tiles: ${wait} steps up to ${a} change nothing`);
    const [scarce, classic, abundant, frenzy, crazy] = PRESETS.map(at);
    assert.ok(scarce > 0.7 && scarce < 0.8);
    assert.equal(classic, 1);
    assert.ok(abundant > 1.1 && frenzy > abundant + 0.05 && crazy > frenzy + 0.05 && crazy > 1.28 && crazy < 1.45);
  }
  everywhere(({ size, abundance, apart, fair, label }) => {
    const settings = house(size, { abundance, apart, fair }), { tiles } = B.generate(settings, 3), classic = B.generate({ ...settings, abundance: 25 }, 3).tiles;
    for (const plenty of [B.plenty(settings, size), B.plenty(settings, tiles), B.plenty(settings)]) assert.ok(Math.abs(plenty - produce(tiles) / produce(classic)) < 1e-9, label);
  });
  const charted = { ...IT.DEFAULT_SETTINGS, board: 'charted', abundance: 90 };
  assert.deepEqual([B.plenty(charted), B.plenty(charted, 19), B.plenty(charted, B.generate(charted, 1).tiles)], [1, 1, 1]);
});

test('while the slider moves the land stays, and a tile keeps its number or takes the next better one', () => {
  for (const size of [19, 37, 91]) for (const switches of SWITCHES) {
    let before = B.generate(house(size, { ...switches, wrecks: true, abundance: 0 }), 5), changed = 0;
    for (let abundance = 1; abundance <= 100; abundance++) {
      const now = B.generate(house(size, { ...switches, wrecks: true, abundance }), 5);
      assert.deepEqual([now.ports, now.wrecks.map(w => w.edge)], [before.ports, before.wrecks.map(w => w.edge)], 'the shore stays too');
      now.tiles.forEach((t, i) => {
        const was = before.tiles[i];
        assert.equal(t.terrain, was.terrain);
        if (t.token === was.token) return;
        changed++;
        assert.ok(B.pips(t.token) > B.pips(was.token) && (t.token < 7) === (was.token < 7), `${was.token} became ${t.token}`);
      });
      before = now;
    }
    assert.ok(changed > size, 'most tiles change on the way');
  }
});

/* ---- The two switches ------------------------------------------------------------------------- */

test('with the first switch on, a 6 or 8 never touches another: at every size and place of the slider', () => {
  for (let size = 19; size <= 91; size++) for (const fair of [true, false]) for (const abundance of [...PRESETS, size]) for (const seed of [size, 1000 + size]) {
    assert.equal(hotPairs(island(size, { abundance, apart: true, fair }, seed)), 0, JSON.stringify({ size, fair, abundance, seed }));
  }
  for (const fair of [true, false]) assert.ok(total(SEEDS.map(seed => hotPairs(island(37, { apart: false, fair }, seed)))) > 0, 'with the switch off they may');
});

test('with the second switch on, all resources have about the same numbers', () => {
  for (const size of SIZES) for (const apart of [true, false]) for (const abundance of [...PRESETS, 12, 40, 62, 90]) {
    const even = SEEDS.map(seed => island(size, { abundance, apart, fair: true }, seed)), wild = SEEDS.map(seed => island(size, { abundance, apart, fair: false }, seed));
    const label = JSON.stringify({ size, apart, abundance }), most = Math.max(...even.map(gap));
    assert.ok(most <= (size < 30 ? 0.8 : 0.5), `${label}: a difference of ${most} pips per tile`);
    assert.ok(average(even, gap) < 0.75 * average(wild, gap), label);
  }
});

test('with the second switch on, terrain does not clump and no corner is far too good', () => {
  for (const size of SIZES) for (const apart of [true, false]) for (const seed of SEEDS) {
    const { hexes, vertices } = B.topoFor(size), tiles = island(size, { apart, fair: true }, seed);
    for (const h of hexes) {
      const same = h.neighbors.filter(n => tiles[n].terrain === tiles[h.id].terrain).length;
      assert.ok(same <= (tiles[h.id].terrain === 'barrens' ? 0 : 1), `${size} tiles, seed ${seed}: ${same + 1} times ${tiles[h.id].terrain}`);
    }
    const best = Math.max(...vertices.map(v => produce(v.hexes.map(id => tiles[id]))));
    assert.ok(best <= 13, `${size} tiles, seed ${seed}: a corner with ${best} pips`);
  }
});

/* ---- Robust and quick --------------------------------------------------------------------------- */

test('settings that lack something, or hold nonsense, still give an island', () => {
  for (const settings of [{}, { players: 4 }, { players: 7 }, { board: 'shuffled', players: 3 }, { map: 'nowhere', players: 5 }, { map: 'custom' }, { map: 'custom', tiles: 'many' }]) {
    const { tiles } = B.generate(settings, 9);
    assert.equal(tiles.length, B.tilesFor(settings));
    assert.equal(B.plenty(settings, tiles), 1, 'Classic, unless they say otherwise');
    assert.equal(hotPairs(tiles), 0);
  }
  for (const abundance of [undefined, null, NaN, 'much']) assert.deepEqual(island(19, { abundance }, 4), island(19, { abundance: 25 }, 4));
  assert.deepEqual(island(19, { abundance: -50 }, 4), island(19, { abundance: 0 }, 4));
  assert.deepEqual(island(19, { abundance: 1e6 }, 4), island(19, { abundance: 100 }, 4));
  for (const seed of [0, -1, 2 ** 31, 2 ** 32 + 5]) assert.equal(island(37, {}, seed).length, 37);
});

test('an island of 91 tiles is ready before a finger on the slider notices', () => {
  island(91, {}, 1);
  const began = process.cpuUsage().user;
  for (let seed = 1; seed <= 20; seed++) island(91, { abundance: seed * 5 }, seed);
  const each = (process.cpuUsage().user - began) / 20000;
  assert.ok(each < 60, `${each.toFixed(1)} ms each`);
});
