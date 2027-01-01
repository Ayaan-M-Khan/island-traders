/* render.js: puts the island on the page, keeps it up to date, and lets you point at it.
 *
 * boardArt.js draws the pictures, this file decides when. The sea is drawn once, the tiles once
 * per board, and a piece only when it appears or changes. Whatever stays keeps its DOM node, so
 * nothing flickers and no animation starts twice.
 *
 * The places you may choose ("picks") are one more layer. It slips in where it belongs: tiles
 * lie under the tokens, paths under the buildings, and corners above everything. Each pick is
 * a real button for the mouse, for fingers, for the keyboard and for screen readers.
 *
 * 1 words   2 layers and pieces   3 picks   4 mouse and keyboard   5 motion   6 public functions
 */
(function (IT) {
  'use strict';

  const Art = IT.BoardArt, { topo } = IT.Board;
  const LAYERS = ['tiles', 'tips', 'tokens', 'roads', 'buildings', 'raider', 'picks', 'floats'];
  const RAIDER_Y = -14;              // the raider stands just above the number of its tile

  let svg = null, onPick = null;
  let you = 0;                       // the seat at this screen
  const layer = {};                  // name -> <g>
  const drawn = new Map();           // 'roads12' -> { node, look }
  let raider = null;                 // { node, hex, from }, tile ids
  let picks = [];                    // [{ kind, id, x, y, node }] in reading order
  let picksLook = null;              // what they show, or null on a new board

  /* ---- 1. Words --------------------------------------------------------------------------- */

  const list = new Intl.ListFormat('en-GB');          // "a, b and c"
  const resName = terrain => IT.RES_INFO[terrain].name.toLowerCase();
  const nameOf = p => (p.id === you ? 'you' : p.name);

  function tileName(state, h) {
    const { terrain, token } = state.tiles[h];
    return terrain === 'barrens' ? 'the Barrens' : IT.TERRAIN_NAMES[terrain].toLowerCase() + ' ' + token;
  }

  function tileTip(state, h) {
    const { terrain, token } = state.tiles[h], name = IT.TERRAIN_NAMES[terrain];
    if (state.raider === h) {
      const safe = state.players.filter(p => token && IT.State.isGuarded(state, p.id)).map(nameOf);
      return 'The raider is here: this tile pays ' + (safe.length ? `only ${list.format(safe)}, thanks to Raider Guard` : 'nothing');
    }
    if (terrain === 'barrens') return name + ': pays nothing';
    return `${name}: pays ${resName(terrain)} on a${token === 8 || token === 11 ? 'n' : ''} ${token}`;
  }

  /* The tiles around a corner (3 inland) or a path (2 inland). Where one is missing is the sea. */
  const around = (state, { hexes }, inland) =>
    list.format(hexes.map(h => tileName(state, h)).concat(hexes.length < inland ? 'the sea' : []));

  /* Who has a building on this tile? */
  function neighbours(state, h) {
    const owners = topo.hexes[h].vertices.map(v => state.buildings[v] && state.buildings[v].player);
    return list.format(state.players.filter(p => owners.includes(p.id)).map(nameOf)) || 'nobody';
  }

  /* What a screen reader says for each pick. `n` is "3 of 24". */
  const LABEL = {
    outpost: (state, id, n) => `Outpost spot ${n}, beside ${around(state, topo.vertices[id], 3)}`,
    haven: (state, id, n) => `Upgrade outpost ${n}, beside ${around(state, topo.vertices[id], 3)}`,
    road: (state, id, n) => `Road spot ${n}, between ${around(state, topo.edges[id], 2)}`,
    raider: (state, id) => `Move the raider to ${tileName(state, id)}, next to ${neighbours(state, id)}`
  };

  /* A piece that stands already: "Haven beside jungle 9, clay pit 6 and the sea". */
  const describe = (state, piece, id) => (piece === 'road' ? `Road between ${around(state, topo.edges[id], 2)}`
    : `${piece === 'haven' ? 'Haven' : 'Outpost'} beside ${around(state, topo.vertices[id], 3)}`);

  /* ---- 2. Layers and pieces ----------------------------------------------------------------- */

  const at = (x, y) => `translate(${x.toFixed(1)} ${y.toFixed(1)})`;

  function make(markup) {
    const box = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    box.innerHTML = markup;
    return box.firstElementChild;
  }

  /* Draw one thing, or leave it alone if it already looks right. */
  function put(name, id, look, markup, before = null) {
    const old = drawn.get(name + id);
    if (old && old.look === look) return old.node;
    const node = make(markup());
    if (old) old.node.replaceWith(node); else layer[name].insertBefore(node, before);
    drawn.set(name + id, { node, look });
    return node;
  }

  function drawPieces(state) {
    for (const e in state.roads) {
      put('roads', e, state.roads[e], () => Art.road(topo.edges[e], IT.SEATS[state.roads[e]].color));
    }
    for (const v in state.buildings) {
      const { player, type } = state.buildings[v], { x, y } = topo.vertices[v], owner = state.players[player];
      // A building nearer to us overlaps one behind it, so the layer runs from the top down.
      const nearer = [...layer.buildings.children].find(node => node.dataset.y > y);
      const node = put('buildings', v, type + player, () => Art[type](x, y, IT.SEATS[player].color), nearer);
      node.dataset.y = y;
      node.dataset.tip = (player === you ? 'Your ' : owner.name + '’s ') + type;
    }
  }

  /* The raider, and what it does to the numbers and tooltips of the tiles it leaves and enters. */
  function drawRaider(state) {
    layer.tips.children[state.raider].dataset.tip = tileTip(state, state.raider);      // a Raider Guard comes and goes
    if (raider.hex === state.raider) return;
    const { x, y } = topo.hexes[state.raider];
    raider.from = raider.hex;
    raider.hex = state.raider;
    raider.node.setAttribute('transform', at(x, y + RAIDER_Y));
    for (const h of topo.hexes) {
      const { token } = state.tiles[h.id], raided = h.id === raider.hex;
      if (token) put('tokens', h.id, raided, () => Art.token(token, h, { raided }));
      layer.tips.children[h.id].dataset.tip = tileTip(state, h.id);
    }
    svg.setAttribute('aria-label', `Map of the island: ${topo.hexes.length} tiles. The raider is on ${tileName(state, raider.hex)}.`);
  }

  /* ---- 3. Picks ------------------------------------------------------------------------------- */

  const SPOTS = { hex: topo.hexes, vertex: topo.vertices, edge: topo.edges };
  const BELOW = { hex: 'tokens', edge: 'buildings', vertex: 'floats' };      // the next layer up

  /* A pick around its own (0, 0): the mark, the piece that would stand there, a ring for the
   * keyboard, and on top an invisible shape for the pointer. The shape of a path ends in a point
   * at both corners. That makes it wide, yet it never reaches into the path next to it. */
  const GHOST = '<use class="pick-ghost" href="#map-ghost"/>';
  const stack = (shapes, shape) => shapes.map(shape).join('');
  const circles = (...shapes) => stack(shapes, ([name, r]) => `<circle class="${name}" r="${r}"/>`);
  const PICTURE = {
    outpost: circles(['spot-pulse', 13], ['spot', 10], ['spot-core', 5], ['pick-halo', 19]) + GHOST + circles(['pick-ring', 22], ['pick-hit', 25]),
    haven: circles(['spot-pulse', 19], ['spot-ring-edge', 20], ['spot-ring', 20], ['pick-halo', 20]) + GHOST + circles(['pick-ring', 24], ['pick-hit', 26]),
    road: stack(['spot-pulse-road', 'spot-road-edge', 'spot-road', 'spot-road-core'], name => `<path class="${name}" d="M-17 0H17"/>`) +
      '<rect class="pick-halo" x="-28" y="-10.5" width="56" height="21" rx="7"/>' + GHOST + '<rect class="pick-ring" x="-31" y="-13.5" width="62" height="27" rx="9"/>' +
      '<path class="pick-hit" d="M-30 0L-20.8-16H20.8L30 0L20.8 16H-20.8z"/>',
    raider: '<use class="pick-ring" href="#ba-hex"/><use class="spot-tile" href="#ba-hex"/>' +
      `<g transform="translate(0 ${RAIDER_Y})">${GHOST}</g><use class="pick-hit" href="#ba-hex" transform="scale(1.083)"/>`
  };

  /* One piece at (0, 0), which every pick shows when it is pointed at. */
  function drawGhost(piece, color) {
    const art = piece === 'road' ? Art.road(topo.edges[0], color) : Art[piece](0, 0, color);
    const ghost = make(art).querySelector('.ba-pop');      // leaves out the group with its position
    ghost.id = 'map-ghost';
    svg.querySelector('#map-ghosts').replaceChildren(ghost);
  }

  function place(kind, id) {
    const spot = SPOTS[kind][id];
    if (kind !== 'edge') return { kind, id, x: spot.x, y: spot.y, transform: at(spot.x, spot.y) };
    const a = topo.vertices[spot.a], b = topo.vertices[spot.b];
    // The same place and angle as the road itself.
    return { kind, id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, transform: Art.road(spot, '#000000').match(/transform="(.*?)"/)[1] };
  }

  const nearest = (to, cost) => picks.reduce((best, p) => (cost(p, to) < cost(best, to) ? p : best), picks[0]);
  const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  /* Returns whether the keyboard was on a pick and now has nothing to hold on to. */
  function drawPicks(state, targets) {
    const look = targets ? [targets.piece, targets.color, ...targets.ids].join() : '';
    if (look === picksLook) return false;
    picksLook = look;
    const held = picks.find(p => p.node === document.activeElement && p.node.matches(':focus-visible'));
    picks = [];
    svg.dataset.picks = targets ? targets.kind : '';
    if (targets) {
      const { kind, piece, ids, color } = targets;
      picks = ids.map(id => place(kind, id)).sort((p, q) => Math.round(p.y - q.y) || p.x - q.x);
      drawGhost(piece, color);
      // The heart of every mark has your colour. White would not show on white, so that seat has ink.
      const { ink } = IT.SEATS[you], pale = ink !== '#ffffff';
      layer.picks.style.setProperty('--pc', pale ? ink : color);
      layer.picks.classList.toggle('is-crowded', ids.length > 12);
      layer[BELOW[kind]].before(layer.picks);
    }
    layer.picks.innerHTML = picks.map((p, i) =>
      `<g class="pick" role="button" tabindex="${i ? -1 : 0}" transform="${p.transform}">${PICTURE[targets.piece]}</g>`).join('');
    picks.forEach((p, i) => {
      p.node = layer.picks.children[i];
      p.node.setAttribute('aria-label', LABEL[targets.piece](state, p.id, i + 1 + ' of ' + picks.length));
    });
    // The keyboard was on a pick that is gone now. Someone using the mouse is left in peace.
    if (held && picks.length) nearest(held, distance).node.focus();
    return Boolean(held) && !picks.length;
  }

  /* ---- 4. Mouse and keyboard --------------------------------------------------------------------- */

  const pickAt = target => picks.find(p => p.node === target.closest('.pick'));
  const choose = ({ kind, id }) => onPick({ kind, id });

  function onClick(e) {
    const here = pickAt(e.target);
    if (here) choose(here);
  }

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  /* The next pick in one direction. Those far off to the side only count if nothing lies ahead. */
  function toward(from, [dx, dy]) {
    const cost = p => {
      const x = p.x - from.x, y = p.y - from.y, ahead = x * dx + y * dy, aside = Math.abs(x * dy - y * dx);
      return ahead < 1 ? Infinity : ahead + aside * (aside > ahead * 1.01 ? 4 : 1.2);
    };
    const next = nearest(from, cost);
    return cost(next) < Infinity ? next : from;
  }

  function onKey(e) {
    const here = pickAt(e.target);
    if (!here || e.ctrlKey || e.metaKey || e.altKey) return;
    if (ARROWS[e.key]) toward(here, ARROWS[e.key]).node.focus();
    else if (e.key !== 'Enter' && e.key !== ' ') return;
    else if (!e.repeat) choose(here);      // one press, one choice, however long it lasts
    e.preventDefault();                    // no scrolling
  }

  /* One tab stop for all picks: the last one that had the focus. */
  function onFocus(e) {
    const here = pickAt(e.target);
    if (here) for (const p of picks) p.node.setAttribute('tabindex', p === here ? 0 : -1);
  }

  /* ---- 5. Motion ------------------------------------------------------------------------------------ */

  /* Lend a node a class while its animation plays. A timer takes it back, which also works in a
   * hidden tab or when the animation never ran. */
  const timers = new WeakMap();
  function lend(what, name, ms, delay = 0) {
    const { node } = drawn.get(what) || {};
    if (!node) return;
    clearTimeout(timers.get(node));
    node.style.setProperty('--d', delay + 'ms');
    if (node.classList.contains(name)) { node.classList.remove(name); node.getBoundingClientRect(); }   // start over
    node.classList.add(name);
    timers.set(node, setTimeout(() => {
      node.classList.remove(name);
      node.style.removeProperty('--d');
    }, ms + delay));
  }

  /* Keep settle rings and floating resource pills in separate sub-groups so neither wipes the other. */
  function fxGroup(name) {
    let g = layer.floats.querySelector('.' + name);
    if (!g) {
      g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', name);
      layer.floats.append(g);
    }
    return g;
  }

  /* Subtle expanding tabletop ring beneath a newly placed piece, landed raider, or paid token. */
  function spawnRing(x, y, kind, r = 14, ms = 620, delay = 0) {
    const g = fxGroup('fx-rings');
    const ring = make(`<g class="fx-ring fx-${kind}" transform="${at(x, y)}" style="--d:${delay}ms"><circle class="fx-ring-outer" r="${r}"/>${kind === 'haven' ? `<circle class="fx-ring-inner" r="${Math.max(6, r - 5)}"/>` : ''}</g>`);
    g.append(ring);
    setTimeout(() => ring.remove(), ms + delay + 80);
  }

  /* The raider slides in a gentle arc to its new tile with a soft lean; its shadow glides below. */
  let raiderTimer = 0;
  function glide(destHex) {
    const from = topo.hexes[raider.from], to = topo.hexes[raider.hex];
    if (!from || !to) return;
    const dx = to.x - from.x;
    const lean = Math.max(-7, Math.min(7, dx * 0.04));
    const timing = { duration: 640, easing: 'cubic-bezier(.42, 0, .2, 1)' };
    raider.node.animate([
      { transform: `translate(${from.x}px, ${from.y + RAIDER_Y}px)` },
      { transform: `translate(${to.x}px, ${to.y + RAIDER_Y}px)` }
    ], timing);
    raider.node.querySelector('.ba-pop').animate([
      { transform: 'translateY(0) rotate(0deg) scale(1, 1)', offset: 0 },
      { transform: `translateY(-28px) rotate(${lean.toFixed(1)}deg) scale(1.03, .98)`, offset: 0.48 },
      { transform: 'translateY(0) rotate(0deg) scale(1.07, .92)', offset: 0.88 },
      { transform: 'translateY(-3px) rotate(0deg) scale(.98, 1.02)', offset: 0.95 },
      { transform: 'translateY(0) rotate(0deg) scale(1, 1)', offset: 1 }
    ], timing);
    clearTimeout(raiderTimer);
    raiderTimer = setTimeout(() => {
      if (document.hidden || raider.hex !== destHex) return;
      spawnRing(to.x, to.y + RAIDER_Y + 13, 'raider', 15, 520);
      lend('tokens' + destHex, 'is-raided-hit', 460);
    }, 560);
  }

  /* "+2" in the owner's colour rises calmly from every building that was paid, gently staggered. */
  let gainTimer = 0;
  function showGains(paid, calm) {
    const box = fxGroup('fx-gains');
    box.innerHTML = paid.map(({ player, vertex, res, n }, i) => {
      const { x, y } = topo.vertices[vertex], { color, ink } = IT.SEATS[player];
      const below = paid.slice(0, i).filter(p => p.vertex === vertex).length;      // two tiles may pay one building
      const delay = calm ? 0 : 350 + Math.min(i * 70, 320);
      return `<g transform="${at(x, y - (n > 1 ? 40 : 30))}"><g class="gain" style="--d:${delay}ms"><g transform="translate(0 ${-28 * below})">` +
        `<rect x="-26" y="-13.5" width="52" height="27" rx="13.5" fill="#12333a"/><rect x="-24" y="-11.5" width="48" height="23" rx="11.5" fill="${color}" stroke="#fffdf7" stroke-width="1.6"/>` +
        `<circle cx="-12" r="10" fill="#fff6dd"/><use href="#i-${res}" x="-20" y="-8" width="16" height="16"/><text x="10" y="5.5" fill="${ink}">+${n}</text></g></g></g>`;
    }).join('');
    clearTimeout(gainTimer);
    gainTimer = setTimeout(() => box.replaceChildren(), calm ? 2000 : 2400);
  }

  /* ---- 6. Public functions ----------------------------------------------------------------------------- */

  /* pick({ kind: 'vertex' | 'edge' | 'hex', id }) is called when you choose a place. */
  function init(map, pick) {
    svg = map;
    onPick = pick;
    svg.setAttribute('viewBox', '-306 -282 612 564');
    svg.setAttribute('role', 'group');
    const wx = IT.Weather ? IT.Weather.createPlan({ seed: 17 }) : null;
    svg.innerHTML = Art.defs() + (wx ? IT.Weather.renderDefs() : '') + '<defs id="map-ghosts"></defs>' +
      Art.sea() + (wx ? IT.Weather.renderSeaMarkup(wx) : '') + Art.island(topo) +
      LAYERS.map(name => `<g class="map-${name}"${name === 'picks' ? '' : ' aria-hidden="true"'}></g>`).join('') +
      (wx ? IT.Weather.renderSkyMarkup(wx) : '');
    for (const name of LAYERS) layer[name] = svg.querySelector('.map-' + name);
    svg.addEventListener('click', onClick);
    svg.addEventListener('keydown', onKey);
    // Not on the map itself: Chromium makes an SVG that listens to the focus a tab stop of its own.
    svg.parentNode.addEventListener('focusin', onFocus);
  }

  /* A new island: draw the tiles and clear everything that stood on the old ones. */
  function newBoard(state) {
    clearTimeout(gainTimer);
    clearTimeout(raiderTimer);
    for (const name of LAYERS) layer[name].replaceChildren();
    drawn.clear();
    picks = [];
    picksLook = null;
    layer.tiles.innerHTML = topo.hexes.map(h => Art.tile(state.tiles[h.id].terrain, h)).join('');
    // Slightly larger than the tile, so that a tooltip sits above the mark on the tile's top corner.
    layer.tips.innerHTML = topo.hexes.map(h => `<use href="#ba-hex" transform="${at(h.x, h.y)}scale(1.16)"/>`).join('');
    layer.raider.innerHTML = Art.raider(0, 0);
    raider = { node: layer.raider.firstElementChild, hex: null, from: null };
  }

  /* Bring the picture up to date for the player in this seat. targets is null or { kind, piece, ids, color }.
   * Returns true if that took the focus away from the keyboard. */
  function draw(state, targets, seat) {
    you = seat;
    drawRaider(state);
    drawPieces(state);
    return drawPicks(state, targets);
  }

  /* Show what just happened. draw() has already drawn the result, so this may be skipped. */
  function animate(state, events) {
    if (document.hidden) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const e of events) {
      if (e.type === 'build' && !calm) {
        lend(e.piece === 'road' ? 'roads' + e.edge : 'buildings' + e.vertex, 'is-new', e.piece === 'haven' ? 700 : 580);
        if (e.piece === 'outpost' || e.piece === 'haven') {
          const { x, y } = topo.vertices[e.vertex];
          spawnRing(x, y + (e.piece === 'haven' ? 10 : 9), e.piece === 'haven' ? 'haven' : 'dust', e.piece === 'haven' ? 16 : 12, e.piece === 'haven' ? 680 : 500, e.piece === 'haven' ? 110 : 120);
        }
      }
      if (e.type === 'raider' && !calm) glide(e.hex);
      if (e.type === 'produce') {
        e.hexes.forEach((h, i) => {
          const delay = calm ? 0 : i * 65;
          lend('tokens' + h, 'is-rolled', 1550, delay);
          if (!calm && topo.hexes[h]) {
            spawnRing(topo.hexes[h].x, topo.hexes[h].y + 18, 'pay', 17, 680, 320 + delay);
          }
        });
        showGains(e.paid, calm);
      }
    }
  }

  IT.Render = { init, newBoard, draw, animate, describe };
})(globalThis.IT = globalThis.IT || {});
