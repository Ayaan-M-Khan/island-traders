/* board.js: hex geometry and board generation.
 *
 * The geometry (which corner touches which tile, which path joins which corners) is the
 * same for every game, so it is computed once as `IT.Board.topo`. A generated board is
 * just a list of { terrain, token }, one per tile, in the same order as topo.hexes.
 */
(function (IT) {
  'use strict';

  const SIZE = 60;      // hex radius in SVG units
  const RADIUS = 2;     // rings around the centre tile: 2 gives 19 tiles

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

  /* Build hexes, vertices (intersections) and edges (paths) with cross references. */
  function buildTopology() {
    const hexes = [], vertices = [], edges = [];
    const vertexByKey = new Map(), edgeByKey = new Map();

    for (let r = -RADIUS; r <= RADIUS; r++) {
      for (let q = -RADIUS; q <= RADIUS; q++) {
        if (Math.abs(q + r) > RADIUS) continue;
        hexes.push({
          id: hexes.length, q, r,
          x: SIZE * Math.sqrt(3) * (q + r / 2), y: SIZE * 1.5 * r,
          vertices: [], edges: [], neighbors: []
        });
      }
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
    return { size: SIZE, hexes, vertices, edges };
  }

  const topo = buildTopology();

  /* Dots on a token: how many of the 36 dice combinations roll it. */
  const pips = n => (n ? 6 - Math.abs(7 - n) : 0);

  function deal(terrains, tokens) {
    let i = 0;
    return terrains.map(t => ({ terrain: t, token: t === 'barrens' ? null : tokens[i++] }));
  }

  /* Lower is fairer: counts neighbouring hot numbers, twin numbers and terrain clumps. */
  function unfairness(tiles) {
    let bad = 0;
    for (const h of topo.hexes) {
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
  const CHARTED_TERRAIN = ['ore', 'fiber', 'timber', 'grain', 'clay', 'fiber', 'clay', 'grain', 'timber', 'barrens',
    'timber', 'ore', 'timber', 'ore', 'grain', 'fiber', 'clay', 'grain', 'fiber'];
  const CHARTED_TOKENS = [10, 2, 9, 12, 6, 4, 10, 9, 11, 3, 8, 8, 3, 4, 5, 5, 6, 11];

  function generate(mode, seed) {
    if (mode === 'charted') return deal(CHARTED_TERRAIN, CHARTED_TOKENS);
    const rng = { seed };
    const pool = Object.entries(IT.TERRAIN_COUNTS).flatMap(([t, n]) => Array(n).fill(t));
    const roll = () => deal(shuffle(pool, rng), shuffle(IT.TOKENS, rng));
    let best = roll();
    if (mode === 'random') return best;
    // Balanced: keep dealing until nothing is unfair, or settle for the fairest deal seen.
    let score = unfairness(best);
    for (let tries = 0; score > 0 && tries < 3000; tries++) {
      const next = roll(), s = unfairness(next);
      if (s < score) { best = next; score = s; }
    }
    return best;
  }

  IT.Board = { topo, generate, pips, unfairness, nextRandom, shuffle };
})(globalThis.IT = globalThis.IT || {});
