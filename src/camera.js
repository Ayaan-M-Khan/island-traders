/* camera.js: which part of the island you are looking at, and the fingers, the mouse and the wheel that change it.
 *
 * The island is one large drawing. While it moves, nothing but its CSS transform changes, so the browser
 * does not have to paint a single palm tree again. At rest the same view goes into the viewBox instead.
 * Then the picture is sharp, and getScreenCTM() says where things really are.
 *
 * A view is { x, y, z, up }: the point of the island in the middle of the map's box, how close we are, and
 * how many pixels the map has moved up to make room for a question below it. At zoom 1 the box shows the
 * whole island. Units are those of boardArt.js. Pixels are those of the window.
 *
 * How close one can get depends on the size of the island: a tile always gets as large as on the small one.
 *
 * Nobody else listens to the pointer on the map. A touch that was no movement goes to render.js, which
 * knows what there is to choose.
 *
 * 1 measuring   2 limits   3 showing a view   4 moving by itself   5 fingers and mouse   6 wheel
 * 7 public functions
 */
(function (IT) {
  'use strict';

  let WIDE = 612, TALL = 564;          // the whole island with its surf, which the box shows at zoom 1. See reset()
  const CLOSE = 4, SMALL = { wide: 612, tall: 564 };      // on the small island one gets this close
  let MOST = CLOSE;                    // how close one can get here. A tile then is as large as on the small island
  let STEP = Math.cbrt(MOST);          // three presses of a button lead all the way in, or four where it is further
  const TINY = .5, CLEAR = .72;        // pixels per unit: too small for a finger, and as large as it should be
  const STILL = .6;                    // and from here down the ships do not float
  const SLIP = { mouse: 4, other: 10 };      // pixels a pointer may move and still be a click or a tap
  const TWICE = 350;                   // milliseconds between the two halves of a double tap
  const FADE = 180;                    // milliseconds in which a glide loses two thirds of its speed
  const EDGE = 34;                     // pixels that a place needs around it to be in view

  let panel = null, svg = null, buttons = null, tapped = null;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

  /* ---- 1. Measuring ------------------------------------------------------------------------ */

  const WHOLE = { x: 0, y: 0, z: 1, up: 0 };
  let view = WHOLE;                    // what you are looking at
  let goal = WHOLE;                    // where the map is going. The same, unless it moves by itself
  let drawn = WHOLE;                   // what the viewBox says
  let shift = { x: 0, y: 0, by: 1 };   // the transform that turns this into the view

  let box = { x: 0, y: 0, k: 1 };      // the middle of the map's box in the window, and pixels per unit at zoom 1
  let free = null;                     // the part of the panel that nothing lies over: its edges, and its middle

  function measure() {
    if (due) show();                   // what follows compares the page with `shift`
    const at = svg.getBoundingClientRect(), frame = panel.getBoundingClientRect();
    if (!at.width || !at.height) return false;       // nobody can see it
    box = {
      x: at.left + at.width / 2 - shift.x, y: at.top + at.height / 2 - shift.y,
      k: Math.min(at.width / WIDE, at.height / TALL) / shift.by
    };
    free = spare(frame);
    panel.style.setProperty('--west', free.left - frame.left + 'px');
    panel.style.setProperty('--foot', frame.bottom - free.bottom + 'px');
    return true;
  }

  /* Words, players and the log lie over the map. Take away what they cover, the largest first, and each time on
   * the side where that costs the least. */
  function spare({ left, top, right, bottom }) {
    const area = r => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
    const rest = [...panel.children, ...document.querySelectorAll('.prompt')]      // on a phone the prompt is no child, but lies here
      .filter(node => node !== svg && !node.matches('.zoom, .minimap, .aim, .veil, .log-full') && getComputedStyle(node).clipPath === 'none')
      .map(node => node.getBoundingClientRect()).sort((a, b) => area(b) - area(a))
      .reduce((rest, r) => {
        if (!r.width || r.right <= rest.left || r.left >= rest.right || r.bottom <= rest.top || r.top >= rest.bottom) return rest;
        return [{ left: r.right }, { top: r.bottom }, { right: r.left }, { bottom: r.top }]
          .map(cut => ({ ...rest, ...cut })).reduce((a, b) => (area(b) > area(a) ? b : a));
      }, { left, top, right, bottom });
    return { ...rest, x: (rest.left + rest.right) / 2, y: (rest.top + rest.bottom) / 2 };
  }

  /* From the window to the island and back. */
  const scale = v => box.k * v.z;      // pixels per unit
  const toMap = (px, py, v = view) => ({ x: v.x + (px - box.x) / scale(v), y: v.y + (py - box.y + v.up) / scale(v) });
  const toScreen = (p, v = view) => ({ x: box.x + (p.x - v.x) * scale(v), y: box.y - v.up + (p.y - v.y) * scale(v) });

  /* ---- 2. Limits ------------------------------------------------------------------------------ */

  /* The outermost corners of the island, in walking order. */
  const coastOf = topo => topo.vertices.filter(v => v.hexes.length === 1).sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  let COAST = coastOf(IT.Board.topo);
  const edgesOf = points => ({
    left: Math.min(...points.map(p => p.x)), right: Math.max(...points.map(p => p.x)),
    top: Math.min(...points.map(p => p.y)), bottom: Math.max(...points.map(p => p.y))
  });
  let LAND = edgesOf(COAST);

  /* The point itself if it is on the island, otherwise the nearest one that is. */
  function ashore(p) {
    let best = p, near = Infinity;
    COAST.forEach((a, i) => {
      const b = COAST[(i + 1) % COAST.length], dx = b.x - a.x, dy = b.y - a.y;
      if (dx * (p.y - a.y) >= dy * (p.x - a.x)) return;            // on the land side of this stretch
      const along = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
      const q = { x: a.x + along * dx, y: a.y + along * dy }, far = Math.hypot(p.x - q.x, p.y - q.y);
      if (far < near) { near = far; best = q; }
    });
    return best;
  }

  /* There is always land in the middle of the free part. At zoom 1 the view is fixed. From there on it has
   * more and more room, and at zoom 1.5 every corner can be in the middle. */
  function limit(v) {
    const z = clamp(v.z, 1, MOST), room = Math.min(1, 3 - 3 / z);
    if (room < .001) return { ...WHOLE, z, up: v.up };
    const dx = free.x - box.x, dy = free.y - box.y, home = { x: dx / box.k, y: dy / box.k }, s = box.k * z;
    const at = ashore({ x: (v.x + dx / s - home.x) / room + home.x, y: (v.y + dy / s - home.y) / room + home.y });
    return { x: (at.x - home.x) * room + home.x - dx / s, y: (at.y - home.y) * room + home.y - dy / s, z, up: v.up };
  }

  /* The view from this height that has the point p of the island under this spot of the window. */
  function hold(p, px, py, v) {
    const z = clamp(v.z, 1, MOST), s = box.k * z;
    return limit({ x: p.x - (px - box.x) / s, y: p.y - (py - box.y + v.up) / s, z, up: v.up });
  }
  /* The view that has p in the middle of what nothing lies over. */
  const centred = (p, v) => hold(p, free.x, free.y, v);
  const closer = (v, by, px, py) => hold(toMap(px, py, v), px, py, { ...v, z: v.z * by });

  /* ---- 3. Showing a view ------------------------------------------------------------------------ */

  let resting = 0;                     // the timer that waits for the end of a movement

  const moving = () => panel.classList.contains('is-moving');

  /* In motion. Two fingers send two events for every picture on the screen, and one change is enough for both. */
  let due = 0;                         // the frame that will do it
  function showSoon() { if (!due) due = requestAnimationFrame(show); }
  function show() {
    cancelAnimationFrame(due);
    due = 0;
    const s = scale(view);
    shift = { x: (drawn.x - view.x) * s, y: (drawn.y - view.y) * s - view.up, by: view.z / drawn.z };
    svg.style.transform = `translate(${shift.x}px, ${shift.y}px) scale(${shift.by})`;
    report();
    clearTimeout(resting);
    if (moving()) return;
    panel.classList.add('is-moving');
    panel.dispatchEvent(new Event('scroll'));      // that is what it is, and tooltips close when something scrolls
  }

  /* At rest. */
  function settle() {
    clearTimeout(resting);
    cancelAnimationFrame(due);
    due = 0;
    cancelAnimationFrame(flight);
    flight = 0;
    gliding = false;
    goal = view;
    const { z } = view, y = view.y + view.up / scale(view);
    drawn = { ...view, y };
    shift = { x: 0, y: 0, by: 1 };
    svg.setAttribute('viewBox', [view.x - WIDE / 2 / z, y - TALL / 2 / z, WIDE / z, TALL / z].map(n => +n.toFixed(3)).join(' '));
    svg.style.transform = '';
    // Only for those who need it: the browser would go through the whole drawing otherwise.
    for (const layer of svg.querySelectorAll('.map-shore, .map-picks, .map-floats')) layer.style.setProperty('--mark', size(scale(view)));
    const shore = svg.querySelector('.map-shore'), detail = IT.PortArt.detail(scale(view));
    shore.style.setProperty('--sign', IT.PortArt.signSize(scale(view)));
    shore.classList.toggle('is-far', detail === 'far');        // only now, so that no ship changes under the fingers
    shore.classList.toggle('is-near', detail === 'near');
    shore.classList.toggle('is-still', scale(view) < STILL);
    panel.classList.remove('is-moving');
    panel.classList.toggle('is-close', z > 1);
    label();
    report();
    if (late) { late = false; resized(); }
  }
  /* The next movement may begin at once, and painting would only hold it up. */
  /* The map in the corner shows which part this is: what one can see of it in units of the island, or null for all. */
  function report() {
    if (!free) return;
    const a = toMap(free.left, free.top), b = toMap(free.right, free.bottom), whole = view.z <= 1.001 ||
      (a.x <= LAND.left && b.x >= LAND.right && a.y <= LAND.top && b.y >= LAND.bottom);
    IT.Minimap.look(whole ? null : { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y });
  }
  const settleSoon = () => { clearTimeout(resting); resting = setTimeout(settle, 120); };

  /* How large to draw the marks for places, compared with the drawing around them. Where the map is small
   * they are larger, since that is a phone. Close up they do not grow as fast as the map. */
  const size = s => (s < .85 ? Math.min(2.2, (.85 / s) ** 1.2) : s > 1.6 ? Math.sqrt(1.6 / s) : 1).toFixed(3);

  /* ---- 4. Moving by itself ---------------------------------------------------------------------- */

  let flight = 0;                      // the next frame, while the map moves without a finger
  let gliding = false;                 // is it on its way after a flick?

  function run(step) {
    flight = requestAnimationFrame(function frame(now) {
      if (!step(now)) return settle();
      flight = requestAnimationFrame(frame);
      show();
    });
  }
  function halt() {
    cancelAnimationFrame(flight);
    flight = 0;
    gliding = false;
    goal = view;
  }

  /* On the way between two views nothing ever leaves the limits, and a point that lies in the same spot before
   * and after stays there all the way. That is so because 1 / z changes evenly, and not z. */
  function fly(to, ms = 280) {
    halt();
    goal = to;
    if (calm.matches || document.hidden) { view = to; return settle(); }
    const from = view, start = performance.now(), mix = (a, b, t) => a + (b - a) * t;
    run(now => {
      const t = clamp((now - start) / ms, 0, 1), ease = 1 - (1 - t) ** 3;
      view = { x: mix(from.x, to.x, ease), y: mix(from.y, to.y, ease), z: 1 / mix(1 / from.z, 1 / to.z, ease), up: mix(from.up, to.up, ease) };
      return t < 1;
    });
  }

  /* After a flick: on in the same direction, slower and slower. Speed in pixels per millisecond. */
  function glide({ x, y }) {
    let last = performance.now();
    gliding = true;
    run(now => {
      const past = Math.max(0, now - last), fade = Math.exp(-past / FADE), way = FADE * (1 - fade), before = view;
      last = now;
      push(x * way, y * way);
      x *= fade;
      y *= fade;
      goal = view;
      return Math.hypot(x, y) > .03 && (!past || view.x !== before.x || view.y !== before.y);
    });
  }

  const push = (dx, dy) => { view = limit({ ...view, x: view.x - dx / scale(view), y: view.y - dy / scale(view) }); };

  /* ---- 5. Fingers and mouse ------------------------------------------------------------------------ */

  const down = new Map();              // who is on the map, by pointerId: { x, y }
  let gesture = null;                  // from the first finger down to the last one up
  let used = false;                    // has the last press been dealt with here?
  let lastTap = null;                  // where and when one tapped on nothing in particular

  /* The middle of all fingers, and how far they are from it. */
  function grip() {
    const all = [...down.values()], n = all.length, mean = f => all.reduce((sum, p) => sum + f(p), 0) / n;
    const x = mean(p => p.x), y = mean(p => p.y);
    return { x, y, spread: n > 1 ? Math.max(12, mean(p => Math.hypot(p.x - x, p.y - y))) : 1 };
  }

  function onDown(e) {
    const mouse = e.pointerType === 'mouse', { target } = e;
    if (target.closest('button, .minimap, .log-strip, .log-full, .veil') || (mouse && (e.button || view.z === 1)) || !measure()) return;
    if (e.isPrimary) { down.clear(); gesture = null; }      // the first finger again: we have missed the end of the last one
    const caught = gliding, heading = flight && !gliding ? goal : null;
    halt();
    clearTimeout(resting);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture) { gesture.many = true; gesture.trail = []; return; }
    gesture = {
      mouse, caught, heading, x: e.clientX, y: e.clientY, many: false, moving: false, late: { x: 0, y: 0 }, trail: [],
      onMap: target === panel || svg.contains(target), slip: mouse ? SLIP.mouse : SLIP.other
    };
    used = !mouse;
  }

  function onMove(e) {
    const finger = down.get(e.pointerId), g = gesture;
    if (!finger) return;
    if (g.mouse && !e.buttons) return onUp(e);      // it was let go outside the window
    const before = grip();
    finger.x = e.clientX;
    finger.y = e.clientY;
    const now = grip();
    let dx = now.x - before.x, dy = now.y - before.y;
    if (!g.moving) {
      g.late.x += dx;
      g.late.y += dy;
      dx = dy = 0;
      if (!g.many && Math.hypot(g.late.x, g.late.y) <= g.slip) return;
      g.moving = used = true;
      home = null;
      // From now on everything goes to the panel. So no tile hears of the end, and none shows its tooltip.
      for (const id of down.keys()) panel.setPointerCapture(id);
    }
    follow(g, { ...now, time: e.timeStamp }, dx, dy, now.spread / before.spread);
  }

  /* The map goes with the fingers. What they moved before it was clear that this is no tap, it makes up for
   * little by little, so that nothing jumps and yet the same point ends up under the finger. */
  function follow(g, now, dx, dy, by) {
    dx += g.late.x / 4;
    dy += g.late.y / 4;
    g.late = { x: g.late.x * .75, y: g.late.y * .75 };
    const p = toMap(now.x - dx, now.y - dy);
    goal = view = hold(p, now.x, now.y, { ...view, z: view.z * by });
    g.trail = [...g.trail.filter(t => now.time - t.time < 90), now];
    showSoon();
  }

  function onUp(e) {
    if (!down.delete(e.pointerId)) return;
    const g = gesture, first = g.trail[0], last = g.trail[g.trail.length - 1];
    if (down.size) { g.trail = []; return; }        // the others go on from where they are
    gesture = null;
    if (g.moving) {
      const past = last ? last.time - first.time : 0, rested = last ? e.timeStamp - last.time > 60 : true;
      const speed = past > 15 && !rested ? { x: (last.x - first.x) / past, y: (last.y - first.y) / past } : { x: 0, y: 0 };
      if (!calm.matches && e.type === 'pointerup' && Math.hypot(speed.x, speed.y) > .15) glide(speed);
      else if (calm.matches) settle(); else settleSoon();
      if (wanted) seek(wanted);
      return;
    }
    if (g.heading) fly(g.heading); else if (moving()) settle();      // a tap holds nothing up
    if (wanted) seek(wanted);
    if (e.type !== 'pointerup' || g.mouse || g.many || g.caught || !g.onMap) return;
    if (tapped(g.x, g.y, e)) { lastTap = null; e.preventDefault(); return; }      // so it asks for no tooltip
    const again = lastTap && e.timeStamp - lastTap.time < TWICE && Math.hypot(g.x - lastTap.x, g.y - lastTap.y) < 30;
    lastTap = again ? null : { x: g.x, y: g.y, time: e.timeStamp };
    if (again) fly(view.z > 1.05 ? { ...WHOLE, up: view.up } : closer(view, MOST ** (2 / 3), g.x, g.y));
  }

  /* The browser adds a click of its own to every press. After a tap or a drag it is not wanted: it would hit
   * whatever lies there by now. */
  function onClick(e) {
    if (!used || !e.isTrusted || !e.detail) return;
    e.stopPropagation();
    e.preventDefault();
  }

  /* ---- 6. Wheel ---------------------------------------------------------------------------------------- */

  const LINES = [1, 30, 300];          // pixels in what deltaMode counts: pixels, lines or pages

  function onWheel(e) {
    if (e.target.closest('.log-full')) return;
    e.preventDefault();                // not the page, whatever there is left to zoom here
    if (gesture || (!moving() && !measure())) return;
    // Two fingers on a trackpad that move apart arrive as a wheel with Ctrl, in small steps.
    home = null;
    const by = Math.exp(clamp(-e.deltaY * LINES[e.deltaMode] * (e.ctrlKey ? 4 : 1), -120, 120) / 400);
    const to = closer(goal, by, e.clientX, e.clientY);
    if (Math.abs(by - 1) > .1) return fly(to, 140);      // a notch of a real wheel
    halt();
    goal = view = to;
    show();
    settleSoon();
  }

  /* Safari on a Mac has events of its own for two fingers on a trackpad. On an iPhone they come on top of the
   * pointer events, and only must not zoom the page. */
  let pinched = 1;
  function onPinch(e) {
    if (e.target.closest('.log-full')) return;
    e.preventDefault();
    if (gesture || !measure()) return;
    if (e.type === 'gesturestart') pinched = 1;
    halt();
    home = null;
    goal = view = closer(view, e.scale / pinched, e.clientX, e.clientY);
    pinched = e.scale;
    show();
    settleSoon();
  }

  /* ---- 7. Public functions ------------------------------------------------------------------------------- */

  /* One step closer ('in') or further away ('out'), or the whole island ('all'). */
  function step(way) {
    if (!measure()) return;
    home = null;
    const at = kept && inView(kept) ? toScreen(kept, goal) : free;      // the place in question stays in sight
    fly(way === 'all' ? { ...WHOLE, up: goal.up } : closer(goal, way === 'in' ? STEP : 1 / STEP, at.x, at.y));
  }

  /* Is this place in view, and not too close to the edge? */
  function inView(p, v = goal) {
    const { x, y } = toScreen(p, v), edge = Math.min(EDGE, (free.right - free.left) / 4, (free.bottom - free.top) / 4);
    return x >= free.left + edge && x <= free.right - edge && y >= free.top + edge && y <= free.bottom - edge;
  }

  /* If none of these places is in view, go where they all are, and no further than it takes. While somebody
   * is moving the map this has to wait. */
  let wanted = null;
  function seek(places) {
    wanted = gesture ? places : null;
    if (wanted || !measure() || goal.z === 1 || places.some(p => inView(p))) return;
    const xs = places.map(p => p.x), ys = places.map(p => p.y), edge = EDGE + 10;
    const west = Math.min(...xs), east = Math.max(...xs), north = Math.min(...ys), south = Math.max(...ys);
    const wide = Math.max(1, free.right - free.left - 2 * edge), tall = Math.max(1, free.bottom - free.top - 2 * edge);
    const z = clamp(Math.min(wide / (east - west + 1), tall / (south - north + 1)) / box.k, 1, goal.z), s = box.k * z;
    fly(limit({
      ...goal, z,
      x: clamp(goal.x, east - (free.right - edge - box.x) / s, west - (free.left + edge - box.x) / s),
      y: clamp(goal.y, south - (free.bottom - edge - box.y + goal.up) / s, north - (free.top + edge - box.y + goal.up) / s)
    }));
  }

  /* On a phone the places on a large island are smaller than a finger. Go closer before somebody has to choose one:
   * to all of them if that helps, and otherwise to the one where the finger is, which stays under it. The first tap
   * only aims, so the second one has all the room it needs. Afterwards, when there is nothing left to choose, the
   * map goes back to where it was, unless the player has moved it. */
  let home = null;
  const coarse = matchMedia('(pointer: coarse)');
  const tiny = () => coarse.matches && LAND.right > SMALL.wide / 2 && scale(goal) < TINY;      // the small island is fine on every phone
  function approach(places) {
    if (!measure()) return;
    if (!places.length) {
      if (home) { const back = home; home = null; fly({ ...back, up: goal.up }, 420); }
      return;
    }
    if (!tiny() || gesture) return;
    const { left, right, top, bottom } = edgesOf(places), edge = EDGE + 22;
    const z = Math.min(CLEAR / box.k, (free.right - free.left - 2 * edge) / (right - left + 1) / box.k, (free.bottom - free.top - 2 * edge) / (bottom - top + 1) / box.k);
    if (z < goal.z * 1.3) return;
    home = home || goal;
    fly(centred({ x: (left + right) / 2, y: (top + bottom) / 2 }, { ...goal, z }), 420);
  }
  function magnify(x, y) {
    if (!tiny()) return;
    home = home || goal;
    fly(closer(goal, CLEAR / scale(goal), x, y));
  }

  /* A question about this place lies over the lower part of the map. Move up if the place is under it. */
  let kept = null;
  function makeRoom(place) {
    kept = place;
    if (!measure()) return;
    const ask = panel.querySelector('.aim'), low = place && ask.getBoundingClientRect().top - 28;
    const up = place ? Math.max(0, goal.up + toScreen(place, goal).y - low) : 0;
    if (up !== goal.up && !(place && goal.up > up && inView(place))) fly({ ...goal, up }, 200);
  }

  /* What the buttons say. The one for the whole island is only there when one cannot see it. */
  function label() {
    const keys = IT.game && IT.game.settings.keys !== false;
    for (const button of buttons.children) {
      const way = button.dataset.do.split(':')[1], stuck = (way === 'in' && view.z > MOST * .999) || (way === 'out' && view.z <= 1);
      button.dataset.tip = button.getAttribute('aria-label') + (keys ? ` (${button.dataset.key})` : '');
      if (stuck) button.setAttribute('aria-disabled', 'true'); else button.removeAttribute('aria-disabled');
      if (way === 'all') button.hidden = view.z <= 1;
    }
  }

  /* This place in the middle: for the map in the corner. `done` is false while a finger is still moving there. */
  function look(p, done = true) {
    if (!moving() && !measure()) return;
    halt();
    home = null;
    goal = view = centred(p, goal);
    show();
    if (done) settleSoon();
  }

  /* How much sea there is round the island. `beyond` tells how far the ports reach from the middle, { x, y }. Their signs are
   * larger where the map is smaller, and the map is smaller where the signs reach further, so this takes a few rounds. */
  let beyond = null, fitted = '';
  function fit() {
    const at = svg.getBoundingClientRect(), shore = svg.querySelector('.map-shore'), sizes = Math.round(at.width) + ' ' + Math.round(at.height);
    if (fitted === sizes) return;
    fitted = sizes;
    WIDE = Math.round(2 * Math.max(-LAND.left, LAND.right)) + 92;
    TALL = 2 * Math.max(-LAND.top, LAND.bottom) + 84;
    for (let round = 0; round < 8; round++) {
      if (at.width && at.height) shore.style.setProperty('--sign', IT.PortArt.signSize(Math.min(at.width / WIDE, at.height / TALL)));
      const { x, y } = beyond(), wide = Math.ceil(2 * x), tall = Math.ceil(2 * y);
      if (wide <= WIDE + 1 && tall <= TALL + 1) break;
      WIDE = Math.max(WIDE, wide);
      TALL = Math.max(TALL, tall);
    }
    const { width, height } = at.width && at.height ? at : { width: 1, height: 1 };
    MOST = CLOSE * Math.max(1, Math.min(width / SMALL.wide, height / SMALL.tall) / Math.min(width / WIDE, height / TALL));
    STEP = MOST ** (1 / Math.round(Math.log(MOST) / Math.log(1.6)));
  }

  /* A new game: the whole island. */
  function reset(topo, reach = () => ({ x: 0, y: 0 })) {
    COAST = coastOf(topo);
    LAND = edgesOf(COAST);
    beyond = reach;
    fitted = '';
    fit();
    home = null;
    down.clear();
    gesture = wanted = kept = lastTap = null;
    view = WHOLE;
    settle();
    if (measure()) settle();      // once more: the marks and signs depend on how large the new map is here
  }

  /* The window has another size, or other words lie over the map. What was in the middle stays there. */
  let late = false;                    // did that happen while the map was moving? Then it has to wait for the end
  function resized() {
    if (moving()) { late = true; return; }
    const before = box;
    if (beyond) fit();
    if (!measure()) return;
    if (Math.abs(box.k - before.k) > .001) { view = limit(goal); settle(); }
    if (kept) makeRoom(kept);
  }

  /* tap(x, y, event) is called for a touch in this spot of the window. It returns whether it has found a use for it. */
  function init(map, tap) {
    svg = map;
    panel = map.parentNode;
    tapped = tap;
    buttons = document.createElement('div');
    buttons.className = 'zoom';
    buttons.setAttribute('role', 'group');
    buttons.setAttribute('aria-label', 'Map');
    buttons.innerHTML = [['all', 'whole', '0', 'Show the whole island'], ['in', 'plus', '+', 'Zoom in'], ['out', 'minus', '-', 'Zoom out']].map(([way, icon, key, text]) =>
      `<button type="button" data-do="zoom:${way}" data-key="${key}" aria-label="${text}">${IT.Icons.svg(icon)}</button>`).join('');
    svg.after(buttons);
    panel.addEventListener('pointerover', e => { panel.classList.toggle('by-finger', e.pointerType === 'touch'); });
    panel.addEventListener('pointerdown', onDown);
    // The browser takes a movement for a flick of its own, even where it may not scroll, and Chrome then swallows a tap that follows soon.
    panel.addEventListener('touchmove', e => { if (gesture && e.cancelable) e.preventDefault(); }, { passive: false });
    addEventListener('pointerdown', () => { used = false; }, true);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp, true);      // before the tooltips hear of it
    addEventListener('pointercancel', onUp, true);
    addEventListener('click', onClick, true);
    panel.addEventListener('wheel', onWheel, { passive: false });
    for (const name of ['gesturestart', 'gesturechange', 'gestureend']) panel.addEventListener(name, onPinch);
    const watch = new ResizeObserver(resized);
    for (const node of panel.children) if (node !== buttons) watch.observe(node);
    watch.observe(panel);
    for (const node of document.querySelectorAll('.prompt')) watch.observe(node);
    settle();
  }

  IT.Camera = { init, reset, step, seek, approach, magnify, tiny, look, makeRoom, label, toMap, pixels: () => scale(view), zoom: () => view.z };
})(globalThis.IT = globalThis.IT || {});
