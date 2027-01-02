/* board.js: hex geometry and board generation.
 *
 * The geometry (which corner touches which tile, which path joins which corners) depends on
 * nothing but the number of tiles. topoFor(tiles) computes it once for each size, and topoOf(state)
 * is the one of a game. Tiles, corners and paths are always called by their index in it.
 * A generated board is { tiles, ports, wrecks }:
 *   tiles    [{ terrain, token }], in the order of topo.hexes
 *   ports    [{ edge, kind }], where kind is 'any' or a resource. The two ends of the path give access
 *   wrecks   [{ edge, give: { res, n }, get: { res, n }, done: [player ids] }], see trading.js
 */
(function (IT) {
  'use strict';

  const SIZE = 60;      // hex radius in SVG units

  /* Small seeded random generator (mulberry32). The seed lives in the holder object, so
   * the random stream is part of the saved game. */
  function nextRandom(holder) {
    holder.seed = (holder.seed + 0x6D2B79F5) | 0;
    let t = holder.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function shuffle(list, holder) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(holder) * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* The tiles nearest to the centre. 19, 37, 61 and 91 of them make a perfect hexagon, and every other number
   * a round island in one piece, because each tile has a neighbour that is nearer. */
  function nearest(tiles) {
    const all = [], far = ({ q, r }) => q * q + q * r + r * r, turn = ({ q, r }) => Math.atan2(r, q + r / 2);
    for (let r = -6; r <= 6; r++) for (let q = -6; q <= 6; q++) if (Math.abs(q + r) <= 6) all.push({ q, r });
    return all.sort((a, b) => far(a) - far(b) || turn(a) - turn(b)).slice(0, tiles).sort((a, b) => a.r - b.r || a.q - b.q);
  }

  /* Build hexes, vertices (corners) and edges (paths) with cross references. */
  function buildTopology(tiles) {
    const hexes = [], vertices = [], edges = [];
    const vertexByKey = new Map(), edgeByKey = new Map();

    for (const { q, r } of nearest(tiles)) {
      hexes.push({
        id: hexes.length, q, r,
        x: SIZE * Math.sqrt(3) * (q + r / 2), y: SIZE * 1.5 * r,
        vertices: [], edges: [], neighbors: []
      });
    }

    for (const h of hexes) {
      for (let i = 0; i < 6; i++) {
        const angle = Math.PI / 180 * (60 * i - 90);
        const x = h.x + SIZE * Math.cos(angle), y = h.y + SIZE * Math.sin(angle);
        const key = Math.round(x) + ',' + Math.round(y);
        let v = vertexByKey.get(key);
        if (!v) {
          v = { id: vertices.length, x, y, hexes: [], edges: [], adj: [] };
          vertices.push(v);
          vertexByKey.set(key, v);
        }
        v.hexes.push(h.id);
        h.vertices.push(v.id);
      }
      for (let i = 0; i < 6; i++) {
        const a = Math.min(h.vertices[i], h.vertices[(i + 1) % 6]);
        const b = Math.max(h.vertices[i], h.vertices[(i + 1) % 6]);
        const key = a + '-' + b;
        let e = edgeByKey.get(key);
        if (!e) {
          e = { id: edges.length, a, b, hexes: [] };
          edges.push(e);
          edgeByKey.set(key, e);
          vertices[a].edges.push(e.id); vertices[b].edges.push(e.id);
          vertices[a].adj.push(b); vertices[b].adj.push(a);
        }
        e.hexes.push(h.id);
        h.edges.push(e.id);
      }
    }
    for (const e of edges) {
      if (e.hexes.length === 2) {
        hexes[e.hexes[0]].neighbors.push(e.hexes[1]);
        hexes[e.hexes[1]].neighbors.push(e.hexes[0]);
      }
    }
    return { size: SIZE, hexes, vertices, edges, coast: walk(vertices, edges) };
  }

  /* The paths along the shore, in walking order. */
  function walk(vertices, edges) {
    const shore = new Set(edges.filter(e => e.hexes.length === 1).map(e => e.id)), order = [];
    for (let e = edges[[...shore][0]], v = e.b; e; v = e.a === v ? e.b : e.a) {
      order.push(e.id);
      shore.delete(e.id);
      const next = vertices[v].edges.find(id => shore.has(id));
      e = next === undefined ? null : edges[next];
      if (!e) break;
    }
    return order;
  }

  const known = new Map();
  function topoFor(tiles) {
    if (!known.has(tiles)) known.set(tiles, buildTopology(tiles));
    return known.get(tiles);
  }
  const topoOf = state => topoFor(state.tiles.length);
  const topo = topoFor(19);

  /* How many tiles a game with these settings has. */
  function tilesFor({ map = 'standard', tiles, players, board }) {
    if (board === 'charted') return 19;
    if (map === 'custom') return Math.max(IT.TILES.least, Math.min(IT.TILES.most, Math.round(tiles) || 19));
    return (IT.MAPS[map] || IT.MAPS[IT.SUITS[players]] || IT.MAPS.standard).tiles;
  }

  /* Dots on a token: how many of the 36 dice combinations roll it. */
  const pips = n => (n ? 6 - Math.abs(7 - n) : 0);

  /* ---- The numbers ------------------------------------------------------------------------
   *
   * Every island has a ranking of its productive tiles, from the one that always gets a very good number to the one
   * that always gets a rare one. Resource Abundance says how many of them get at least 2, 3, 4 and 5 pips. So the
   * slider never deals anew: while it moves, the land stays and every tile keeps its number or takes the next one. */

  /* Tiles with at least 2, 3, 4 and 5 pips, out of 18, at each place of IT.ABUNDANCE. */
  const SHARES = [[0, 13, 7, 4, 2], [25, 16, 12, 8, 4], [50, 17, 15, 11, 6], [75, 18, 17, 14, 8], [100, 18, 18, 17, 10]];
  /* No more than about a third of an island can be 6 or 8 if none of them may touch. Whatever is too much becomes a 5 or a 9. */
  const APART = [[0, 2], [25, 4], [50, 5], [75, 5.3], [100, 5.6]];
  const KINDS = Object.keys(IT.TERRAIN_COUNTS).filter(t => t !== 'barrens');

  const between = (rows, x, column) => {
    const i = Math.max(1, rows.findIndex(row => row[0] >= x)), [a, b] = [rows[i - 1], rows[i]];
    return a[column] + (b[column] - a[column]) * (x - a[0]) / (b[0] - a[0]);
  };

  /* What the numbers depend on. Settings from before this version lack some of it. */
  function wishes(settings) {
    const { abundance, apart, fair } = { ...IT.DEFAULT_SETTINGS, ...settings }, value = Number(abundance ?? NaN);
    return { abundance: Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : IT.DEFAULT_SETTINGS.abundance, apart: Boolean(apart), fair: Boolean(fair) };
  }

  /* The pips of every rank, best first, for so many productive tiles. */
  function ladder(land, abundance, apart) {
    const least = [1, 2, 3, 4].map(c => Math.round((c === 4 && apart ? between(APART, abundance, 1) : between(SHARES, abundance, c)) * land / 18));
    return Array.from({ length: land }, (_, rank) => 1 + least.filter(n => rank < n).length);
  }

  const sum = list => list.reduce((a, b) => a + b, 0);
  const barren = tiles => Math.round(tiles / 19);

  /* How much an island produces compared with the classic numbers on the same land: 1 is the same. `tiles` is a
   * finished island, or a number of tiles for what is to be expected there. Without it, the settings say how many. */
  function plenty(settings, tiles) {
    if (Array.isArray(tiles)) return sum(tiles.map(t => pips(t.token))) / sum(ladder(tiles.filter(t => t.token).length, 25, false));
    if (settings && settings.board === 'charted') return 1;
    const count = tiles || tilesFor(settings || {}), land = count - barren(count), { abundance, apart } = wishes(settings);
    return sum(ladder(land, abundance, apart)) / sum(ladder(land, 25, false));
  }

  /* The terrains of an island in random places, in the shares of IT.TERRAIN_COUNTS. Who gets the odd tile is up to the seed. */
  function terrains(tiles, rng) {
    const land = tiles - barren(tiles), exact = t => IT.TERRAIN_COUNTS[t] * land / 18, pool = Array(tiles - land).fill('barrens');
    for (const t of KINDS) pool.push(...Array(Math.floor(exact(t))).fill(t));
    const odd = shuffle(KINDS, rng).sort((a, b) => exact(b) % 1 - exact(a) % 1);
    return shuffle(pool.concat(odd.slice(0, tiles - pool.length)), rng);
  }

  const any = (n, rng) => Math.floor(nextRandom(rng) * n);

  /* Swaps tiles until no terrain lies in a clump of three or more, as far as that is possible. Barrens do not touch at all. */
  function spread(hexes, terrain, rng) {
    const clump = h => Math.max(0, h.neighbors.filter(n => terrain[n] === terrain[h.id]).length - (terrain[h.id] === 'barrens' ? 0 : 1));
    const around = h => clump(h) + sum(h.neighbors.map(n => clump(hexes[n])));
    const swap = (a, b) => { [terrain[a.id], terrain[b.id]] = [terrain[b.id], terrain[a.id]]; };
    let bad = hexes.filter(clump);
    for (let tries = hexes.length * 40; bad.length && tries > 0; tries--) {
      const a = bad[any(bad.length, rng)], b = hexes[any(hexes.length, rng)];
      if (terrain[a.id] === terrain[b.id]) continue;
      const before = around(a) + around(b);
      swap(a, b);
      if (around(a) + around(b) > before) swap(a, b); else bad = hexes.filter(clump);
    }
  }

  /* `count` tiles of which no two touch, or null if this attempt got stuck. A tile with one neighbor in the set can take its place,
   * which makes room somewhere else. */
  function loners(hexes, land, count, rng) {
    const chosen = new Set();
    for (let tries = land.length * 40; chosen.size < count && tries > 0; tries--) {
      const id = land[any(land.length, rng)];
      if (chosen.has(id)) continue;
      const near = hexes[id].neighbors.filter(n => chosen.has(n));
      if (near.length > 1) continue;
      if (near.length) chosen.delete(near[0]);
      chosen.add(id);
    }
    return chosen.size === count ? [...chosen] : null;
  }

  /* Every third tile, in a regular pattern. One of its three positions always has room for a third of the land. */
  function pattern(hexes, land, count, rng) {
    const sets = [0, 1, 2].map(k => land.filter(id => (((hexes[id].q - hexes[id].r - k) % 3) + 3) % 3 === 0));
    return shuffle(sets.sort((a, b) => b.length - a.length)[0], rng).slice(0, count);
  }

  /* The tiles that may ever get a 6 or an 8. With `fair`, a set that has its share of every resource. */
  function hotspots(hexes, land, terrain, count, fair, rng) {
    let best = null, least = Infinity;
    for (let tries = 0; tries < 12 && (!best || (fair && least > 0)); tries++) {
      const set = loners(hexes, land, count, rng);
      if (!set) continue;
      const off = sum(KINDS.map(t => {
        const has = set.filter(id => terrain[id] === t).length, due = land.filter(id => terrain[id] === t).length * count / land.length;
        return Math.max(0, Math.abs(has - due) - 0.99);
      }));
      if (off < least) { best = set; least = off; }
    }
    return best || pattern(hexes, land, count, rng);
  }

  /* The ranking: a list of tile numbers, best first. */
  function ranking(topo, terrain, { apart, fair }, rng) {
    const { hexes, vertices } = topo, land = hexes.map(h => h.id).filter(id => terrain[id] !== 'barrens');
    const hot = apart ? Math.round(between(APART, 100, 1) * land.length / 18) : 0;
    const first = apart ? hotspots(hexes, land, terrain, hot, fair, rng) : [], taken = new Set(first);
    const order = [...shuffle(first, rng), ...shuffle(land.filter(id => !taken.has(id)), rng)];
    if (fair) balance(hexes, vertices, terrain, order, hot, rng);
    return order;
  }

  /* Swaps ranks until all resources have about the same numbers and no corner or region is much richer than the others,
   * all along the slider. The first `hot` tiles stay apart from each other. A slider waits for this, so what the
   * inner loop needs lies ready in flat lists by tile. */
  function balance(hexes, vertices, terrain, order, hot, rng) {
    const land = order.length, steps = [0, 12, 25, 37, 50, 62, 75, 87, 100].map(at => ladder(land, at, hot > 0)), count = steps.length;
    const means = steps.map(step => sum(step) / land), heat = order.map((_, r) => sum(steps.map(step => step[r])) / count), mean = sum(heat) / land;
    const kind = terrain.map(t => KINDS.indexOf(t)), size = KINDS.map(t => terrain.filter(x => x === t).length), total = KINDS.map(() => Array(count).fill(0));
    const rank = Array(hexes.length).fill(Infinity), warm = Array(hexes.length).fill(0);
    order.forEach((id, r) => {
      rank[id] = r;
      warm[id] = heat[r];
      steps.forEach((step, p) => { total[kind[id]][p] += step[r]; });
    });
    const corners = hexes.map(h => h.vertices.map(v => vertices[v].hexes).filter(list => list.length === 3));
    const regions = hexes.map(h => [h.id, ...h.neighbors].filter(n => kind[n] >= 0));

    function uneven(k) {
      let bad = 0;
      for (let p = 0; p < count; p++) { const off = total[k][p] / size[k] - means[p]; bad += off * off; }
      return 2 * size[k] * bad;
    }
    function crowded(id) {
      let bad = 0, near = 0;
      for (const [a, b, c] of corners[id]) {
        const over = warm[a] + warm[b] + warm[c] - 3 * mean - 1.5;
        if (over > 0) bad += over * over;
      }
      for (const n of regions[id]) near += warm[n];
      const off = Math.abs(near / regions[id].length - mean) - 0.5;
      return off > 0 ? bad + 4 * off * off : bad;
    }
    const cost = (a, b) => crowded(a) + crowded(b) + uneven(kind[a]) + (kind[a] === kind[b] ? 0 : uneven(kind[b]));
    function swap(a, b) {
      const ra = rank[a], rb = rank[b], from = total[kind[a]], to = total[kind[b]];
      rank[a] = rb; rank[b] = ra;
      order[rb] = a; order[ra] = b;
      warm[a] = heat[rb]; warm[b] = heat[ra];
      for (let p = 0; p < count; p++) { const gain = steps[p][rb] - steps[p][ra]; from[p] += gain; to[p] -= gain; }
    }
    for (let tries = 1000 + land * 60; tries > 0; tries--) {
      const r = any(land, rng), other = any(land, rng), a = order[Math.min(r, other)], b = order[Math.max(r, other)];
      if (a === b || (rank[a] < hot && rank[b] >= hot && hexes[b].neighbors.some(n => n !== a && rank[n] < hot))) continue;
      const before = cost(a, b);
      swap(a, b);
      if (cost(a, b) > before) swap(a, b);
    }
  }

  /* A fixed layout, for people who want the same island every time. */
  const CHARTED_TERRAIN = ['ore', 'sheep', 'timber', 'grain', 'clay', 'sheep', 'clay', 'grain', 'timber', 'barrens',
    'timber', 'ore', 'timber', 'ore', 'grain', 'sheep', 'clay', 'grain', 'sheep'];
  const CHARTED_TOKENS = [10, 2, 9, 12, 6, 4, 10, 9, 11, 3, 8, 8, 3, 4, 5, 5, 6, 11];

  /* The same settings and seed always give the same island, here and in the browser of a guest. Land, numbers and shore
   * have random streams of their own, and none of them knows the abundance. */
  function generate(settings, seed) {
    if (settings.board === 'charted') {
      let i = 0;
      const land = CHARTED_TERRAIN.map(terrain => ({ terrain, token: terrain === 'barrens' ? null : CHARTED_TOKENS[i++] }));
      return { tiles: land, ...IT.Ports.place(topo, land, settings, { seed: 1 }) };
    }
    const count = tilesFor(settings), shape = topoFor(count), wish = wishes(settings), stream = n => ({ seed: seed + n * 0x3C6EF35F });
    const terrain = terrains(count, stream(0)), rng = stream(1);
    if (wish.fair) spread(shape.hexes, terrain, stream(2));
    const order = ranking(shape, terrain, wish, rng), steps = ladder(order.length, wish.abundance, wish.apart);
    // Ranks come in pairs, one for the numbers below 7 and one for those above, so both sides stay even.
    const low = [];
    for (let r = 0; r < order.length; r++) low.push(r % 2 ? !low[r - 1] : nextRandom(rng) < 0.5);
    const number = steps => {
      const tiles = terrain.map(t => ({ terrain: t, token: null }));
      order.forEach((id, r) => { tiles[id].token = low[r] ? 1 + steps[r] : 13 - steps[r]; });
      return tiles;
    };
    // Ports keep away from the best tiles of their own resource. Those of Classic decide, or the ships would sail about with the slider.
    const usual = wish.abundance === 25 ? steps : ladder(order.length, 25, wish.apart);
    return { tiles: number(steps), ...IT.Ports.place(shape, number(usual), settings, stream(3)) };
  }

  IT.Board = { topo, topoFor, topoOf, tilesFor, generate, plenty, pips, nextRandom, shuffle };
})(globalThis.IT = globalThis.IT || {});
