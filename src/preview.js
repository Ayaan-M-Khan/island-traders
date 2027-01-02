/* preview.js: two small pictures of a whole island: one for the choice of a map, and the map in the corner.
 *
 * Preview.island() is for a board that nobody plays on yet: flat tiles with their numbers, and what lies on
 * the shore. It is a handful of shapes, whatever the size, so a slider may ask for a new one at every step.
 *
 * The Minimap lies over the large map while that shows only a part of a large island. render.js tells it what
 * stands where, and camera.js which part that is. A click, a finger or an arrow key on it moves the large map.
 *
 * 1 shapes   2 the preview   3 the map in the corner
 */
(function (IT) {
  'use strict';

  /* ---- 1. Shapes ------------------------------------------------------------------------------- */

  const FLAT = { timber: '#5f9f5b', grain: '#edc368', clay: '#c56b3b', ore: '#8c8b94', sheep: '#cfe88a', barrens: '#e3d9b4' };
  const SAND = '#f3e4bd', INK = '#213c3d', CREAM = '#fffdf7';
  const r = Math.round;
  const sum = (list, each) => list.map(each).join('');

  /* A tile of this size. The corners are 60 degrees apart, the first one on top. */
  const CORNERS = [[0, -1], [.866, -.5], [.866, .5], [0, 1], [-.866, .5], [-.866, -.5]];
  const hexagon = ({ x, y }, size) => `M${sum(CORNERS, ([a, b], i) => (i ? 'L' : '') + r(x + a * size) + ' ' + r(y + b * size))}z`;

  /* All the land: one shape for the beach, and one for each terrain. */
  function land({ hexes }, tiles) {
    const all = sum(hexes, h => hexagon(h, 60));
    const { tint } = IT.Themes, sand = tint('sand', SAND);
    return `<path d="${all}" fill="${sand}" stroke="${sand}" stroke-width="30" stroke-linejoin="round"/>` + sum(Object.keys(FLAT), terrain =>
      `<path d="${sum(hexes.filter(h => tiles[h.id].terrain === terrain), h => hexagon(h, 57))}" fill="${tint(terrain, FLAT[terrain])}"/>`);
  }

  /* The window on an island: as wide and tall as it is, and some sea. */
  function frame({ vertices }, sea) {
    const x = r(Math.max(...vertices.map(v => Math.abs(v.x)))) + sea, y = r(Math.max(...vertices.map(v => Math.abs(v.y)))) + sea;
    return `viewBox="${-x} ${-y} ${2 * x} ${2 * y}"`;
  }

  const middle = (topo, edge) => {
    const a = topo.vertices[topo.edges[edge].a], b = topo.vertices[topo.edges[edge].b];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  /* ---- 2. The preview ---------------------------------------------------------------------------- */

  /* `color` is for the rings around the ports. The names of the icons are those of icons.js. */
  function island({ tiles, ports = [], wrecks = [] }, { color = INK } = {}) {
    const topo = IT.Board.topoFor(tiles.length), large = Math.sqrt(tiles.length / 19);
    const size = r(34 + 7 * large), disc = r(24 * large ** .5), hot = n => n === 6 || n === 8;
    const numbered = topo.hexes.filter(h => tiles[h.id].token);
    const words = (list, fill) => `<g fill="${fill}">${sum(list, h => `<text x="${r(h.x)}" y="${r(h.y + size * .36)}">${tiles[h.id].token}</text>`)}</g>`;
    /* Out at sea, straight away from the tile that the path belongs to. */
    const berth = edge => {
      const at = middle(topo, edge), h = topo.hexes[topo.edges[edge].hexes[0]];
      return { x: r(at.x + (at.x - h.x) * .72), y: r(at.y + (at.y - h.y) * .72) };
    };
    const port = ({ edge, kind }) => {
      const { x, y } = berth(edge);
      return `<circle cx="${x}" cy="${y}" r="${disc}"/>` + (kind === 'any' ? `<text x="${x}" y="${y + disc * .5}" fill="${INK}" stroke="none" font-size="${r(disc * 1.4)}">3</text>`
        : `<use href="#i-${kind}" x="${x - disc * .75}" y="${y - disc * .75}" width="${disc * 1.5}" height="${disc * 1.5}" stroke="none"/>`);
    };
    const wreck = ({ edge }) => {
      const { x, y } = berth(edge), d = r(disc * .62);
      return `M${x - d} ${y - d}l${2 * d} ${2 * d}M${x + d} ${y - d}l${-2 * d} ${2 * d}`;
    };
    const count = ({ length }, what) => length && `${length} ${what}${length === 1 ? '' : 's'}`;
    const label = [`An island of ${tiles.length} tiles`, count(ports, 'port'), count(wrecks, 'shipwreck')].filter(Boolean).join(', ');
    return `<svg class="island-preview" ${frame(topo, 72 + disc / 2)} role="img" aria-label="${label}">${land(topo, tiles)}` +
      `<path d="${sum(numbered, h => `M${r(h.x)} ${r(h.y)}h.1`)}" fill="none" stroke="${CREAM}" stroke-opacity=".92" stroke-width="${r(size * 1.38)}" stroke-linecap="round"/>` +
      `<g text-anchor="middle" font-weight="700" font-size="${size}">${words(numbered.filter(h => !hot(tiles[h.id].token)), '#2b2a24')}${words(numbered.filter(h => hot(tiles[h.id].token)), '#b8281c')}` +
      `<g fill="${CREAM}" stroke="${color}" stroke-width="${r(disc * .24)}">${sum(ports, port)}</g></g>` +
      (wrecks.length ? `<path d="${sum(wrecks, wreck)}" fill="none" stroke="${CREAM}" stroke-width="${r(disc * .75)}" stroke-linecap="round"/><path d="${sum(wrecks, wreck)}" fill="none" stroke="#6b4327" stroke-width="${r(disc * .4)}" stroke-linecap="round"/>` : '') +
      '</svg>';
  }

  /* ---- 3. The map in the corner -------------------------------------------------------------------- */

  const LARGE = 61;                    // tiles from which on there is one
  let box = null, topo = null;
  let seen = null;                     // the part of the island that the large map shows, or null for all of it
  let room = '', unit = 0;             // how large the frame around that part is, and pixels per unit here
  let look = '';                       // the pieces as they are drawn

  function init(map) {
    box = document.createElement('div');
    box.className = 'minimap';
    box.hidden = true;
    box.tabIndex = 0;
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Small map of the whole island. Use the arrow keys to move the large one.');
    map.after(box);
    new ResizeObserver(() => { unit = 0; if (seen) see(seen); }).observe(box);
    let held = false;
    const go = (e, done) => {
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(box.firstElementChild.getScreenCTM().inverse());
      IT.Camera.look({ x: at.x, y: at.y }, done);
    };
    box.addEventListener('pointerdown', e => {
      if (e.button) return;
      held = true;
      box.setPointerCapture(e.pointerId);
      go(e, false);
    });
    box.addEventListener('pointermove', e => { if (held) go(e, false); });
    const end = e => { if (held) { held = false; if (e.type === 'pointerup') go(e, true); else IT.Camera.look(middleOf(seen), true); } };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('keydown', e => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!way || !seen || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      const { x, y } = middleOf(seen);
      IT.Camera.look({ x: x + way[0] * seen.width / 3, y: y + way[1] * seen.height / 3 }, true);
    });
  }
  const middleOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });

  /* A new island. */
  function board(state) {
    topo = IT.Board.topoOf(state);
    look = '';
    box.innerHTML = topo.hexes.length < LARGE ? '' :
      `<svg ${frame(topo, 34)} aria-hidden="true" focusable="false">${land(topo, state.tiles)}<g class="mini-pieces"></g></svg><i class="mini-view"></i>`;
    room = '';
    if (seen) see(seen);               // the same island in other colours
  }

  /* Who stands where. A light edge keeps dark pieces apart from the land, and a dark one the light ones. */
  function pieces(state) {
    const roads = state.players.map(() => ''), homes = state.players.map(() => '');
    for (const e in state.roads) {
      const { a, b } = topo.edges[e], p = topo.vertices[a], q = topo.vertices[b];
      roads[state.roads[e]] += `M${r(p.x)} ${r(p.y)}L${r(q.x)} ${r(q.y)}`;
    }
    for (const v in state.buildings) {
      const { player, type } = state.buildings[v], { x, y } = topo.vertices[v], d = type === 'haven' ? 27 : 20;
      homes[player] += type === 'haven' ? `M${r(x - d)} ${r(y + d)}v${-2 * d}h${2 * d}v${2 * d}z` : `M${r(x - d)} ${r(y)}a${d} ${d} 0 1 0 ${2 * d} 0a${d} ${d} 0 1 0 ${-2 * d} 0z`;
    }
    const { x, y } = topo.hexes[state.raider], color = id => IT.SEATS[id].color, edge = id => (IT.SEATS[id].ink === '#ffffff' ? CREAM : INK);
    const all = (list, draw) => sum(list, (d, id) => (d ? draw(d, id) : ''));
    return all(roads, (d, id) => `<path d="${d}" stroke="${edge(id)}" stroke-width="24"/><path d="${d}" stroke="${color(id)}" stroke-width="15"/>`) +
      `<path d="M${r(x)} ${r(y - 46)}l42 78h-84z" fill="#1d1b26" stroke="#ffcf4d" stroke-width="9"/>` +
      all(homes, (d, id) => `<path d="${d}" fill="${color(id)}" stroke="${edge(id)}" stroke-width="9"/>`);
  }

  function draw(state) {
    if (box.firstElementChild) {
      const now = pieces(state);
      if (now !== look) { look = now; box.querySelector('.mini-pieces').innerHTML = now; }
    }
    show();
  }

  const show = () => { box.hidden = !seen || !box.firstElementChild || IT.game.settings.minimap === false; };

  /* camera.js says so in every frame of a movement. */
  function see(part) {
    seen = part;
    if (part && box.firstElementChild) {
      const view = box.querySelector('.mini-view');
      if (box.hidden !== !part) show();
      // The map in the corner stays as it is, so one look at its size is enough.
      const map = box.firstElementChild, { x, y, width } = map.viewBox.baseVal;
      if (!unit) unit = map.clientWidth / width;
      view.style.transform = `translate(${r((part.x - x) * unit)}px, ${r((part.y - y) * unit)}px)`;
      const wide = r(part.width * unit), tall = r(part.height * unit);
      if (room !== wide + ' ' + tall) { room = wide + ' ' + tall; view.style.width = wide + 'px'; view.style.height = tall + 'px'; }
      return;
    }
    if (box.hidden !== !part) show();
  }

  IT.Preview = { island };
  IT.Minimap = { init, board, draw, look: see };
})(globalThis.IT = globalThis.IT || {});
