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
 * What portArt.js draws lies between the shore and the numbers, and is drawn again when it changes. This file
 * only brings it clicks, taps and keys.
 *
 * A finger hides what it points at. So its tap goes to the nearest pick, and at first only shows the
 * piece there ("aims"). A second tap, or the button in the bar below, places it.
 *
 * 1 words   2 layers and pieces   3 picks   4 aiming   5 mouse, fingers and keyboard   6 motion
 * 7 public functions
 */
(function (IT) {
  'use strict';

  const Art = IT.BoardArt;
  let topo = IT.Board.topo;          // the geometry of the island on the table, see newBoard()
  const LAYERS = ['tiles', 'tips', 'shore', 'tokens', 'roads', 'buildings', 'raider', 'picks', 'floats'];
  const RAIDER_Y = -14;              // the raider stands just above the number of its tile

  let svg = null, onPick = null;
  let you = 0;                       // the seat at this screen
  const layer = {};                  // name -> <g>
  const drawn = new Map();           // 'roads12' -> { node, look }
  let raider = null;                 // { node, hex, from }, tile ids
  let picks = [];                    // [{ kind, id, x, y, node }] in reading order
  let picksLook = null;              // what they show, or null on a new board
  let piece = null;                  // what they would place
  let aimed = null;                  // the pick that a finger has chosen, but that is not placed yet
  let bar = null, told = null;       // the question about it, and the same for a screen reader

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

  /* What the button says that places it. */
  const ACTION = { outpost: 'Place outpost', haven: 'Upgrade to haven', road: 'Build road', raider: 'Move raider here' };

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

  /* Write something down on a node, but only if it is news. */
  const note = (node, key, text) => { if (node.dataset[key] !== text) node.dataset[key] = text; };

  function drawPieces(state) {
    for (const e in state.roads) {
      put('roads', e, state.roads[e], () => IT.Themes.sign(Art.road(topo.edges[e], IT.SEATS[state.roads[e]].color, topo), state.roads[e], 'road'));
    }
    for (const v in state.buildings) {
      const { player, type } = state.buildings[v], { x, y } = topo.vertices[v], owner = state.players[player];
      // A building nearer to us overlaps one behind it, so the layer runs from the top down.
      const nearer = [...layer.buildings.children].find(node => node.dataset.y > y);
      const node = put('buildings', v, type + player, () => IT.Themes.sign(Art[type](x, y, IT.SEATS[player].color), player, type), nearer);
      note(node, 'y', String(y));
      note(node, 'tip', (player === you ? 'Your ' : owner.name + '’s ') + type);
    }
  }

  /* The raider, and what it does to the numbers and tooltips of the tiles it leaves and enters. */
  function drawRaider(state) {
    note(layer.tips.children[state.raider], 'tip', tileTip(state, state.raider));      // a Raider Guard comes and goes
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

  const SPOTS = { hex: 'hexes', vertex: 'vertices', edge: 'edges' };      // their lists in the geometry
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
    const art = piece === 'road' ? Art.road(topo.edges[0], color, topo) : Art[piece](0, 0, color);
    const ghost = make(art).querySelector('.ba-pop');      // leaves out the group with its position
    ghost.id = 'map-ghost';
    svg.querySelector('#map-ghosts').replaceChildren(ghost);
  }

  function place(kind, id) {
    const spot = topo[SPOTS[kind]][id];
    if (kind !== 'edge') return { kind, id, x: spot.x, y: spot.y, transform: at(spot.x, spot.y) };
    const a = topo.vertices[spot.a], b = topo.vertices[spot.b];
    // The same place and angle as the road itself.
    return { kind, id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, along: { x: (b.x - a.x) / topo.size, y: (b.y - a.y) / topo.size }, transform: Art.road(spot, '#000000', topo).match(/transform="(.*?)"/)[1] };
  }

  const nearest = (to, cost) => picks.reduce((best, p) => (cost(p, to) < cost(best, to) ? p : best), picks[0]);
  const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

  /* Returns whether the keyboard was on a pick and now has nothing to hold on to. */
  function drawPicks(state, targets) {
    const look = targets ? [targets.piece, targets.color, ...targets.ids].join() : '';
    if (look === picksLook) return false;
    picksLook = look;
    aim(null);
    const held = picks.find(p => p.node === document.activeElement && p.node.matches(':focus-visible'));
    picks = [];
    svg.dataset.picks = targets ? targets.kind : '';
    if (targets) {
      const { kind, ids, color } = targets;
      piece = targets.piece;
      picks = ids.map(id => place(kind, id)).sort((p, q) => Math.round(p.y - q.y) || p.x - q.x);
      drawGhost(piece, color);
      // The heart of every mark has your colour. White would not show on white, so that seat has ink.
      layer.picks.style.setProperty('--pc', Art.isPale(color) ? IT.SEATS[you].ink : color);
      layer.picks.classList.toggle('is-crowded', ids.length > 12);
      layer[BELOW[kind]].before(layer.picks);
    }
    layer.picks.innerHTML = picks.map((p, i) =>
      `<g class="pick" role="button" tabindex="${i ? -1 : 0}" transform="${p.transform}">${PICTURE[piece]}</g>`).join('');
    picks.forEach((p, i) => {
      p.node = layer.picks.children[i];
      p.node.setAttribute('aria-label', LABEL[piece](state, p.id, i + 1 + ' of ' + picks.length));
    });
    // The keyboard was on a pick that is gone now. Someone using the mouse is left in peace.
    IT.Camera.approach(picks);
    if (picks.length) IT.Camera.seek(picks);
    if (held && picks.length) nearest(held, distance).node.focus();
    return Boolean(held) && !picks.length;
  }

  /* ---- 4. Aiming ------------------------------------------------------------------------------------ */

  const choose = ({ kind, id }) => onPick({ kind, id });

  /* Show the piece in this place and ask, or take it back: aim(null). */
  function aim(here) {
    if (aimed) aimed.node.classList.remove('is-aimed');
    if (!here && !aimed) return;
    aimed = here;
    bar.hidden = !here;
    svg.classList.toggle('is-aiming', Boolean(here));
    told.textContent = here ? `${here.node.getAttribute('aria-label')}. Choose it again, or press ${ACTION[piece]}.` : '';
    if (here) {
      here.node.classList.add('is-aimed');
      bar.querySelector('span').textContent = ACTION[piece];
    }
    IT.Camera.makeRoom(here);
  }

  /* The answer to the question. Returns whether there was one. */
  function answer(yes) {
    const here = aimed;
    if (!here) return false;
    const inBar = bar.contains(document.activeElement);
    if (yes) choose(here); else aim(null);
    if (inBar && bar.hidden) { const next = here.node.isConnected ? here : picks[0]; if (next) next.node.focus({ preventScroll: true }); }
    return true;
  }

  function drawBar() {
    bar = document.createElement('div');
    bar.className = 'aim';
    bar.hidden = true;
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Place it here?');
    bar.innerHTML = `<button class="btn jungle" type="button" data-do="aim:yes">${IT.Icons.svg('check')}<span></span></button>` +
      `<button class="btn quiet" type="button" data-do="aim:no" aria-label="Not here">${IT.Icons.svg('close')}</button>`;
    told = document.createElement('p');
    told.className = 'sr-only';
    told.setAttribute('role', 'status');
    svg.after(bar, told);
  }

  /* ---- 5. Mouse, fingers and keyboard --------------------------------------------------------------- */

  const REACH = 30;                  // pixels between a finger and the place it means
  const HALF = { vertex: 25, edge: 16 };      // a mark may be larger than that, close up: half its size on the map

  const pickAt = target => picks.find(p => p.node === target.closest('.pick'));

  /* The pick that a finger means, or nothing. For a tile that is the one under it, or beside it at the coast. */
  function under(x, y) {
    if (!picks.length) return null;
    const at = IT.Camera.toMap(x, y), pixels = IT.Camera.pixels();
    if (picks[0].kind === 'hex') {
      const h = topo.hexes.reduce((a, b) => (distance(b, at) < distance(a, at) ? b : a));
      return distance(h, at) < topo.size + REACH / pixels ? picks.find(p => p.id === h.id) : null;
    }
    // A path is as long as its mark. At the corner, where three of them meet, none would be nearer.
    const far = p => {
      const on = p.along ? Math.max(-17, Math.min(17, (at.x - p.x) * p.along.x + (at.y - p.y) * p.along.y)) : 0;
      return on ? Math.hypot(at.x - p.x - on * p.along.x, at.y - p.y - on * p.along.y) : distance(p, at);
    };
    const best = nearest(at, far);
    return far(best) <= Math.max(REACH / pixels, HALF[best.kind]) ? best : null;
  }

  /* A tap becomes a click on the pick that was meant. So what ui.js knows about double clicks holds for it too. */
  let tiny = false;                  // was it that small when the finger came down?
  function onTap(x, y, { pointerType }) {
    tiny = IT.Camera.tiny();
    const here = under(x, y), berth = berthUnder(x, y, here);
    if (berth) { inspect(berth); return true; }
    if (!here) return nearBerth(x, y);
    if (here !== aimed) IT.Camera.magnify(x, y);
    here.node.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y, pointerType }));
    return true;
  }

  const coarse = matchMedia('(pointer: coarse)');
  function onClick(e) {
    const here = pickAt(e.target), berth = berthAt(e.target);
    if (berth) return inspect(berth);
    if (!here) return;
    // A screen reader on a phone may click without any pointer.
    const finger = e.pointerType ? e.pointerType !== 'mouse' : !e.detail && coarse.matches;
    // Where places are smaller than a finger, there is always the question.
    if (finger && here !== aimed && (IT.game.settings.confirm || tiny)) aim(here); else choose(here);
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
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const here = pickAt(e.target), berth = berthAt(e.target);
    if (berth) return onBerthKey(e, berth);
    if (!here) return;
    if (ARROWS[e.key]) toward(here, ARROWS[e.key]).node.focus();
    else if (e.key !== 'Enter' && e.key !== ' ') return;
    else if (!e.repeat) choose(here);      // one press, one choice, however long it lasts
    e.preventDefault();                    // no scrolling
  }

  /* One tab stop for all picks: the last one that had the focus. */
  function onFocus(e) {
    const here = pickAt(e.target), berth = berthAt(e.target);
    if (berth) {
      for (const node of berths()) node.setAttribute('tabindex', node === berth ? 0 : -1);
      if (keyBerth()) { light(berth); IT.Camera.seek([middleOf(berth)]); }
    } else if (lit && !e.target.closest('dialog')) light(null);
    if (!here) return;
    for (const p of picks) p.node.setAttribute('tabindex', p === here ? 0 : -1);
    if (here.node.matches(':root:not(.by-pointer) :focus-visible')) IT.Camera.seek([here]);
  }

  /* Ports and shipwrecks are drawn by portArt.js, which also knows what to say about one of them. They share one
   * tab stop, and the arrow keys walk along the coast. */
  const BERTH = '.port, .wreck';
  const berths = () => [...layer.shore.querySelectorAll(BERTH)];
  const berthAt = target => { const node = target.closest(BERTH); return node && layer.shore.contains(node) ? node : null; };
  const nameOfBerth = node => (node.matches('.port') ? ['port', +node.dataset.port] : ['wreck', +node.dataset.wreck]);
  const inspect = node => { if (!IT.PortArt.inspect) return; light(node); IT.PortArt.inspect(...nameOfBerth(node)); };

  /* The one somebody points at, by mouse, by key or by finger: it and the two corners that lead to it light up.
   * After its dialog that lasts a moment longer, since only now one sees all of it. */
  let lit = null, dimming = 0;         // its name, and the timer that ends this
  function light(node, ms) {
    clearTimeout(dimming);
    if (ms) { dimming = setTimeout(light, ms, null); return; }
    const name = node && nameOfBerth(node).join();
    if (name === lit) return;
    for (const old of svg.querySelectorAll('.is-lit, .port-access')) if (old.matches('.is-lit')) old.classList.remove('is-lit'); else old.remove();
    lit = name;
    if (!node) return;
    node.classList.add('is-lit');
    layer.floats.prepend(make(IT.PortArt.access(IT.game.state, topo, ...nameOfBerth(node))));
  }
  const keyBerth = () => { const node = document.activeElement, berth = node && svg.contains(node) && berthAt(node); return berth && berth.matches(':root:not(.by-pointer) :focus-visible') ? berth : null; };
  function onPoint(e) {
    if (e.pointerType !== 'mouse' || document.querySelector('dialog[open]')) return;
    const from = berthAt(e.target), to = e.relatedTarget instanceof Element ? berthAt(e.relatedTarget) : null;
    if (e.type === 'pointerover' ? from : from && !to) light(e.type === 'pointerover' ? from : keyBerth());
  }

  /* Its place on the map: the middle of the path that leads to it. */
  function middleOf(node) {
    const [kind, i] = nameOfBerth(node), { a, b } = topo.edges[IT.game.state[kind + 's'][i].edge];
    return { x: (topo.vertices[a].x + topo.vertices[b].x) / 2, y: (topo.vertices[a].y + topo.vertices[b].y) / 2 };
  }

  /* The port under a finger, unless that is nearer to the place it may choose. */
  function berthUnder(x, y, pick) {
    const top = document.elementFromPoint(x, y), node = top && berthAt(top);
    if (!node || !pick) return node;
    const r = node.getBoundingClientRect(), at = IT.Camera.toMap(x, y);
    return Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y) < distance(pick, at) * IT.Camera.pixels() ? node : null;
  }

  /* Nothing to choose here, but perhaps a ship within reach of the finger. */
  function nearBerth(x, y) {
    const far = node => { const r = node.getBoundingClientRect(); return Math.hypot(Math.max(0, r.left - x, x - r.right), Math.max(0, r.top - y, y - r.bottom)); };
    const [near] = berths().sort((a, b) => far(a) - far(b));
    if (!near || far(near) > REACH / 2) return false;
    inspect(near);
    return true;
  }
  function onBerthKey(e, berth) {
    const all = berths(), step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (step) all[(all.indexOf(berth) + step + all.length) % all.length].focus();
    else if (e.key !== 'Enter' && e.key !== ' ') return;
    else if (!e.repeat) inspect(berth);
    e.preventDefault();
  }

  let shore = null;                  // the markup of everything that lies there
  function drawShore(state) {
    const now = IT.PortArt.layer(state, topo, you);
    // Only what looks different is drawn again, so that the other ships go on floating.
    now.forEach((markup, i) => {
      if (shore && markup === shore[i]) return;
      const node = make(markup), old = berths()[i], held = old && old === document.activeElement;
      node.setAttribute('tabindex', old ? old.getAttribute('tabindex') : i ? -1 : 0);      // one stop for all of them
      if (nameOfBerth(node).join() === lit) node.classList.add('is-lit');
      if (old) old.replaceWith(node); else layer.shore.append(node);
      if (held) node.focus({ preventScroll: true });
    });
    for (const old of berths().slice(now.length)) old.remove();
    shore = now;
  }

  /* ---- 6. Motion ------------------------------------------------------------------------------------ */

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

  /* A seven: the raider wakes up, once the dice lie still. */
  function alarm() {
    const { node } = raider;
    node.classList.remove('is-awake');
    node.getBoundingClientRect();
    node.classList.add('is-awake');
    setTimeout(() => node.classList.remove('is-awake'), 1300);
    spawnRing(topo.hexes[raider.hex].x, topo.hexes[raider.hex].y + RAIDER_Y + 10, 'alarm', 20, 700, 520);
  }

  /* The winner's pieces jump for joy, one after the other from the west to the east, while the result is on its way. */
  function cheer(state, winner) {
    const mine = Object.keys(state.buildings).filter(v => state.buildings[v].player === winner).map(v => topo.vertices[v]).sort((a, b) => a.x - b.x);
    mine.forEach((v, i) => {
      const delay = 120 + i * Math.min(90, 500 / mine.length);
      lend('buildings' + v.id, 'is-cheering', 760, delay);
      spawnRing(v.x, v.y + 9, 'haven', 16, 680, delay + 240);
    });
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

  /* Splinters and dust that jump out from under a new piece, in the colour of its owner. */
  function spawnChips(x, y, color, n, ms = 560, delay = 130) {
    const chips = make(`<g class="fx-chips" transform="${at(x, y)}" style="--d:${delay}ms">${[...Array(n)].map((_, i) => {
      const a = Math.PI * (1.08 + .84 * (i + .5) / n), far = 20 + 9 * (i % 3);
      return `<rect x="-2.4" y="-1.6" width="4.8" height="3.2" rx="1" fill="${i % 2 ? '#fff6dd' : color}" style="--x:${(Math.cos(a) * far).toFixed(1)}px;--y:${(Math.sin(a) * far).toFixed(1)}px"/>`;
    }).join('')}</g>`);
    fxGroup('fx-rings').append(chips);
    setTimeout(() => chips.remove(), ms + delay + 80);
  }

  /* Goods that fly across the page: from a tile into your hand, and between those who trade. They only show what
   * has happened already, so nothing waits for them, and where a start or an end is out of sight there is none. */
  const MOST_FLIGHTS = 10;
  let hold = null;                   // the layer over the page
  function fly(flights) {
    hold = hold || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'flights' }));
    hold.setAttribute('aria-hidden', 'true');
    flights.filter(f => f.from && f.to).slice(0, MOST_FLIGHTS).forEach(({ icon, from, to, delay = 0 }, i) => {
      const chip = Object.assign(document.createElement('i'), { innerHTML: IT.Icons.svg(icon) });
      const put = (x, y, size) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${size})`;
      const lift = Math.min(90, 24 + Math.hypot(to.x - from.x, to.y - from.y) * .16), side = (i % 3 - 1) * 12;
      hold.append(chip);
      const flight = chip.animate([
        { transform: put(from.x, from.y, .5), opacity: 0, easing: 'ease-out' },
        { transform: put(from.x + (to.x - from.x) * .12, from.y + (to.y - from.y) * .12 - lift * .55, 1), opacity: 1, offset: .2, easing: 'ease-in-out' },
        { transform: put((from.x + to.x) / 2 + side, (from.y + to.y) / 2 - lift, 1.05), opacity: 1, offset: .55, easing: 'ease-in' },
        { transform: put(to.x, to.y, .7), opacity: 1, offset: .94 },
        { transform: put(to.x, to.y, .5), opacity: 0 }
      ], { duration: 560, delay: delay + i * 55, fill: 'both' });
      flight.onfinish = flight.oncancel = () => chip.remove();
    });
  }

  /* The middle of something on the page, if one can see it. */
  function spotOf(q) {
    const node = document.querySelector('.game-screen ' + q), r = node && node.getBoundingClientRect();
    return r && r.width && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  const inHand = res => spotOf(`.res-card[data-res="${res}"]`) || spotOf(`.plaque:nth-child(${you + 1})`);
  const seatOf = id => spotOf(`.plaque:nth-child(${id + 1})`);

  /* A place on the map, or the edge of what one sees of it in that direction. */
  function onPage({ x, y }) {
    const m = svg.getScreenCTM(), r = svg.parentNode.getBoundingClientRect(), within = (n, low, high) => Math.max(low, Math.min(high, n));
    return m && r.width ? { x: within(m.a * x + m.e, r.left + 20, r.right - 20), y: within(m.d * y + m.f, r.top + 20, r.bottom - 20) } : null;
  }

  function flyHome(state, { hexes, paid }) {
    fly(paid.filter(p => p.player === you).flatMap(({ vertex, res, n }) => {
      const h = hexes.find(h => state.tiles[h].terrain === res && topo.hexes[h].vertices.includes(vertex));
      return h === undefined ? [] : Array(n).fill({ icon: res, from: onPage(topo.hexes[h]), to: inHand(res), delay: 90 });
    }));
  }

  /* What you gave and got is the difference to the hand that you had. Of a trade between others one only sees that
   * something changes hands. At the market only your own trades fly, or the page would never be at rest. */
  let hand = null, lastHand = null;
  function flyTrade(state, e) {
    const mine = e.player === you || e.with === you, other = e.player === you ? e.with : e.player;
    const berth = e.port !== undefined ? `.port[data-port="${e.port}"]` : e.wreck !== undefined ? `.wreck[data-wreck="${e.wreck}"]` : null;
    if (!mine && e.with === undefined && !berth) return;
    const there = berth ? spotOf(berth) : mine && e.with === undefined ? spotOf('[data-do="trade"]') : seatOf(mine ? other : e.with);
    if (!mine) return fly([{ icon: 'trade', from: seatOf(e.player), to: there }, { icon: 'trade', from: there, to: seatOf(e.player), delay: 200 }]);
    const units = way => IT.RESOURCES.flatMap(res => Array(Math.min(3, Math.max(0, way * (hand[res] - lastHand[res])))).fill(res));
    fly([...units(-1).map(icon => ({ icon, from: inHand(icon), to: there })), ...units(1).map(icon => ({ icon, from: there, to: inHand(icon), delay: 260 }))]);
  }

  /* ---- 7. Public functions ----------------------------------------------------------------------------- */

  /* pick({ kind: 'vertex' | 'edge' | 'hex', id }) is called when you choose a place. */
  function init(map, pick) {
    svg = map;
    onPick = pick;
    svg.setAttribute('role', 'group');
    const wx = IT.Weather ? IT.Weather.createPlan({ seed: 17 }) : null;
    const weather = where => (wx ? `<g class="map-weather">${IT.Weather[`render${where}Markup`](wx)}</g>` : '');
    svg.innerHTML = Art.defs() + (wx ? IT.Weather.renderDefs() : '') + '<defs id="map-ghosts"></defs><defs id="map-pictures"></defs>' +
      IT.PortArt.defs() +
      '<g class="map-sea"></g>' + weather('Sea') + '<g class="map-ground"></g>' +
      // The clouds pass over the land, but never over numbers and pieces.
      LAYERS.map(name => `<g class="map-${name}"${['picks', 'shore'].includes(name) ? '' : ' aria-hidden="true"'}></g>${name === 'tiles' ? weather('Sky') : ''}`).join('');
    for (const name of LAYERS) layer[name] = svg.querySelector('.map-' + name);
    drawBar();
    IT.Minimap.init(svg);
    IT.Camera.init(svg, onTap);
    svg.addEventListener('click', onClick);
    document.addEventListener('focusin', e => { if (e.target.closest('dialog')) aim(null); });      // a dialog has opened
    svg.addEventListener('keydown', onKey);
    svg.addEventListener('pointerover', onPoint);
    svg.addEventListener('pointerout', onPoint);
    svg.parentNode.addEventListener('focusout', e => { if (berthAt(e.target) && !document.querySelector('dialog[open]')) light(null, 1); });
    // Not on the map itself: Chromium makes an SVG that listens to the focus a tab stop of its own.
    svg.parentNode.addEventListener('focusin', onFocus);
  }

  /* The sea begins further out around a larger island, and so does the weather. */
  let away = 0;
  function drawSea() {
    if (Art.far(topo) === away) return;
    away = Art.far(topo);
    svg.querySelector('.map-sea').innerHTML = Art.sea(away);
    for (const node of svg.querySelectorAll('.map-weather')) node.setAttribute('transform', `scale(${away.toFixed(3)})`);
  }

  /* How far what is drawn here lies from the middle, so that the map has room for it. */
  function reachOf(node) {
    const { x, y, width, height } = node.getBBox();
    return width ? { x: Math.max(-x, x + width) + 6, y: Math.max(-y, y + height) + 6 } : { x: 0, y: 0 };
  }

  /* The tiles. Those of one terrain take turns with its pictures, so that two alike are rarely close. */
  function drawLand(state) {
    const store = svg.querySelector('#map-pictures'), count = {};
    layer.tiles.innerHTML = topo.hexes.map(h => {
      const { terrain } = state.tiles[h.id], n = count[terrain] = (count[terrain] || 0) + 1;
      if (!store.querySelector('#' + Art.pictureId(terrain, n))) store.append(make(Art.picture(terrain, n)));
      return Art.stamp(terrain, n, h);
    }).join('');
  }

  /* A new island: draw the tiles and clear everything that stood on the old ones. */
  function newBoard(state) {
    clearTimeout(gainTimer);
    clearTimeout(raiderTimer);
    for (const name of LAYERS) layer[name].replaceChildren();
    drawn.clear();
    picks = [];
    picksLook = shore = hand = null;
    topo = IT.Board.topoOf(state);
    you = IT.game.seat || 0;
    drawSea();
    svg.querySelector('.map-ground').innerHTML = Art.island(topo);
    drawLand(state);
    // Slightly larger than the tile, so that a tooltip sits above the mark on the tile's top corner.
    layer.tips.innerHTML = topo.hexes.map(h => `<use href="#ba-hex" transform="${at(h.x, h.y)}scale(1.16)"/>`).join('');
    layer.raider.innerHTML = Art.raider(0, 0);
    raider = { node: layer.raider.firstElementChild, hex: null, from: null };
    aim(null);
    light(null);
    drawShore(state);
    IT.Minimap.board(state);
    IT.Camera.reset(topo, () => reachOf(layer.shore));
  }

  /* The same island in other colours. The view stays where it is. */
  function recolor(state) {
    svg.querySelector('#map-pictures').replaceChildren();
    svg.querySelector('.map-ground').innerHTML = Art.island(topo);
    drawLand(state);
    for (const name of ['roads', 'buildings']) for (const key of [...drawn.keys()].filter(key => key.startsWith(name))) { drawn.get(key).node.remove(); drawn.delete(key); }
    picksLook = null;
    IT.Minimap.board(state);
  }

  /* Bring the picture up to date for the player in this seat. targets is null or { kind, piece, ids, color }.
   * Returns true if that took the focus away from the keyboard. */
  function draw(state, targets, seat) {
    you = seat;
    drawRaider(state);
    drawPieces(state);
    drawShore(state);
    const now = state.players[you].hand;
    if (!hand || IT.RESOURCES.some(res => now[res] !== hand[res])) { lastHand = hand || { ...now }; hand = { ...now }; }
    IT.Minimap.draw(state);
    IT.Camera.label();
    return drawPicks(state, targets);
  }

  /* Show what just happened. draw() has already drawn the result, so this may be skipped. */
  function animate(state, events) {
    if (document.hidden) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm) IT.PortArt.animate(layer.shore, events);
    for (const e of events) {
      if (e.type === 'build' && !calm) {
        lend(e.piece === 'road' ? 'roads' + e.edge : 'buildings' + e.vertex, 'is-new', e.piece === 'haven' ? 700 : 580);
        if (e.piece === 'outpost' || e.piece === 'haven') {
          const { x, y } = topo.vertices[e.vertex];
          spawnChips(x, y + 8, IT.SEATS[e.player].color, e.piece === 'haven' ? 9 : 6);
          spawnRing(x, y + (e.piece === 'haven' ? 10 : 9), e.piece === 'haven' ? 'haven' : 'dust', e.piece === 'haven' ? 16 : 12, e.piece === 'haven' ? 680 : 500, e.piece === 'haven' ? 110 : 120);
        }
      }
      if (e.type === 'build' && e.piece === 'road' && !calm) {
        const { x, y } = place('edge', e.edge);
        spawnChips(x, y + 3, IT.SEATS[e.player].color, 5, 560, 220);
      }
      if (e.type === 'raider' && !calm) glide(e.hex);
      if (e.type === 'raiderRoll' && !calm) alarm();
      if (e.type === 'trade' && !calm) flyTrade(state, e);
      if (e.type === 'steal' && !calm) fly([{ icon: e.res && [e.player, e.victim].includes(you) ? e.res : 'hand', from: seatOf(e.victim), to: seatOf(e.player), delay: 200 }]);
      if (e.type === 'win' && !calm) cheer(state, e.player);
      if (e.type === 'produce') {
        e.hexes.forEach((h, i) => {
          const delay = calm ? 0 : i * 65;
          lend('tokens' + h, 'is-rolled', 1550, delay);
          if (!calm && topo.hexes[h]) {
            spawnRing(topo.hexes[h].x, topo.hexes[h].y + 18, 'pay', 17, 680, 320 + delay);
          }
        });
        showGains(e.paid, calm);
        if (!calm) flyHome(state, e);
      }
    }
  }

  IT.Render = { init, newBoard, recolor, draw, animate, describe, answer, dim: () => light(null, 1500) };
})(globalThis.IT = globalThis.IT || {});
