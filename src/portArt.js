/* portArt.js: how ports and shipwrecks look on the map, and how to point at one.
 *
 * Units are those of boardArt.js. Every port has three parts: a dock with a pier to each of its two
 * corners, a ship that floats in front of it, and a sign with the rate. A wreck has a sign with its offer.
 *
 * Whoever has a building at a port can be seen from afar: the ship sets its sails and the sign turns, both in the
 * color of that player. (Two buildings never stand on neighboring corners, so a port has one owner at most.) A
 * wreck has a small flag for every player who reaches it.
 *
 * Signs are as large on a small map as on a large one. camera.js says how much larger than the drawing
 * around them in --sign. They then grow towards the open sea and not over the land.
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

  /* The middle of the path, the way to the sea from there, and where the keel and the sign go. `half` is half the
   * size of the sign, and `grow` the way it has to go as it gets larger. */
  function berth(topo, edge, half) {
    const e = topo.edges[edge], a = topo.vertices[e.a], b = topo.vertices[e.b], sea = IT.Ports.water(topo, edge);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, far = Math.hypot(sea.x - x, sea.y - y), out = { x: (sea.x - x) / far, y: (sea.y - y) / far };
    // Ships lie as close to the land as they can, because on a small screen the sea takes its room from the island.
    const aside = Math.abs(out.y) < .1, keel = { x: out.x * (aside ? 35 : 42), y: aside ? 8 : out.y * 42 + (out.y < 0 ? 3 : 2) };
    // On an upper or lower shore two signs may come close to each other, so there they also move towards their paths.
    const grow = { x: aside ? out.x * half.x * .3 : out.x * -8, y: out.y * half.y * .7 };
    return { x, y, out, keel, sign: { x: aside ? out.x * 29 : keel.x, y: keel.y + half.y }, grow, turn: Math.atan2(out.y, out.x) * 180 / Math.PI - 90 };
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
  const sign = ({ sign: s, grow }, inside) => `<g class="port-sign" style="--x:${n(s.x)};--y:${n(s.y)};--gx:${n(grow.x)};--gy:${n(grow.y)}">${inside}</g>`;
  const float = (i, inside) => `<g class="port-ship" style="--d:${-(i * 1.7 % 6).toFixed(1)}s">${inside}</g>`;      // not all in step
  const box = (kind, i, b, { look, color, ink, label, tip }, inside) =>
    `<g class="${kind}${look}" data-${kind}="${i}" data-x="${n(b.x + b.sign.x)}" data-y="${n(b.y + b.sign.y)}" data-tip="${tip}" role="button" tabindex="-1" aria-haspopup="dialog" aria-label="${label}"${
      color ? ` style="--pc:${color};--ink:${ink}"` : ''} transform="${at(b)}">${inside}</g>`;

  function port(state, topo, seat, { edge, kind }, i) {
    const b = berth(topo, edge, SIGN), id = ownerOf(state, topo, edge), owned = id !== undefined, ship = kind === 'any' ? 'brig' : 'sloop';
    return box('port', i, b, { look: (owned ? ' is-open' : '') + (owned && id === seat ? ' is-mine' : ''), ...(owned ? IT.SEATS[id] : {}), label: label(state, 'port', i, seat), tip: tip(state, 'port', i, seat) },
      `<g transform="rotate(${n(b.turn)})">${use('dock')}</g><g transform="${at(b.keel)}">${float(i, use(ship) + use(ship + (owned ? '-sails' : '-furled'), ' class="port-sails"'))}</g>` +
      sign(b, plate(SIGN) + text(-8.2, 4.8, IT.PORT_RATE[kind === 'any' ? 'any' : 'own'] + ':1') + (kind === 'any' ? icon('any', 12.8, 0) : `<circle class="port-disc" cx="12.800" r="8"/>${icon(kind, 12.8, 0, 14)}`)));
  }

  function wreck(state, topo, seat, { edge, give, get, done }, i) {
    const b = berth(topo, edge, BOARD), ids = reachOf(state, i), mine = ids.includes(seat), used = mine && done.includes(seat);
    const flag = (id, k) => `<g transform="translate(${n((k - (ids.length - 1) / 2) * 9)} -12)"><path d="M0 0V-13" stroke="${DARK}" stroke-width="1.600"/><path d="M0-13.500L8.500-10.500L0-7.500z" fill="${IT.SEATS[id].color}" stroke="#14262b" stroke-width=".9"/></g>`;
    const row = (y, { res, n }) => text(-8.500, y + 4.6, n) + icon(res, 5.5, y, 14);
    return box('wreck', i, b, { look: (mine ? ' is-open is-mine' : '') + (used ? ' is-used' : ''), ...(mine ? IT.SEATS[seat] : {}), label: label(state, 'wreck', i, seat), tip: tip(state, 'wreck', i, seat) },
      `<g transform="${at(b.keel)}">${float(i + 3, use('wreck') + ids.map(flag).join(''))}</g>` +
      sign(b, plate(BOARD, '<path class="port-half" d="M-13.500 0H-5.500M5.500 0H13.500"/><path class="port-arrow" d="M-4-1.800L0 2L4-1.800"/>') + row(-8.6, give) + row(8.8, get)));
  }

  /* Everything there is, as markup: first the ports and then the wrecks, in the order of the state. */
  const layer = (state, topo, seat) => state.ports.map((p, i) => port(state, topo, seat, p, i)).join('') + state.wrecks.map((w, i) => wreck(state, topo, seat, w, i)).join('');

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

  /* ---- 5. Keeping the map up to date ------------------------------------------------------------------------- */

  let group = null, shown = [];        // the layer on the map, and the markup of everything in it

  /* Only what looks different is drawn again, so that the other ships go on floating. */
  function draw(into, state, topo, seat) {
    const now = [...state.ports.map((p, i) => port(state, topo, seat, p, i)), ...state.wrecks.map((w, i) => wreck(state, topo, seat, w, i))];
    if (into !== group || !into.childElementCount || now.length !== shown.length) { into.replaceChildren(); shown = []; }
    group = into;
    now.forEach((markup, i) => {
      if (markup === shown[i]) return;
      const fresh = document.createElementNS('http://www.w3.org/2000/svg', 'g'), old = group.children[i];
      fresh.innerHTML = markup;
      const node = fresh.firstElementChild, held = old && old === document.activeElement;
      node.setAttribute('tabindex', old ? old.getAttribute('tabindex') : i ? -1 : 0);      // one stop for all of them
      if (old) old.replaceWith(node); else group.append(node);
      if (held) node.focus({ preventScroll: true });
    });
    shown = now;
  }

  /* A trade at one of them: its sign gives a nod. */
  function animate(events) {
    for (const e of events) {
      const node = e.type === 'trade' && group && group.querySelector(e.port !== undefined ? `[data-port="${e.port}"]` : `[data-wreck="${e.wreck}"]`);
      if (!node) continue;
      node.classList.add('is-trading');
      setTimeout(() => node.classList.remove('is-trading'), 700);
    }
  }

  /* How large the signs should be where the map has so many pixels per unit: the numbers are never
   * smaller than 10 pixels, and close up they do not grow as fast as the map. */
  const signSize = pixels => Math.max(10 / 13.5 / pixels, Math.min(1, Math.sqrt(1.5 / pixels))).toFixed(3);

  /* ---- 6. Pointing at one --------------------------------------------------------------------------------------- */

  const inspect = node => IT.PortArt.inspect(...(node.dataset.port ? ['port', +node.dataset.port] : ['wreck', +node.dataset.wreck]));
  const nodeAt = target => target.closest('.port, .wreck');

  /* A finger has touched this spot of the map, and there this element. If that is no port, is there one no
   * further away than `reach`? */
  function tap({ x, y }, reach, target) {
    if (nodeAt(target)) { inspect(nodeAt(target)); return true; }
    const far = node => Math.hypot(node.dataset.x - x, node.dataset.y - y), all = group ? [...group.children] : [];
    if (!all.length) return false;
    const near = all.reduce((a, b) => (far(b) < far(a) ? b : a));
    if (far(near) > reach) return false;
    inspect(near);
    return true;
  }

  function onClick(e) {
    const node = nodeAt(e.target);
    if (node) inspect(node);
  }

  const ARROWS = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
  /* The arrows go along the shore, from ship to ship. */
  function onKey(e) {
    const node = nodeAt(e.target);
    if (!node || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Enter' || e.key === ' ') { if (!e.repeat) inspect(node); } else if (ARROWS[e.key]) {
      const turn = ({ dataset: { x, y } }) => Math.atan2(y, x), round = [...group.children].sort((a, b) => turn(a) - turn(b));
      const next = round[(round.indexOf(node) + ARROWS[e.key] + round.length) % round.length];
      for (const one of round) one.setAttribute('tabindex', one === next ? 0 : -1);
      next.focus({ preventScroll: true });
      IT.Camera.seek([{ x: +next.dataset.x, y: +next.dataset.y }]);
    } else return;
    e.preventDefault();
  }
  function listen(svg) {
    svg.addEventListener('click', onClick);
    svg.addEventListener('keydown', onKey);
  }

  /* inspect(kind, index) comes from portDialog.js. */
  IT.PortArt = { defs, layer, draw, animate, listen, tap, signSize, words, usersOf, opened };
})(globalThis.IT = globalThis.IT || {});
