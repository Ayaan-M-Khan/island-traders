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

  function deal(terrains, tokens) {
    let i = 0;
    return terrains.map(t => ({ terrain: t, token: t === 'barrens' ? null : tokens[i++] }));
  }

  /* Lower is fairer: counts neighbouring hot numbers, twin numbers and terrain clumps. */
  function unfairness(tiles) {
    let bad = 0;
    for (const h of topoFor(tiles.length).hexes) {
      const me = tiles[h.id];
      let same = 0;
      for (const n of h.neighbors) {
        const other = tiles[n];
        if (other.terrain === me.terrain) same++;
        if (n < h.id) continue;
        if (pips(me.token) === 5 && pips(other.token) === 5) bad += 3;
        if (me.token && me.token === other.token) bad += 1;
      }
      if (same > 1) bad += 1;
    }
    return bad;
  }

  /* A fixed layout, for people who want the same island every time. */
  const CHARTED_TERRAIN = ['ore', 'sheep', 'timber', 'grain', 'clay', 'sheep', 'clay', 'grain', 'timber', 'barrens',
    'timber', 'ore', 'timber', 'ore', 'grain', 'sheep', 'clay', 'grain', 'sheep'];
  const CHARTED_TOKENS = [10, 2, 9, 12, 6, 4, 10, 9, 11, 3, 8, 8, 3, 4, 5, 5, 6, 11];

  /* The same settings and seed always give the same island, here and in the browser of a guest. */
  function generate(settings, seed) {
    if (settings.board === 'charted') {
      const land = deal(CHARTED_TERRAIN, CHARTED_TOKENS);
      return { tiles: land, ...IT.Ports.place(topo, land, settings, { seed: 1 }) };
    }
    const rng = { seed }, tiles = tilesFor(settings), pick = list => [].concat(...Array(Math.ceil(tiles / 18)).fill(list));
    const wild = Math.round(tiles / 19), types = Object.keys(IT.TERRAIN_COUNTS).filter(t => t !== 'barrens');
    const land = pick(types.flatMap(t => Array(IT.TERRAIN_COUNTS[t]).fill(t))).slice(0, tiles - wild);
    const pool = [...land, ...Array(wild).fill('barrens')], tokens = pick(IT.TOKENS).slice(0, tiles - wild);
    const roll = () => deal(shuffle(pool, rng), shuffle(tokens, rng));
    let best = roll(), score = settings.apart || settings.fair ? unfairness(best) : 0;
    for (let tries = 0; score > 0 && tries < 3000; tries++) {
      const next = roll(), s = unfairness(next);
      if (s < score) { best = next; score = s; }
    }
    return { tiles: best, ...IT.Ports.place(topoFor(tiles), best, settings, rng) };
  }

  IT.Board = { topo, topoFor, topoOf, tilesFor, generate, pips, unfairness, nextRandom, shuffle };
})(globalThis.IT = globalThis.IT || {});
