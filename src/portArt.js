/* portArt.js: how ports and shipwrecks look on the map, and how to point at one.
 *
 * Units are those of boardArt.js. Every port has three parts: a dock with a pier to each of its two
 * corners, a sign with the rate at its end, and a ship that floats further out. A wreck has a sign with its offer.
 * Whatever can be used has such a sign, and a pale ring on the water under its ship. Nothing else at sea has one.
 *
 * Whoever has a building at a port can be seen from afar: the ship sets its sails and the sign turns, both in the
 * color of that player. (Two buildings never stand on neighboring corners, so a port has one owner at most.) A
 * wreck has a small flag for every player who reaches it.
 *
 * Signs are as large on a small map as on a large one. camera.js says how much larger than the drawing
 * around them in --sign. They then grow towards the open sea and not over the land,
 * and the ships make room for them.
 *
 * There are three pictures of every ship: a plain shape for a small map, the usual one, and close up one with more on
 * it, such as the cargo of that port. All of them lie there, and a class on the layer says which of them shows.
 *
 * 1 places   2 pictures, stored once in defs()   3 one port or wreck   4 words   5 keeping the map up to date
 * 6 pointing at one
 */
(function (IT) {
  'use strict';

  const S = IT.State, { topoOf } = IT.Board, list = new Intl.ListFormat('en-GB');
  const n = v => String(Math.round(v * 10) / 10);
  const at = ({ x, y }, more = '') => `translate(${n(x)} ${n(y)})${more}`;

  /* ---- 1. Places ------------------------------------------------------------------------------ */

  /* From the land outwards come the dock, then the sign, then the ship, and nothing may cover anything else: not a place for
   * a building, a road, or another ship. Where the sea lies at the side, a ship behind the sign would take too much room from
   * the island, so there it lies above or below the sign.
   *
   * Signs and ships have a place { x, y } from the middle of their path, and { gx, gy } is how far that moves when the signs
   * get larger. places() tries several for each and takes the first good one. In a narrow bay that may be further out. */
  const SHIP_SCALE = .72;              // ships are small, so that the signs stand out
  const SHIP = { left: -21, right: 21, top: -29, bottom: 5 };      // what a floating ship takes up, from its keel
  const HOME = { left: -21, right: 18, top: -29, bottom: 12 };     // and a building, from its corner
  const SPOT = { left: -6, right: 6, top: -6, bottom: 6 };         // and a piece of a road or a dock
  const GAP = 3;

  function shoreOf(topo, edge) {
    const e = topo.edges[edge], a = topo.vertices[e.a], b = topo.vertices[e.b], sea = IT.Ports.water(topo, edge);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, far = Math.hypot(sea.x - x, sea.y - y), out = { x: (sea.x - x) / far, y: (sea.y - y) / far };
    return { x, y, out, aside: Math.abs(out.y) < .1, turn: Math.atan2(out.y, out.x) * 180 / Math.PI - 90 };
  }
  /* Where a sign may go: at the end of the dock, then further out, or a little along the coast. If only the large signs of a
   * small map need that, it grows with them, and close up every sign is at its dock. */
  function signsFor({ out, aside, half, dock }, most) {
    const east = Math.sign(out.x), south = Math.sign(out.y), grow = dock ? .75 : 1, all = [];
    for (const more of [0, 7, 14, 24, 36, 52, 70, 92]) for (const slide of [0, -8, 8, -18, 18, -28, 28, -42, 42, -56, 56]) for (const late of most > 1 && (more || slide) ? [1, 0] : [0]) {
      const now = 1 - late, then = late / (most - 1 || 1), cost = (more * .1 + Math.abs(slide) * .05) * (late ? 1 : 5);
      all.push({ cost, ...(aside ? { x: east * ((dock ? 35 : 21) + half.x + more * now), y: slide * now, gx: east * (grow * half.x + more * then), gy: slide * then }
        : { x: out.x * 42 + slide * now, y: south * ((dock ? 40 : 19) + half.y + more * now), gx: out.x * -8 + slide * then, gy: south * (grow * half.y + more * then) }) });
    }
    return all;
  }
  /* Where its ship may go: beyond the sign, seen from the land, or beside it. */
  function shipsFor({ out, aside, half, sign }) {
    const east = Math.sign(out.x), all = [];
    const lie = (cost, x, y, side, down) => all.push({ cost, x: sign.x + x, y: sign.y + y, gx: sign.gx + side * half.x, gy: sign.gy + down * half.y });
    for (const more of [0, 8, 18, 30, 44, 60]) {
      for (const slide of [0, 12, 24, -12, -24]) {
        const cost = more * .1 + Math.abs(slide) * .04, above = -half.y - SHIP.bottom - GAP - more, below = half.y - SHIP.top + GAP + more;
        if (aside || out.y < 0) lie(cost, east * slide, above, 0, -1);
        if (aside || out.y > 0) lie(cost + (aside ? .5 : 0), east * slide, below, 0, 1);
      }
      lie(3 + more * .1, east * (half.x + SHIP.right + GAP + more), 12, east, 0);
    }
    return all;
  }

  let known = { key: '' };
  /* The places of all ports, and then of all wrecks. The same island always has the same ones. */
  function places(state, topo) {
    const key = [topo.hexes.length, ...topo.hexes.map(h => Math.round(h.x + h.y * 31)), ...state.ports.map(p => p.edge), 'w', ...state.wrecks.map(w => w.edge)].join();
    if (known.key === key) return known.list;
    const list = [...state.ports.map(p => ({ ...shoreOf(topo, p.edge), half: SIGN, dock: true })), ...state.wrecks.map(w => ({ ...shoreOf(topo, w.edge), half: BOARD, dock: false }))];
    // The signs as large as close up, and as on a phone that shows the whole island.
    const most = Math.max(1, .15 + .31 * Math.sqrt(topo.hexes.length)), sizes = [1, .6 + .4 * most, .25 + .75 * most, most], taken = sizes.map(() => []);
    const put = (x, y, r) => ({ left: x + r.left, right: x + r.right, top: y + r.top, bottom: y + r.bottom });
    const fixed = (x, y, r) => taken.forEach(t => t.push(put(x, y, r)));
    for (const { a, b } of topo.edges.filter(e => e.hexes.length === 1)) {
      const p = topo.vertices[a], q = topo.vertices[b];
      fixed(p.x, p.y, HOME);
      fixed(q.x, q.y, HOME);
      for (const t of [.3, .5, .7]) fixed(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, SPOT);
    }
    for (const { x, y, out, dock } of list) if (dock) for (const [u, v] of [[-12, 26], [0, 26], [12, 26], [-18, 16], [18, 16]]) fixed(x + out.x * v - out.y * u, y + out.y * v + out.x * u, SPOT);

    const boxAt = (b, it, shape, i) => put(b.x + it.x + it.gx * (sizes[i] - 1), b.y + it.y + it.gy * (sizes[i] - 1), shape(sizes[i]));
    // What lies far out at the side makes the whole island smaller on a phone, and what lies far up or down on a desk.
    const side = 40 + Math.max(...topo.vertices.map(v => Math.abs(v.x))), wide = r => Math.max(0, r.right - side, -side - r.left);
    const end = 60 + Math.max(...topo.vertices.map(v => Math.abs(v.y))), tall = r => Math.max(0, r.bottom - end, -end - r.top);
    const over = (r, s) => Math.max(0, Math.min(Math.min(r.right, s.right) - Math.max(r.left, s.left), Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top)));
    function choose(b, all, shape) {
      let best = null, least = Infinity;
      for (const it of all) {
        let cost = it.cost;
        for (let i = 0; i < sizes.length && cost < least; i++) { const r = boxAt(b, it, shape, i); cost += .1 * wide(r) + .15 * tall(r); for (const s of taken[i]) cost += 30 * over(r, s); }
        if (cost < least) { best = it; least = cost; }
      }
      return best;
    }
    /* One after the other, and then again until nobody moves, because the first did not know where the others would go. */
    function settle(name, options, shape) {
      const first = taken[0].length;
      list.forEach((b, n) => { b[name] = choose(b, options(b), k => shape(b, k)); taken.forEach((t, i) => { t[first + n] = boxAt(b, b[name], k => shape(b, k), i); }); });
      const away = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
      for (let again = 0, before = ''; again < 6 && before !== (before = JSON.stringify(list.map(b => b[name]))); again++) list.forEach((b, n) => {
        taken.forEach(t => { t[first + n] = away; });
        b[name] = choose(b, options(b), k => shape(b, k));
        taken.forEach((t, i) => { t[first + n] = boxAt(b, b[name], k => shape(b, k), i); });
      });
    }
    settle('sign', b => signsFor(b, most), ({ half }, k) => ({ left: -half.x * k - 2, right: half.x * k + 2, top: -half.y * k - 2, bottom: half.y * k + 2 }));
    settle('ship', shipsFor, () => SHIP);
    known = { key, list };
    return list;
  }
  const SIGN = { x: 22.5, y: 9.5 }, BOARD = { x: 16.5, y: 17 };      // half a sign of a port, and of a wreck

  /* ---- 2. Pictures ------------------------------------------------------------------------------- */

  const DARK = '#3d2817', wood = (d, fill, more = '') => `<path d="${d}" fill="${fill}" stroke="${DARK}" stroke-width="1" stroke-linejoin="round"${more}/>`;
  const line = (d, color, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${more}/>`;

  /* One pier, from a corner on the beach to the landing stage. The other one is its mirror image. */
  const PIER = wood('M-29 9L-23.500 6L-8 23L-13.500 27z', '#b98a55') +
    line('M-26.300 12.300l5.600-3.600M-23 16l5.600-3.800M-19.800 19.600l5.700-3.700M-16.600 23.300l5.600-3.700', '#7b5531', .9) +
    `<g fill="#5b3b20" stroke="${DARK}" stroke-width=".7"><circle cx="-26.500" cy="13.500" r="1.800"/><circle cx="-19.300" cy="21.800" r="1.800"/></g>`;
  const DOCK = '<path d="M-29 12L-22 8L-6 24H6L22 8L29 12L16 32H-16z" fill="#0f4a68" opacity=".28"/>' + PIER + `<g transform="scale(-1 1)">${PIER}</g>` +
    wood('M-16 21.500H16V31H-16z', '#c99a62') + line('M-11 22v8.500M-5.500 22v8.500M0 22v8.500M5.500 22v8.500M11 22v8.500', '#7b5531', .9) +
    `<g fill="#e9c48d" stroke="${DARK}" stroke-width=".8"><circle cx="-15" cy="30" r="2"/><circle cx="15" cy="30" r="2"/></g>`;

  /* Ships stand on their keel at (0, 0). Foam, then masts, then the hull. */
  const FOAM = '<ellipse cx="0" cy="-.5" rx="21" ry="3.600" fill="#0f4a68" opacity=".3"/>' + line('M-22 0q3 2.200 6 0t6 0t6 0t6 0t6 0t6 0t6 0', '#fff', 1.3, ' opacity=".85"');
  const HULL = wood('M-19-12L-12.500-9.500H11L21-13C20-6 15.500-1.500 9-.8H-11C-16-1.800-18.500-6-19-12z', '#8a5a34') +
    '<path d="M-18.600-9.500C-10-6.500 10-6.300 20.300-10.500L19.500-8C9-4.200-10-4.400-18-7z" fill="#e6bf7c"/>' +
    line('M-15.500-4.300C-6-2.500 7-2.500 15-4.800', '#5f3b20', .9) + `<g fill="#3d2817"><circle cx="-9" cy="-3.700" r=".9"/><circle cx="-3" cy="-3.300" r=".9"/><circle cx="3" cy="-3.300" r=".9"/><circle cx="9" cy="-3.800" r=".9"/></g>`;
  const mast = (x, top) => line(`M${x}-9V${top}`, DARK, 2.4) + line(`M${x}-9V${top}`, '#a9733f', 1.1);
  const furled = (x, y, half) => line(`M${x - half} ${y}H${x + half}`, DARK, 4.2) + line(`M${x - half + .5} ${y}H${x + half - .5}`, '#e8ddc2', 2.6) +
    line(`M${x - half / 2} ${y - 1.300}v2.600M${x + half / 2} ${y - 1.300}v2.600`, '#94805a', .8);
  const sail = d => `<path d="${d}" fill="var(--pc)" stroke="#14262b" stroke-width="1.100" stroke-linejoin="round"/>`;
  const shine = d => `<path d="${d}" fill="#fff" opacity=".22"/>`;

  /* The same things for the small map. */
  const FAR_HULL = line('M-23 1H24', '#fff', 2.600, ' opacity=".9"') + `<path d="M-20-12.500H21.500C20-4 15.500 0 9.500 0H-11C-16.500-.5-19.500-5-20-12.500z" fill="#8a5a34" stroke="${DARK}" stroke-width="2.200" stroke-linejoin="round"/>` + line('M-17-8.300H18.500', '#e6bf7c', 2.600);
  const FAR_MASTS = (...all) => all.map(x => line(`M${x}-11V-36`, DARK, 3.400)).join('');
  const farFurled = (x, y, half) => line(`M${x - half} ${y}H${x + half}`, DARK, 7) + line(`M${x - half} ${y}H${x + half}`, '#f4ead0', 3.800);
  const farSail = d => `<path d="${d}" fill="var(--pc)" stroke="#14262b" stroke-width="2.200" stroke-linejoin="round"/>`;

  /* And for close up. */
  const ropes = d => line(d, '#3d2817', .55, ' opacity=".8"');
  const PLANKS = line('M-17.600-6.300C-9-3.400 9-3.400 18.300-7M-13.500-1.900C-6-1 5-1 11.500-1.900', '#5f3b20', .5) + line('M-10.500-6.300v1.700M-3.500-5.700v2M4-5.700v2M11-6.300v1.800M-7-3v1.700M1-2.800v1.800M7.500-2.900v1.700', '#5f3b20', .5) +
    '<path d="M-17.300-8.300l3.200 1v2.200l-2.700-.9z" fill="#ffe28a" stroke="#3d2817" stroke-width=".6" stroke-linejoin="round"/>' + line('M17.500-9.800l2.800 5.600M19.200-5.200q1.300 1.600 2.300-.6M17.500-3.600q1.500.2 2.700-.5', '#33464b', .7);
  const barrel = (x, y, turn = 0) => `<g transform="translate(${x} ${y})rotate(${turn})"><path d="M-2.200 0Q-3.400-3-2.200-6H2.200Q3.400-3 2.200 0z" fill="#b57b45" stroke="${DARK}" stroke-width=".6"/><path d="M-2.700-1.700H2.700M-2.700-4.300H2.700" stroke="#4b5558" stroke-width=".7"/></g>`;
  const crate = (x, y) => `<path d="M${x - 3} ${y}v-6h6v6z" fill="#d3a05f" stroke="${DARK}" stroke-width=".6"/><path d="M${x - 3} ${y}l6-6M${x - 3} ${y - 6}l6 6" stroke="${DARK}" stroke-width=".4"/>`;
  const sailor = (x, y, shirt) => `<path d="M${x - 1.500} ${y}v-3.600q1.500-1.200 3 0v3.600z" fill="${shirt}" stroke="${DARK}" stroke-width=".5"/><circle cx="${x}" cy="${y - 5.400}" r="1.400" fill="#d99f6c" stroke="${DARK}" stroke-width=".5"/><path d="M${x - 2} ${y - 6}q2-2.400 4 0z" fill="#f4ead0" stroke="${DARK}" stroke-width=".4"/>`;
  const twice = draw => draw(-10.500) + draw(9.500);
  /* On deck, fore and aft, each about 8 wide. */
  const CARGO = {
    timber: twice(x => [[-2.600, 0], [2, 0], [-.3, -3.600]].map(([dx, dy]) => `<path d="M${n(x + dx)} ${-11.800 + dy}h4.500v3.800h-4.500z" fill="#a46c40" stroke="#4d301c" stroke-width=".5"/><circle cx="${n(x + dx)}" cy="${n(-9.900 + dy)}" r="1.900" fill="#f0cf9c" stroke="#4d301c" stroke-width=".6"/><circle cx="${n(x + dx)}" cy="${n(-9.900 + dy)}" r=".7" fill="none" stroke="#b07c48" stroke-width=".5"/>`).join('')),
    grain: twice(x => [[-2.300, 0], [2.300, 0]].map(([dx]) => `<path d="M${n(x + dx - 1)}-14.500Q${n(x + dx - 3.400)}-10 ${n(x + dx - 2)}-8.500H${n(x + dx + 2)}Q${n(x + dx + 3.400)}-10 ${n(x + dx + 1)}-14.500L${n(x + dx + 1.700)}-16.200H${n(x + dx - 1.700)}z" fill="#efdca8" stroke="#8a5a17" stroke-width=".6" stroke-linejoin="round"/><path d="M${n(x + dx)}-9.500v-3M${n(x + dx - 1)}-11.800l1 1 1-1" fill="none" stroke="#c08a2c" stroke-width=".7"/>`).join('')),
    clay: twice(x => [-2.500, 2.500].map(dx => `<path d="M${n(x + dx - 1.200)}-15.600h2.400l-.3 1.600q2.200 1.300 1.700 3.300-.3 1.400-1.300 2.200h-2.600q-1-.8-1.300-2.200-.5-2 1.700-3.300z" fill="#dd8450" stroke="#5f2812" stroke-width=".6" stroke-linejoin="round"/><path d="M${n(x + dx - 2.200)}-11.800h4.400" stroke="#fbe2c0" stroke-width=".7"/>`).join('')),
    ore: twice(x => `<path d="M${x - 5}-8.500L${x - 3.500}-12.300L${x - 1}-12.800L${x + .5}-15.500L${x + 3}-13L${x + 5}-8.500z" fill="#9b9dab" stroke="#3e3f4e" stroke-width=".7" stroke-linejoin="round"/><path d="M${x - 1}-12.800L${x + .5}-15.500L${x + 3}-13L${x + .8}-11.500z" fill="#dadbe4"/><path d="M${x - 2.500}-10.300l1.200-.9.9 1-1 .8zM${x + 2}-10.800l1.200-.8.6 1.100-.9.7z" fill="#ffd167" stroke="#80591a" stroke-width=".3"/>`),
    sheep: twice(x => `<path d="M${x - 3.500}-9q-2-1.300-.8-3.200 0-2 2.100-1.900 1.400-1.700 3-.4 2.300-.5 2.700 1.500 1.700 1.800-.3 4z" fill="#fffbf1" stroke="#6f5b4b" stroke-width=".6" stroke-linejoin="round"/><path d="M${x - 5.500}-13.400q1.500-1.300 2.900 0l-.5 3q-1 1-1.900 0z" fill="#614a3d" stroke="#3f2f26" stroke-width=".4"/>`),
    any: crate(-12, -9) + barrel(-7, -8.800) + barrel(8, -8.800) + crate(12.500, -9.500)
  };

  const PICTURES = {
    dock: DOCK,
    brig: FOAM + mast(-7, -33) + mast(7, -37) + line('M19-12.500L27-17', DARK, 2) + HULL,          // two masts, takes anything
    'brig-furled': furled(-7, -28, 7) + furled(-7, -19, 8) + furled(7, -32, 7.5) + furled(7, -22, 8.500),
    'brig-sails': sail('M-14-30Q-7-32 0-30Q3-24 1-18Q-7-20.500-15-18Q-12-24-14-30z') + sail('M-15.500-17.500Q-7-20 1.500-17.500Q3-14 1.500-11Q-7-13-16-11Q-14-14-15.500-17.500z') +
      sail('M1-34Q8-36 15-34Q18-28 16-21.500Q8-24 .5-21.500Q3-28 1-34z') + sail('M.5-21Q8-23.500 16-21Q18-16 16-11Q8-13.500 0-11Q2.500-16 .5-21z') + sail('M17-27L26-16.500L17-13z') +
      shine('M-13-29.300Q-10-30.500-8-30.500Q-9-24-10-19.700L-14-18.600Q-11.500-24-13-29.300zM2.500-33.300Q5-34.500 7-34.500Q6-28 5.500-23L1.700-22Q4-28 2.500-33.300z'),
    sloop: FOAM + mast(-1, -36) + line('M19-12.500L26-15', DARK, 2) + HULL,                          // one mast, takes one resource
    'sloop-furled': line('M-13-13L4-34', DARK, 4.4) + line('M-12.600-13.500L3.600-33.500', '#e8ddc2', 2.700) + line('M-8.500-20l2.500 2M-3.500-26l2.500 2M1-31.500l2 1.500', '#94805a', .8),
    'sloop-sails': sail('M-3-34Q-14-24-16-11.500Q-9-14-3-12.500Q0-23-3-34z') + sail('M1.500-34Q15-26 24-14Q13-16 1.500-12.500Q4-23 1.500-34z') + shine('M-4-31Q-12-23-14-13.500L-10-13.600Q-9-23-4-31zM3-31Q9-27 13-22L4-16Q5-24 3-31z'),
    wreck: '<ellipse cx="0" cy="1" rx="25" ry="6" fill="#0f4a68" opacity=".35"/>' +
      '<path d="M-26 1L-22-6L-15-4L-12 2zM15 2L19-5L25-3L27 2z" fill="#7d8a8c" stroke="#3a494c" stroke-width="1" stroke-linejoin="round"/>' +
      '<g transform="rotate(-17)">' + line('M-2-12L5-33', DARK, 2.600) + line('M-2-12L5-33', '#8a6a4a', 1.200) + line('M-5-26L13-21', DARK, 2) +
      '<path d="M-4-25.500L12-21L10-14L7.500-17L4-10.500L1.500-15.500L-3-12.500z" fill="#d9ceb2" stroke="#4a4032" stroke-width=".9" stroke-linejoin="round"/>' +
      wood('M-20-13L-12-9.500H-5L-3.500-6L0-9L3-5L6-10H10L19-12C18-5 15 1 9 3H-11C-16 1-19-5-20-13z', '#77583c') +
      '<path d="M-19-9.500C-14-7.500-9-7-5-6.800L-4-4.500C-9-4.700-14-5.300-18-7z" fill="#a98a5e"/>' + line('M-13-4.500C-6-2.500 6-2.500 13-4.500', '#4e3825', .9) + '</g>' +
      wood('M14-4l7-2l2 6l-7 2z', '#c08a4c') + line('M14.800-1.800l7-2M17.500-5l2 6', '#6d4522', .8) +
      line('M-27 2q3 2.200 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0', '#fff', 1.4, ' opacity=".9"'),
    /* From afar: few thick lines, and one large sail for each mast. */
    'brig-far': FAR_MASTS(-7, 7) + FAR_HULL,
    'brig-far-furled': farFurled(-7, -24, 8) + farFurled(7, -28, 8.500),
    'brig-far-sails': farSail('M-15-32Q-7-35 0-32Q3-22 1-13.500Q-8-16-16-13.500Q-12-23-15-32z') + farSail('M2-36Q9-38.500 17-36Q20-25 18-13.500Q9-16 1.500-13.500Q5-25 2-36z'),
    'sloop-far': FAR_MASTS(-1) + FAR_HULL,
    'sloop-far-furled': line('M-13-15L3-33', DARK, 7) + line('M-13-15L3-33', '#f4ead0', 3.800),
    'sloop-far-sails': farSail('M-3-35Q-15-25-17-13.500H-3z') + farSail('M2-36Q17-28 24-13.500H2z'),
    'wreck-far': line('M-26 1H27', '#fff', 2.600, ' opacity=".9"') + '<g transform="rotate(-17)">' + line('M-1-10L5-32', DARK, 4) + '<path d="M-5-27L13-22L10-12L3-15L-4-12z" fill="#e6dcc0" stroke="#4a4032" stroke-width="2" stroke-linejoin="round"/>' +
      `<path d="M-21-13L-12-9H-4L0-5L5-10L19-12C18-4 14 2 9 3H-11C-17 1-20-5-21-13z" fill="#77583c" stroke="${DARK}" stroke-width="2.200" stroke-linejoin="round"/></g>`,
    /* Close up: ropes and planks on top of the usual picture, and what the port deals in on deck. */
    'brig-more': ropes('M-7-33L-18-12M7-37L-7-30M7-37L26-16.500M-7-33L-13-10M-7-33L-1-10M7-37L1-10M7-37L13-10') + ropes('M-11.500-16H-2.700M-10-22H-4M3-18H11.200M4.500-25H9.700') + PLANKS,
    'sloop-more': ropes('M-1-36L-18-12M-1-36L25-15M-1-36L-7-10M-1-36L5-10') + ropes('M-5.700-16H3.700M-4.400-22H2.400') + PLANKS,
    'wreck-more': '<g transform="rotate(-17)">' + ropes('M4.800-32L-17-12M4.800-32L16-12M-2.500-25L-3-13M9-22L8-11') + line('M-17-8.500L-9-5.500M-15-4.500L-8-3.500M5-6L16-8.500M4-2L14-3.500M-12-1H-2M1-.5H9', '#4e3825', .5) +
      '<g fill="#cfd8cf" stroke="#4e5a50" stroke-width=".4"><circle cx="-13" cy=".3" r="1"/><circle cx="-10.800" cy="1.200" r=".8"/><circle cx="10.500" cy=".6" r="1"/><circle cx="12.300" cy="-.9" r=".7"/></g></g>' +
      barrel(-20, 2.500, -62) + '<path d="M-7.500-33q1.500-2.600 4-2l1.700.8-1.600.6q-.4 2-3 2.200l-2.600.7z" fill="#fff" stroke="#3a494c" stroke-width=".6" stroke-linejoin="round"/>',
    ...Object.fromEntries(Object.entries(CARGO).map(([kind, art]) => ['cargo-' + kind, art])),
    /* All five at once, for a port that takes anything. */
    any: IT.RESOURCES.map((r, i) => {
      const p = turn => n(7.2 * Math.sin(turn * Math.PI / 2.5)) + ' ' + n(-7.2 * Math.cos(turn * Math.PI / 2.5));
      return `<path d="M0 0L${p(i)}A7.200 7.200 0 0 1 ${p(i + 1)}z" fill="${IT.RES_INFO[r].color}" stroke="#4a3a20" stroke-width=".8" stroke-linejoin="round"/>`;
    }).join('')
  };
  const defs = () => `<defs id="pt-defs">${Object.entries(PICTURES).map(([id, art]) => `<g id="pt-${id}">${art}</g>`).join('')}</defs>`;
  const use = (id, more = '') => `<use href="#pt-${id}"${more}/>`;
  const icon = (r, x, y, size = 15) => (r === 'any' ? use('any', ` transform="translate(${x} ${y})"`) : `<use href="#i-${r}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`);

  /* ---- 3. One port or wreck --------------------------------------------------------------------------- */

  const text = (x, y, words) => `<text x="${x}" y="${y}">${words}</text>`;
  const plate = ({ x, y }, more = '') => `<rect class="port-ring" x="${-x - 2.5}" y="${-y - 2.5}" width="${2 * x + 5}" height="${2 * y + 5}" rx="8.5"/>` +
    `<rect class="port-plate" x="${-x}" y="${-y}" width="${2 * x}" height="${2 * y}" rx="6.5"/>${more}`;
  /* The custom properties are numbers, because styles.css multiplies them. */
  const spot = ({ x, y, gx, gy }) => `style="--x:${n(x)};--y:${n(y)};--gx:${n(gx)};--gy:${n(gy)}"`;
  const sign = (b, inside) => `<g class="port-sign" ${spot(b.sign)}>${inside}</g>`;
  /* A rope from the end of the dock to its sign, for when that had to go further away. A wreck has no dock, so its rope
   * begins on the beach. `from` is how far out that is. */
  const rope = ({ out, sign: s }, from) => {
    const x = out.x * from, y = out.y * from, flat = v => (Math.abs(v) < .5 ? .5 : v);
    return `<g transform="${at({ x, y })}"><path class="port-rope" d="M0 0L1 1" style="--x:${n(flat(s.x - x))};--y:${n(flat(s.y - y))};--gx:${n(s.gx)};--gy:${n(s.gy)}"/></g>`;
  };
  /* And one from a ship to its sign. Mostly one sees it only close up. */
  const mooring = ({ sign: s, ship: k }) => {
    const x = k.x - s.x, y = k.y - s.y, flat = v => (Math.abs(v) < .5 ? .5 : v);
    return `<g class="port-keel" ${spot(s)}><path class="port-rope" d="M0 0L1 1" style="--x:${n(flat(x))};--y:${n(flat(y - 5))};--gx:${n(k.gx - s.gx)};--gy:${n(k.gy - s.gy)}"/></g>`;
  };
  // Only the floating picture is smaller. The sign, and what a finger can hit, keep their full size.
  const ship = (b, inside) => `<g class="port-keel" ${spot(b.ship)}><g transform="scale(${SHIP_SCALE})"><rect class="port-hit" x="-25" y="-39" width="50" height="45"/><ellipse class="port-water" cy="0" rx="27" ry="5.500"/>${inside}</g></g>`;
  /* The three pictures of it: lists of names. */
  const levels = (far, usual, more) => `<g class="ship-far">${far.map(id => use(id)).join('')}</g><g class="ship-usual">${usual.join('')}</g><g class="ship-more">${more}</g>`;
  /* The flag of those on board says what the port deals in. */
  const crew = (kind, x, top) => { const color = kind === 'any' ? '#f2be35' : IT.RES_INFO[kind].color; return `<path d="M${x} ${top + 4}V${top - 3}" stroke="${DARK}" stroke-width=".9"/><path d="M${x} ${top - 3}l-10 1.300 2.500 1.500-2.500 1.500 10 .7z" fill="${color}" stroke="${DARK}" stroke-width=".6" stroke-linejoin="round"/>` + sailor(-15, -10.500, color); };
  const float = (i, inside) => `<g class="port-ship" style="--d:${-(i * 1.7 % 6).toFixed(1)}s">${inside}</g>`;      // not all in step
  const box = (kind, i, b, { look, color, ink, label, tip }, inside) =>
    `<g class="${kind}${look}" data-${kind}="${i}" data-x="${n(b.x + b.sign.x)}" data-y="${n(b.y + b.sign.y)}" data-tip="${tip}"${b.out.y > .1 ? ' data-tip-low=""' : ''} role="button" tabindex="-1" aria-haspopup="dialog" aria-label="${label}"${
      color ? ` style="--pc:${color};--ink:${ink}"` : ''} transform="${at(b)}">${inside}</g>`;

  function port(state, topo, seat, b, { edge, kind }, i) {
    const id = ownerOf(state, topo, edge), owned = id !== undefined, hull = kind === 'any' ? 'brig' : 'sloop', sails = owned ? '-sails' : '-furled';
    return box('port', i, b, { look: (owned ? ' is-open' : '') + (owned && id === seat ? ' is-mine' : ''), ...(owned ? IT.SEATS[id] : {}), label: label(state, 'port', i, seat), tip: tip(state, 'port', i, seat) },
      `<g transform="rotate(${n(b.turn)})">${use('dock')}</g>${rope(b, 30)}${mooring(b)}${ship(b, float(i, levels([hull + '-far', hull + '-far' + sails], [use(hull), use(hull + sails, ' class="port-sails"')],
        use(hull + '-more') + use('cargo-' + kind) + crew(kind, hull === 'brig' ? 7 : -1, hull === 'brig' ? -36.5 : -36))))}` +
      sign(b, plate(SIGN) + text(-8.2, 4.8, IT.PORT_RATE[kind === 'any' ? 'any' : 'own'] + ':1') + (kind === 'any' ? icon('any', 12.8, 0) : `<circle class="port-disc" cx="12.800" r="8"/>${icon(kind, 12.8, 0, 14)}`)));
  }

  function wreck(state, seat, b, { give, get, done }, i) {
    const ids = reachOf(state, i), mine = ids.includes(seat), used = mine && done.includes(seat);
    const flag = (id, k) => `<g transform="translate(${n((k - (ids.length - 1) / 2) * 9)} -12)"><path d="M0 0V-13" stroke="${DARK}" stroke-width="1.600"/><path d="M0-13.500L8.500-10.500L0-7.500z" fill="${IT.SEATS[id].color}" stroke="#14262b" stroke-width=".9"/></g>`;
    const row = (y, { res, n }) => text(-8.500, y + 4.6, n) + icon(res, 5.5, y, 14);
    return box('wreck', i, b, { look: (mine ? ' is-open is-mine' : '') + (used ? ' is-used' : ''), ...(mine ? IT.SEATS[seat] : {}), label: label(state, 'wreck', i, seat), tip: tip(state, 'wreck', i, seat) },
      rope(b, 8) + mooring(b) + ship(b, float(i + 3, levels(['wreck-far'], [use('wreck')], use('wreck-more')) + ids.map(flag).join(''))) +
      sign(b, plate(BOARD, '<path class="port-half" d="M-13.500 0H-5.500M5.500 0H13.500"/><path class="port-arrow" d="M-4-1.800L0 2L4-1.800"/>') + row(-8.6, give) + row(8.8, get)));
  }

  /* While somebody points at one of them: the two corners from which it can be used, and the way from there.
   * render.js puts this over everything else. */
  function access(state, topo, kind, i) {
    const b = places(state, topo)[kind === 'port' ? i : state.ports.length + i], way = kind === 'port' ? 'M-30 0L-10 27H10L30 0' : 'M-30 0H30M0 0V12';
    return `<g class="port-access" transform="${at(b)}rotate(${n(b.turn)})"><path class="access-edge" d="${way}"/><path class="access-way" d="${way}"/>${
      [-30, 30].map(x => `<g transform="translate(${x} 0)"><circle class="access-edge" r="15"/><circle class="access-ring" r="15"/></g>`).join('')}</g>`;
  }

  /* Everything there is, as markup: first the ports and then the wrecks, in the order of the state. */
  function layer(state, topo, seat) {
    const all = places(state, topo), ports = state.ports.length;
    return [...state.ports.map((p, i) => port(state, topo, seat, all[i], p, i)), ...state.wrecks.map((w, i) => wreck(state, seat, all[ports + i], w, i))];
  }

  /* ---- 4. Words ------------------------------------------------------------------------------------------- */

  const low = r => IT.RES_INFO[r].name.toLowerCase();
  const escape = text => text.replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const nameOf = (state, id, seat) => (id === seat ? 'you' : escape(state.players[id].name));
  const nameFor = kind => (kind === 'any' ? 'Trading' : IT.RES_INFO[kind].name) + ' port';

  /* Who has a building at this port? */
  function ownerOf(state, topo, edge) {
    const { a, b } = topo.edges[edge], built = state.buildings[a] || state.buildings[b];
    return built && built.player;
  }
  const reachOf = (state, i) => state.players.map(p => p.id).filter(id => S.wrecksOf(state, id).includes(i));

  const dealOf = ({ kind }) => (kind === 'any' ? `${IT.PORT_RATE.any} of a kind for 1 of your choice` : `${IT.PORT_RATE.own} ${low(kind)} for 1 of your choice`);
  const offerOf = ({ give, get }) => `${give.n} ${low(give.res)} for ${get.n} ${low(get.res)}`;

  function usersOf(state, kind, i) {
    if (kind === 'wreck') return reachOf(state, i);
    const id = ownerOf(state, topoOf(state), state.ports[i].edge);
    return id === undefined ? [] : [id];
  }
  function words(state, kind, i, seat) {
    const it = state[kind + 's'][i], users = usersOf(state, kind, i).map(id => nameOf(state, id, seat));
    return { name: kind === 'port' ? nameFor(it.kind) : 'Shipwreck', deal: kind === 'port' ? dealOf(it) : offerOf(it), who: users.length ? 'Open to ' + list.format(users) : 'Nobody is here yet' };
  }
  function label(state, kind, i, seat) {
    const { name, deal, who } = words(state, kind, i, seat);
    return `${name}: ${deal}. ${who}.`;
  }
  function tip(state, kind, i, seat) {
    const { name, deal, who } = words(state, kind, i, seat);
    return `${name}: ${deal}|${who}`;
  }

  /* What to tell a player who has just built here, or nothing. */
  function opened(state, vertex) {
    const found = state.ports.find(({ edge }) => { const { a, b } = topoOf(state).edges[edge]; return a === vertex || b === vertex; });
    return found && `${nameFor(found.kind)} open: ${dealOf(found)}`;
  }

  /* ---- 5. On the map ------------------------------------------------------------------------- */

  /* A trade at one of them: its sign gives a nod. */
  function animate(group, events) {
    for (const e of events) {
      const node = e.type === 'trade' && group.querySelector(e.port !== undefined ? `[data-port="${e.port}"]` : `[data-wreck="${e.wreck}"]`);
      if (!node) continue;
      node.classList.add('is-trading');
      setTimeout(() => node.classList.remove('is-trading'), 700);
    }
  }

  /* How large the signs should be where the map has so many pixels per unit: the numbers are never smaller than
   * 12 pixels, or 10 on a small screen, and close up they do not grow as fast as the map, and no further than 24 pixels, or 20. */
  const small = matchMedia('(max-width: 999px), (max-height: 520px)');
  const signSize = pixels => Math.max((small.matches ? 10 : 12) / 13.5 / pixels, Math.min(1, Math.sqrt(1.5 / pixels), (small.matches ? 20 : 24) / 13.5 / pixels)).toFixed(3);

  /* Which picture of the ships fits there: a ship is some 30 units long. */
  const detail = pixels => (pixels < .85 ? 'far' : pixels > 1.7 ? 'near' : '');

  /* inspect(kind, index) comes from portDialog.js. */
  IT.PortArt = { defs, layer, animate, signSize, detail, access, words, usersOf, opened };
})(globalThis.IT = globalThis.IT || {});
