/* ports.js: where ships trade. Ports and shipwrecks on the shore of an island.
 *
 * board.js calls place() at the end of generate(), with a random stream of its own, so the same seed
 * always gives the same shore. What a wreck offers changes with every round of a game: rules.js
 * calls tide() for that, with the random stream of the game.
 *
 * Every coast path faces one cell of water, as large as a tile. A ship lies in the middle of it, so
 * no two of them may share a cell. Ports are three or four paths apart. A wreck takes the free
 * path in the middle of a gap of four.
 */
(function (IT) {
  'use strict';

  const { nextRandom, shuffle, pips } = IT.Board;
  const TRIES = 60;       // the most attempts at something, of which the best one counts

  /* What a wreck may ask and give, from as good as a port that takes anything to very tempting. Nobody ever
   * gets more cards than they hand in, and never more than 2, which is all that a guest knows about the supply. */
  const DEALS = [[3, 1], [3, 1], [2, 1], [2, 1], [4, 2], [3, 2], [1, 1]];

  /* The middle of the water that a coast path looks at, and the same in one word. */
  function water(topo, edge) {
    const e = topo.edges[edge], a = topo.vertices[e.a], b = topo.vertices[e.b], land = topo.hexes[e.hexes[0]];
    return { x: a.x + b.x - land.x, y: a.y + b.y - land.y };
  }
  const cellOf = (topo, edge) => { const { x, y } = water(topo, edge); return Math.round(x) + ',' + Math.round(y); };

  const portsFor = coast => Math.floor(coast.length / 3.3);
  const wrecksFor = coast => Math.max(2, Math.round(coast.length / 13));

  /* Ports, as places in topo.coast: evenly round the island, but never at the same spots. `free` are the
   * places in the middle of the wide gaps. */
  function lay(coast, rng) {
    const n = portsFor(coast), wide = coast.length - 3 * n;
    const gaps = shuffle([...Array(n)].map((_, i) => (i < wide ? 4 : 3)), rng), taken = [], free = [];
    let at = Math.floor(nextRandom(rng) * coast.length);
    for (const gap of gaps) {
      taken.push(at % coast.length);
      if (gap === 4) free.push((at + 2) % coast.length);
      at += gap;
    }
    return { taken, free };
  }

  /* An island of an odd size has bays, where several paths look at the same water. Then it may take a few tries. */
  function berths(topo, rng) {
    const { coast } = topo;
    let best = null, least = Infinity;
    for (let i = 0; i < TRIES && least; i++) {
      const { taken, free } = lay(coast, rng), cells = new Set(taken.map(i => cellOf(topo, coast[i])));
      const open = free.filter(i => !cells.has(cellOf(topo, coast[i])));
      const bad = 10 * (taken.length - cells.size) + Math.max(0, wrecksFor(coast) - open.length);
      if (bad < least) { best = { taken, free: open }; least = bad; }
    }
    return best;
  }

  /* About four of nine take anything. The rest is shared out evenly among the resources. */
  function kindsFor(n, rng) {
    const own = Math.round(n * 5 / 9), all = shuffle(IT.RESOURCES, rng);
    return [...Array(n)].map((_, i) => (i < own ? all[i % all.length] : 'any'));
  }

  /* How good are the tiles of this resource at the two corners of a path? A port that takes ore at the best ore
   * of the island would give one player everything, so the numbers count more the better they are. */
  function riches(topo, tiles, edge, kind) {
    const { a, b } = topo.edges[edge], around = new Set([...topo.vertices[a].hexes, ...topo.vertices[b].hexes]);
    return [...around].reduce((sum, h) => sum + (tiles[h].terrain === kind ? 1 + pips(tiles[h].token) ** 2 : 0), 0);
  }

  /* Hand out the kinds: two of a kind are not neighbours, and none is right beside the best tiles of its own. */
  function assign(topo, tiles, edges, rng) {
    const kinds = kindsFor(edges.length, rng), rich = edges.map(edge => Object.fromEntries(IT.RESOURCES.map(r => [r, riches(topo, tiles, edge, r)])));
    let best = null, least = Infinity;
    for (let i = 0; i < TRIES && least; i++) {
      const next = shuffle(kinds, rng);
      const bad = next.reduce((sum, kind, i) => sum + (rich[i][kind] || 0) + (kind === next[(i + 1) % next.length] ? 30 : 0), 0);
      if (bad < least) { best = next; least = bad; }
    }
    return edges.map((edge, i) => ({ edge, kind: best[i] }));
  }

  /* New offers for these wrecks, which everybody may use again. Each one wants something else. */
  function tide(wrecks, rng) {
    const wanted = shuffle(IT.RESOURCES, rng), pick = list => list[Math.floor(nextRandom(rng) * list.length)];
    return wrecks.map(({ edge }, i) => {
      const res = wanted[i % wanted.length], [give, get] = pick(DEALS);
      return { edge, give: { res, n: give }, get: { res: pick(IT.RESOURCES.filter(r => r !== res)), n: get }, done: [] };
    });
  }

  /* `tiles` is the land with the numbers of Classic and `topo` its geometry. Both lists are described in board.js. The
   * ports are the same with and without wrecks. */
  function place(topo, tiles, settings, rng) {
    const { coast } = topo, { taken, free } = berths(topo, rng);
    const ports = assign(topo, tiles, taken.map(i => coast[i]), rng);
    if (!settings.wrecks) return { ports, wrecks: [] };
    const some = shuffle(free, rng).slice(0, wrecksFor(coast)).sort((a, b) => a - b);
    return { ports, wrecks: tide(some.map(i => ({ edge: coast[i] })), rng) };
  }

  /* Are these the ports and wrecks of a real game? A saved one may be damaged, and one from another browser anything. */
  function sound({ ports, wrecks, tiles, players }) {
    const { edges } = IT.Board.topoFor(tiles.length), full = (list, test) => Array.isArray(list) && list.every(x => !!x && test(x));
    const shore = ({ edge }) => Number.isInteger(edge) && !!edges[edge] && edges[edge].hexes.length === 1;
    const some = x => !!x && IT.RESOURCES.includes(x.res) && Number.isInteger(x.n) && x.n > 0 && x.n < 10;
    return full(ports, p => shore(p) && ['any', ...IT.RESOURCES].includes(p.kind)) &&
      full(wrecks, w => shore(w) && some(w.give) && some(w.get) && Array.isArray(w.done) && w.done.every(id => Number.isInteger(id) && !!players[id]));
  }

  IT.Ports = { place, tide, sound, water };
})(globalThis.IT = globalThis.IT || {});
