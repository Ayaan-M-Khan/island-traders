/* boardArt.js: every picture on the map, drawn in code as SVG markup.
 *
 * All functions are pure: numbers and colours in, a markup string out. Nothing here knows
 * about the game in progress. Repeated things (a palm, a wheat stalk, a wave) are stored
 * once in defs() and stamped with <use>, which keeps a full island small and quick to draw.
 *
 * Units are board units: a tile is a pointy-top hexagon of radius 60. Light always falls
 * from the upper left. Each tile keeps a clear spot for its number at (0, +16).
 *
 * Draw order: defs, sea, island, tiles, tokens, roads, buildings (top of the map first),
 * raider. Load this file after board.js.
 *
 * 1 helpers   2 plants and props for each terrain   3 things at sea   4 defs()
 * 5 sea() and island()   6 tile(), and picture() of one   7 token() and the playing pieces
 */
(function (IT) {
  'use strict';

  const SIZE = 60;          // hex radius, the same as in board.js
  const TILE = 55.4;        // tile radius: a little smaller, so a sandy path shows between tiles
  const CREAM = '#fff6dd';
  const SPOT_Y = 16;        // centre of the number token, below the middle of the tile

  /* ---- 1. Helpers ------------------------------------------------------------------- */
  const n = v => String(Math.round(v * 10) / 10);      // one decimal is plenty at board scale
  const fine = v => String(Math.round(v * 100) / 100);  // two for scale factors
  const xy = (x, y) => n(x) + ' ' + n(y);

  /* A repeatable stream of "random" numbers, so a tile looks the same each time it is drawn. */
  function stream(seed) {
    let s = (seed * 7919 + 104729) % 2147483647;
    return (lo = 0, hi = 1) => {
      s = s * 48271 % 2147483647;
      return lo + (hi - lo) * s / 2147483647;
    };
  }

  /* Stamp a symbol from defs(). */
  function use(id, x, y, scale = 1, flip = false, turn = 0) {
    const size = scale === 1 && !flip ? '' : `scale(${fine(flip ? -scale : scale)} ${fine(scale)})`;
    return `<use href="#ba-${id}" transform="translate(${xy(x, y)})${turn ? `rotate(${n(turn)})` : ''}${size}"/>`;
  }

  /* Mix a #rrggbb colour with warm white (amount above 0) or with dark ink (below 0). */
  function shade(color, amount) {
    const to = amount > 0 ? [255, 253, 247] : [22, 34, 42];
    const t = Math.abs(amount);
    return '#' + [1, 3, 5].map((at, i) =>
      Math.round(parseInt(color.slice(at, at + 2), 16) * (1 - t) + to[i] * t).toString(16).padStart(2, '0')).join('');
  }
  /* 0 (black) to 1 (white), to decide whether a piece needs light or dark detail lines. */
  const lightness = color => [1, 3, 5].reduce((sum, at, i) => sum + parseInt(color.slice(at, at + 2), 16) * [.3, .59, .11][i], 0) / 255;

  const isPale = color => lightness(color) > .8;

  /* A hexagon with softened corners. */
  function hexPath(radius, round) {
    const corner = i => [radius * Math.cos(Math.PI / 180 * (60 * i - 90)), radius * Math.sin(Math.PI / 180 * (60 * i - 90))];
    const toward = (a, b) => [a[0] + (b[0] - a[0]) * round / radius, a[1] + (b[1] - a[1]) * round / radius];
    return [0, 1, 2, 3, 4, 5].map(i => {
      const c = corner(i);
      return (i ? 'L' : 'M') + xy(...toward(c, corner(i + 5))) + 'Q' + xy(...c) + ' ' + xy(...toward(c, corner(i + 1)));
    }).join('') + 'z';
  }

  /* A smooth closed curve through a ring of points. */
  function ring(points) {
    const at = i => points[(i + points.length) % points.length];
    return 'M' + xy(...at(0)) + points.map((p, i) => {
      const before = at(i - 1), next = at(i + 1), after = at(i + 2);
      return 'C' + xy(p[0] + (next[0] - before[0]) / 6, p[1] + (next[1] - before[1]) / 6) +
        ' ' + xy(next[0] - (after[0] - p[0]) / 6, next[1] - (after[1] - p[1]) / 6) + ' ' + xy(...next);
    }).join('') + 'z';
  }

  /* A hand-drawn ellipse: round, but not quite. */
  function blob(cx, cy, rx, ry, seed, wobble = .07) {
    const rnd = stream(seed);
    return ring([...Array(11)].map((_, i) => {
      const a = i / 11 * Math.PI * 2, k = 1 + rnd(-wobble, wobble);
      return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
    }));
  }

  /* One palm frond: a smooth arched back with a row of hanging leaflets. */
  function frond(len, rise, drop, depth, cuts) {
    const on = t => [(1 - t) * t * len + t * t * len, -2 * (1 - t) * t * rise + t * t * drop];
    let d = `M0-.8Q${xy(len / 2, -rise - 1)} ${xy(len, drop)}`;
    for (let i = cuts; i > 0; i--) {
      const t = i / (cuts + .7), hang = depth * Math.sin(Math.PI * (t * .78 + .16));
      const notch = on(t + .42 / (cuts + .7)), tip = on(t);
      d += 'L' + xy(notch[0] - .4, notch[1] + hang * .25) + 'L' + xy(tip[0] + depth * .1, tip[1] + hang);
    }
    return d + 'L0 1.2z';
  }

  /* A tapered, bent blade of grass from (0, 0). */
  const blade = (x, y, bend, width) =>
    `M${n(-width)} 0Q${xy(x * bend - width, y * .6)} ${xy(x, y)}Q${xy(x * bend + width, y * .55)} ${n(width)} 0z`;

  /* ---- 2. Plants and props, each standing on its own (0, 0) --------------------------- */
  const PALM_FRONDS = [['b', 1, -48, .8], ['b', -1, -44, .84], ['b', 1, -84, .62], ['b', 1, 44, .82], ['b', -1, 48, .78],
    ['a', 1, -8, 1], ['a', -1, -4, 1.02], ['a', 1, 22, .88], ['a', -1, 26, .86]];

  const TIMBER = {
    'frond-a': `<path d="${frond(19, 9, 5, 6.2, 6)}" fill="#6dbb5c" stroke="#215433" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M1-.6Q9.5-9 18 4" fill="none" stroke="#c6ec9a" stroke-width=".9" stroke-linecap="round"/>`,
    'frond-b': `<path d="${frond(19, 9, 5, 6.2, 6)}" fill="#3d8c4b" stroke="#1d4a2e" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M1-.6Q9.5-9 18 4" fill="none" stroke="#79b969" stroke-width=".7" stroke-linecap="round"/>`,
    palm: `<ellipse cx="5" cy="1" rx="11" ry="3" fill="#173f2a" opacity=".3"/>
      <path d="M-3.2.8C-2-9-.2-19 3.6-28L6.8-27C4.2-18.5 2.9-9 3.4.8C1.4 1.8-1.2 1.8-3.2.8z" fill="#b98955" stroke="#55361f" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M1 1.4C1.2-9 2.7-18.5 5.4-27.4L6.8-27C4.2-18.5 2.9-9 3.4.8z" fill="#6f4727" opacity=".6"/>
      <path d="M-2.7-3.6q2.4 1.3 5.4.4M-2-8.2q2.2 1.3 4.8.4M-1.1-12.8q2 1.2 4.3.4M0-17.4q1.8 1.1 3.8.4M1.4-22q1.6 1 3.4.4" fill="none" stroke="#6b4526" stroke-width=".9" stroke-linecap="round"/>
      ${PALM_FRONDS.map(([kind, side, turn, size]) => `<use href="#ba-frond-${kind}" transform="translate(5.2-27.6)scale(${side * size} ${size})rotate(${turn})"/>`).join('')}
      <g fill="#8a5730" stroke="#472b17" stroke-width=".7"><circle cx="3.3" cy="-25.2" r="2"/><circle cx="7" cy="-25" r="2"/><circle cx="5.2" cy="-23.6" r="2"/></g>
      <path d="M4.5-24.3q.3-.6.9-.5" stroke="#d7a777" stroke-width=".7" fill="none" stroke-linecap="round"/>`,
    bush: `<ellipse cx="1.5" cy="0" rx="11" ry="2.6" fill="#173f2a" opacity=".28"/>
      <path d="M-9 0C-12-1.8-11-6-7.5-6.3C-7.2-10-2.7-11.3-.6-8.9C1.9-11.5 6.2-10 6.4-6.6C10-7 11.5-2 8.9 0C4 1.2-4 1.2-9 0z" fill="#4b9a51" stroke="#22553a" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M-9 0C-10.5-1-10.8-2.6-10.2-4C-6-1.5 3-1 9.9-4C10.3-2.4 9.9-.8 8.9 0C4 1.2-4 1.2-9 0z" fill="#22603b" opacity=".55"/>
      <path d="M-7.8-4.6q1-1.6 2.7-.9M-4.6-8q1.7-1.9 3.7-.6M1.4-8q1.9-1.5 3.7.2M6.6-4.7q1.6-.5 2.3.7" fill="none" stroke="#a9da86" stroke-width="1.1" stroke-linecap="round"/>`,
    fern: `<path d="${blade(-10, -5, .5, .9)}${blade(-6.5, -10, .35, .9)}${blade(0, -12, .8, .9)}${blade(6.5, -10, .35, .9)}${blade(10, -5, .5, .9)}" fill="#8acb6c" stroke="#22553a" stroke-width=".7" stroke-linejoin="round"/>`,
    logs: `<ellipse cx="1" cy=".4" rx="13" ry="2.6" fill="#173f2a" opacity=".3"/>
      ${[[-6, -2.8], [3, -2.8], [-1.5, -7.9]].map(([x, y]) => `<path d="M${x} ${y - 2.8}l8-1.2a2.3 2.8 0 0 1 0 5.4l-8 1.4z" fill="#a46c40" stroke="#4d301c" stroke-width=".8" stroke-linejoin="round"/>
        <path d="M${x + 3} ${y - 1}l4.5-.7" stroke="#6f4727" stroke-width=".7" stroke-linecap="round"/>
        <ellipse cx="${x}" cy="${y}" rx="2.5" ry="2.9" fill="#f0cf9c" stroke="#4d301c" stroke-width=".8"/><ellipse cx="${x}" cy="${y}" rx="1" ry="1.3" fill="none" stroke="#b07c48" stroke-width=".7"/>`).join('')}`
  };

  /* One ear of wheat: paired grains up a stem, with fine whiskers. */
  const EAR = `<path d="M0 0C.8-9 .6-15 0-23" fill="none" stroke="#a97822" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M-1.5-24l-2.2-5M0-27v-5.5M1.5-24l2.2-5" stroke="#c9973a" stroke-width=".6" stroke-linecap="round"/>
      <g fill="#f8d981" stroke="#96651b" stroke-width=".6">${[-14, -17.4, -20.8].map(y => `<ellipse cx="-2" cy="${y}" rx="1.5" ry="2.6" transform="rotate(-30-2 ${y})"/><ellipse cx="2.2" cy="${y}" rx="1.5" ry="2.6" transform="rotate(30 2.2 ${y})" fill="#eabb52"/>`).join('')}<ellipse cx="0" cy="-24.5" rx="1.5" ry="2.8"/></g>`;

  const GRAIN = {
    ear: EAR,
    wheat: `<ellipse cx="1" cy="0" rx="10" ry="2.4" fill="#6d4712" opacity=".28"/>
      <path d="${blade(-9, -12, .2, 1)}${blade(8.5, -13, .2, 1)}${blade(3, -17, .1, 1)}" fill="#d9a63c" stroke="#96651b" stroke-width=".6"/>
      ${[[-2.5, -19, .86], [2.8, 20, .88], [-1, -8, 1], [1.4, 8, .96], [.3, 0, 1.1]].map(([x, turn, size]) => `<use href="#ba-ear" transform="translate(${x} 0)rotate(${turn})scale(${size})"/>`).join('')}`,
    sheaf: `<ellipse cx="2" cy=".2" rx="10" ry="2.6" fill="#6d4712" opacity=".3"/>
      <path d="M-7 0C-5.4-4-3.4-7-2.9-9.4C-4.6-12.5-7-14.8-8.2-17.5C-4-20 4-20 8.2-17.5C7-14.8 4.6-12.5 2.9-9.4C3.4-7 5.4-4 7 0C3 1.4-3 1.4-7 0z" fill="#edbf58" stroke="#8a5a17" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M3.2 1C2.8-3 1.8-7 1.6-9.4C2.4-13 4.4-16 5.6-18.8L8.2-17.5C7-14.8 4.6-12.5 2.9-9.4C3.4-7 5.4-4 7 0z" fill="#b57c26" opacity=".6"/>
      <path d="M-4.2.3L-1.7-9L-5-17M-1.2.8L-.5-9L-1.6-18M1.8.8L.8-9L2-18" fill="none" stroke="#b07a24" stroke-width=".7"/>
      <g fill="#fbe093" stroke="#96651b" stroke-width=".55">${[[-8, -19, -38], [-4.7, -21, -18], [-.8, -22, -3], [3.3, -21.3, 14], [7.3, -19.3, 34]].map(([x, y, turn]) => `<ellipse cx="${x}" cy="${y}" rx="1.7" ry="3.3" transform="rotate(${turn} ${x} ${y})"/>`).join('')}</g>
      <path d="M-3.4-10.4C-1.2-9.4 1.2-9.4 3.4-10.4L3.5-7.7C1.2-6.7-1.2-6.7-3.5-7.7z" fill="#b94f31" stroke="#6f2a17" stroke-width=".7" stroke-linejoin="round"/>`
  };

  /* A course of bricks: [left, top, colour]. */
  const brick = ([x, y, color]) => `<path d="M${x} ${y}h7v3.6h-7z" fill="${color}"/><path d="M${x} ${y}h7l.9-1.3h-7z" fill="#f2b48a"/><path d="M${x + 7} ${y}l.9-1.3v3.6l-.9 1.3z" fill="#8a3f21"/>`;

  const CLAY = {
    mesa: `<path d="M-20 1L-16-9L-14-10.5L-12.4-20.5L-10-23L-2-24.5L5-23.5L8.4-21L10-11.5L13-9.5L19 1z" fill="#c4653a"/>
      <path d="M-13.5-13.5L-5-11.5L2.5-12L9.6-14.5L10-11.5L13-9.5L14.5-6L3-3.5L-7-4L-17-6.5L-16-9L-14-10.5z" fill="#dd8755"/>
      <path d="M-13.1-16.5L-5-14.5L3-15L9.2-17.3" fill="none" stroke="#fbe3c2" stroke-width="1.9"/>
      <path d="M-16.9-6.4L-7-3.8L3-3.3L14.7-5.8" fill="none" stroke="#9a4522" stroke-width="1.7"/>
      <path d="M-12.4-20.5L-10-23L-2-24.5L5-23.5L8.4-21L2-19.3L-6-19z" fill="#f2b082"/>
      <path d="M2-19.3L8.4-21L10-11.5L13-9.5L19 1H8L5.5-9z" fill="#6f2c14" opacity=".45"/>
      <path d="M-20 1L-16-9L-14-10.5L-12.4-20.5L-10-23L-2-24.5L5-23.5L8.4-21L10-11.5L13-9.5L19 1" fill="none" stroke="#6b2f16" stroke-width="1" stroke-linejoin="round"/>`,
    kiln: `<ellipse cx="4" cy=".5" rx="16" ry="3.6" fill="#4b1d0c" opacity=".35"/>
      <g fill="#fff3e2"><circle cx="3" cy="-28" r="2.2" opacity=".8"/><circle cx="6.4" cy="-32" r="3" opacity=".6"/><circle cx="11.5" cy="-35.5" r="3.8" opacity=".4"/></g>
      <path d="M-3.2-19.5V-25.5H3.2V-19.5z" fill="#b85a30" stroke="#5f2812" stroke-width=".9"/><path d="M-4.2-26.8h8.4v2.4h-8.4z" fill="#e59a6b" stroke="#5f2812" stroke-width=".8"/>
      <path d="M-12 0V-7C-12-15.5-6.5-21 0-21S12-15.5 12-7V0C6 1.4-6 1.4-12 0z" fill="url(#ba-g-kiln)" stroke="#5f2812" stroke-width="1" stroke-linejoin="round"/>
      <path d="M-11.8-5.5C-9-4.8-7.5-4.7-6-4.7M6-4.7C8-4.7 10-5 11.8-5.5M-11.2-11C-4-9.2 4-9.2 11.2-11M-8.3-16C-3-14.7 3-14.7 8.3-16M-9-5V-.4M-8-10.3V-5M-3.5-14.9V-9.8M3.5-14.9V-9.8M8-10.3V-5M0-20.8V-15.1M9-5V-.4" fill="none" stroke="#7e3519" stroke-width=".7" stroke-linecap="round"/>
      <path d="M-5.8.8V-4.5a5.8 5.8 0 0 1 11.6 0V.8z" fill="#f0c9a0" stroke="#5f2812" stroke-width=".8"/>
      <path d="M-3.9.9V-4.3a3.9 3.9 0 0 1 7.8 0V.9z" fill="#3a140a"/><path d="M-3.2.9C-3.4-3-1.5-3.5-1-5.8C.6-4.5.4-3.4 1.3-2.9C1.8-3.6 1.7-4.1 1.6-4.6C3.2-2.9 3.2-1 3 .9z" fill="#ff9a3c"/><path d="M-1.6.9C-1.6-1-.6-1.5-.3-2.8C1.2-1.6 1.5-.4 1.3.9z" fill="#ffe28a"/>`,
    bricks: `<ellipse cx="2" cy=".4" rx="14" ry="2.8" fill="#4b1d0c" opacity=".35"/><g stroke="#6b2f16" stroke-width=".6" stroke-linejoin="round">
      ${[[3.5, -3.6, '#c9653a'], [-3.8, -3.6, '#d97c4d'], [-11.1, -3.6, '#c9653a'], [0, -7.6, '#d97c4d'], [-7.3, -7.6, '#e08a58'], [-3.6, -11.6, '#cf6d40']].map(brick).join('')}</g>`,
    pot: `<ellipse cx="1.5" cy="0" rx="6.5" ry="1.8" fill="#4b1d0c" opacity=".35"/>
      <path d="M-2.3-10.5H2.3C2.3-9.4 1.7-9 1.7-8.2C4.2-7.3 5.6-5.4 5.4-3.4C5.2-1.6 3.8-.3 2.5.4H-2.5C-3.8-.3-5.2-1.6-5.4-3.4C-5.6-5.4-4.2-7.3-1.7-8.2C-1.7-9-2.3-9.4-2.3-10.5z" fill="#dd8450" stroke="#5f2812" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M1.7-8.2C4.2-7.3 5.6-5.4 5.4-3.4C5.2-1.6 3.8-.3 2.5.4H1C3.4-2 3.3-6 1.7-8.2z" fill="#8a3f21" opacity=".6"/>
      <path d="M-5.3-4.3L-3.5-5.5L-1.7-4.3L.1-5.5L1.9-4.3L3.6-5.5L5.3-4.3" fill="none" stroke="#fbe2c0" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M-3-11.6h6v1.7h-6z" fill="#f0ae80" stroke="#5f2812" stroke-width=".7"/>`
  };

  const ORE = {
    peak: `<path d="M-26 2L-20-9L-16-12.5L-10-26L-7.5-29L-1-46L1-47.5L5.5-38L9-33.5L12.5-22L17-17L21-6.5L27 2z" fill="#a9abb9"/>
      <path d="M1-47.5L-1-46L-7.5-29L-10-26L-16-12.5L-20-9L-26 2H-14L-10.5-9L-6-14L-3-25L.5-32z" fill="#cfd1dc"/>
      <path d="M1-47.5L5.5-38L9-33.5L12.5-22L17-17L21-6.5L27 2H3L6-8L2-16L5-25L.5-33z" fill="#6a6b7d"/>
      <path d="M12.5-22L17-17L21-6.5L27 2H15L12-9z" fill="#565768"/>
      <path d="M-12-2L-9-11L-5.5-14.5M-3 0L-1-8L-4-13M11-2L8.5-11L11-17" fill="none" stroke="#4b4c5d" stroke-width=".8" stroke-linecap="round" stroke-linejoin="round" opacity=".7"/>
      <path d="M1-47.5L-1-46L-7.5-29L-8.8-27.3L-4-31.5L-1.7-26.5L1-32.5L3.8-27.5L6.3-32.8L9.9-30.5L9-33.5L5.5-38z" fill="#fdfdff"/>
      <path d="M1-47.5L5.5-38L9-33.5L9.9-30.5L6.3-32.8L3.8-27.5L1-32.5L.5-40z" fill="#c9d2e6"/>
      <path d="M-26 2L-20-9L-16-12.5L-10-26L-7.5-29L-1-46L1-47.5L5.5-38L9-33.5L12.5-22L17-17L21-6.5L27 2" fill="none" stroke="#3e3f4e" stroke-width="1.1" stroke-linejoin="round"/>`,
    crag: `<path d="M-20 2L-15-8L-11-11.5L-6-22.5L-3-26.5L1-31L3.5-29.5L7.5-20.5L11.5-16L15-7L21 2z" fill="#a3a5b3"/>
      <path d="M1-31L-3-26.5L-6-22.5L-11-11.5L-15-8L-20 2H-9L-6-8L-2-13.5L1-22z" fill="#c5c7d3"/>
      <path d="M1-31L3.5-29.5L7.5-20.5L11.5-16L15-7L21 2H3L5.5-7L1.5-13.5L3.5-20z" fill="#676879"/>
      <path d="M1-31L-3-26.5L-6-22.5L-3-20.8L-1.5-17.5L1-21.5L3.3-18L5-21.8L7.7-20L7.5-20.5L3.5-29.5z" fill="#fdfdff"/>
      <path d="M1-31L3.5-29.5L7.7-20L5-21.8L3.3-18L1.3-21z" fill="#c9d2e6"/>
      <path d="M-20 2L-15-8L-11-11.5L-6-22.5L-3-26.5L1-31L3.5-29.5L7.5-20.5L11.5-16L15-7L21 2" fill="none" stroke="#3e3f4e" stroke-width="1" stroke-linejoin="round"/>`,
    rock: `<ellipse cx="2" cy=".2" rx="9.5" ry="2.4" fill="#25252f" opacity=".32"/>
      <path d="M-8 0L-7-5.5L-3-9.3L3.5-8L7.5-4L8 0C3 1.3-3 1.3-8 0z" fill="#9b9dab" stroke="#3e3f4e" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M-7-5.5L-3-9.3L3.5-8L-.3-4.8z" fill="#dadbe4"/><path d="M-.3-4.8L3.5-8L7.5-4L8 0C5.5.7 3 1 1 1z" fill="#6a6b7d"/>
      <path d="M-5.2-2.7l2-1.1 1.3 1.1-1.6 1.3zM2.9-3.2l1.7-1.5 1.2 1.6-1.4 1.3z" fill="#ffd167" stroke="#8d661b" stroke-width=".5" stroke-linejoin="round"/>`,
    spark: `<path d="M0-5L1-1L5 0L1 1L0 5L-1 1L-5 0L-1-1z" fill="#fff9df" stroke="#b18a33" stroke-width=".5" stroke-linejoin="round"/>`,
    vein: `<g fill="#ffd167" stroke="#80591a" stroke-width=".55" stroke-linejoin="round"><path d="M-3.6 1.2L-2.6-1.2L-.4-1.5L.6.5L-.8 2z"/><path d="M1-.4L2-2.4L4-2L4.3-.2L2.6 1z"/><path d="M.6 2.8L1.6 1.5L3.3 1.9L3.2 3.3z"/></g><path d="M-2.3-.4l1.3-.3M2.2-1.5l1-.1" stroke="#fff3c4" stroke-width=".7" stroke-linecap="round"/>`,
    mine: `<path d="M-13 1C-13.5-7-9-14.5-1-15C7-15.3 13-9 13.5 1z" fill="#7d7e8f" stroke="#3e3f4e" stroke-width="1" stroke-linejoin="round"/>
      <path d="M-12-4C-10-11-5-14-1-14.2C2-14.3 4-13.8 6-12.6C0-12-6-10-8-4z" fill="#b9bbc8"/>
      <path d="M-5.4 1V-8.5H5.4V1z" fill="#1e1d27"/>
      <path d="M-2.3 1L-7 11M2.3 1L1.5 11" stroke="#454553" stroke-width="1.2"/><path d="M-3.7 3.2H2.7M-5 6H2.6M-6.4 9H2.3" stroke="#7b5735" stroke-width="1.4" stroke-linecap="round"/>
      <g fill="#b98351" stroke="#4a301b" stroke-width=".7" stroke-linejoin="round"><path d="M-7.2 1.3V-9h2.6V1.3zM4.6 1.3V-9h2.6V1.3z"/><path d="M-9-12h18v3h-18z"/></g>`
  };

  /* A scalloped outline round an ellipse: wool. */
  function curly(cx, cy, rx, ry, curls, from = 200) {
    const at = i => { const a = (from + i / curls * 360) * Math.PI / 180; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; };
    return 'M' + xy(...at(0)) + [...Array(curls)].map((_, i) => {
      const [x, y] = at(i), [nx, ny] = at(i + 1), r = n(Math.hypot(nx - x, ny - y) * .57);
      return `A${r} ${r} 0 0 1 ${xy(nx, ny)}`;
    }).join('') + 'z';
  }
  const wool = (shape, color = '#fffbf1') => `<path d="${shape}" fill="${color}" stroke="#6f5b4b" stroke-width=".95" stroke-linejoin="round"/>`;
  const HIDE = 'fill="#614a3d" stroke="#3f2f26" stroke-width=".7" stroke-linejoin="round"';

  const PASTURE = {
    /* Every sheep has this body. Its shadow side is underneath, so that it may stand either way round. */
    woolly: `<ellipse cx="0" cy=".4" rx="16.5" ry="3.2" fill="#47611f" opacity=".34"/>
      <path d="M-4-8H-1.4V-1H-4zM7-8H9.6V-1H7z" fill="#453429"/><path d="M-7.6-8H-4.2L-4.5.8H-7.3zM10-8.5H13.4L13 .8H10.3z" ${HIDE}/>
      ${wool('M14.3-17.5C16.5-18.3 18-17 17.9-15.3C17.8-13.7 16.5-12.8 14.8-12.9z', '#dccfba')}${wool(curly(3.6, -14.2, 11.4, 7.7, 11), '#dccfba')}
      <path d="${curly(3.6, -15.5, 10.2, 6, 11)}" fill="#fffbf1"/><path d="M1.5-18.4q1.7-1.7 3.3.3M7.5-15.4q1.7-1.7 3.3.3M1.5-12.6q1.6-1.6 3 .3" fill="none" stroke="#c4b296" stroke-width="1" stroke-linecap="round"/>`,
    /* One looks up with her eyes shut, the other has her nose in the grass. */
    ewe: `<use href="#ba-woolly"/>
      <path d="M-11.5-16.5C-14-17.5-16.3-16.2-16.7-13.2C-14.5-11.8-12-12.5-10.7-14.4zM-4.7-16.5C-2.2-17.5.1-16.2.5-13.2C-1.7-11.8-4.2-12.5-5.5-14.4z" ${HIDE}/>
      <path d="M-12.8-14.5C-12.8-17.7-10.9-19.2-8.1-19.2S-3.4-17.7-3.4-14.5C-3.4-10.2-4.9-5.4-8.1-5.4S-12.8-10.2-12.8-14.5z" ${HIDE}/><path d="M-8.1-18C-7-14.5-6.8-10.5-8.1-7C-9.4-10.5-9.2-14.5-8.1-18z" fill="#8a6c5a"/>
      ${wool(curly(-8.1, -19.4, 4.2, 2.5, 5, 176))}<path d="M-11.5-12.6q1.2-1.6 2.4 0M-7.1-12.6q1.2-1.6 2.4 0" fill="none" stroke="#fff4e0" stroke-width="1.1" stroke-linecap="round"/>`,
    grazer: `<use href="#ba-woolly" x="1"/>
      <path d="M-4.5-14.5C-9-14-12-11-13.5-6.5C-14.5-3.5-14.8-1.4-12.9-.7C-10.8 0-9.4-1.3-8.1-3.5C-6.5-6.3-4.5-8-2.5-9z" ${HIDE}/><path d="M-7-12.2C-9.7-10.6-11.5-8.3-12.7-4.9" fill="none" stroke="#8a6c5a" stroke-width="1.3" stroke-linecap="round"/>
      ${wool(curly(-5.3, -13.8, 4, 3, 6, 176))}<path d="M-5.5-11C-3-11.5-1-9.8-.9-7C-3.4-6.5-5.9-7.5-6.7-9.5z" ${HIDE}/><path d="M-9.9-7.2q1.3-.3 1.4 1" fill="none" stroke="#fff4e0" stroke-linecap="round"/>`,
    daisy: `<g fill="#fffdf6" stroke="#a9a67a" stroke-width=".35">${[0, 72, 144, 216, 288].map(turn => `<ellipse cy="-1.7" rx="1.1" ry="1.5" transform="rotate(${turn})"/>`).join('')}</g><circle r="1.1" fill="#f6c343" stroke="#b9852a" stroke-width=".35"/>`,
    tuft: `<path d="${blade(-5, -5, .4, .8)}${blade(-2.5, -8, .6, .8)}${blade(1.5, -9, .6, .8)}${blade(5.5, -5, .4, .8)}" fill="#86b843" stroke="#557c2c" stroke-width=".6" stroke-linejoin="round"/>`,
    /* A shepherd's hut: one room on wheels under a round tin roof. */
    hut: `<ellipse cx="2" cy=".4" rx="14" ry="2.6" fill="#47611f" opacity=".32"/><path d="M-1.3-18V-23.5H1.3V-18z" fill="#8b8a80" stroke="#4a3a2a" stroke-width=".8"/>
      <path d="M-10.5-4V-14.5H10.5V-4z" fill="#7da59b" stroke="#33463d" stroke-width=".9" stroke-linejoin="round"/><path d="M4.4-4V-14.5H10.5V-4z" fill="#33463d" opacity=".28"/><path d="M-7.6-4.4V-14M-5-4.4V-14M5-4.4V-14M7.7-4.4V-14" stroke="#4f7169" stroke-width=".6"/>
      <path d="M-2.4-4V-12.6H2.6V-4z" fill="#f2e3bd" stroke="#33463d" stroke-width=".8"/><path d="M1.4-8.4V-7.8" stroke="#33463d" stroke-width=".9" stroke-linecap="round"/>
      <path d="M-12.5-14C-10-20.5 10-20.5 12.5-14z" fill="#f0ead6" stroke="#4a3a2a" stroke-width=".9" stroke-linejoin="round"/><path d="M2-18.7C7-18.4 11-17 12.5-14H4.5C4.4-16 3.4-17.7 2-18.7z" fill="#a89f8a" opacity=".6"/>
      <g fill="#c8965a" stroke="#4a3320" stroke-width=".9"><circle cx="-6.6" cy="-2.6" r="3"/><circle cx="6.8" cy="-2.6" r="3"/></g><path d="M-6.6-5V-.2M-9-2.6H-4.2M6.8-5V-.2M4.4-2.6H9.2" stroke="#4a3320" stroke-width=".6"/>`,
    trough: `<ellipse cx="1" cy=".4" rx="12" ry="2.6" fill="#47611f" opacity=".34"/>
      <path d="M-10-6L-8.6.2H8.6L10-6z" fill="#b17c49" stroke="#55361f" stroke-width=".9" stroke-linejoin="round"/><path d="M-9.2-2.9H9.2" stroke="#7d5330" stroke-width=".7"/>
      <ellipse cx="0" cy="-6.2" rx="10.3" ry="2.9" fill="#dba873" stroke="#55361f" stroke-width=".9"/><ellipse cx="0" cy="-6" rx="8.4" ry="1.9" fill="#6fbad3"/><path d="M-5.5-6.3q3-1 6-.8" fill="none" stroke="#e6fbff" stroke-width=".8" stroke-linecap="round"/>`,
    fence: `<ellipse cx="2" cy=".6" rx="17" ry="2" fill="#47611f" opacity=".3"/><g fill="#c8965a" stroke="#55361f" stroke-width=".8" stroke-linejoin="round"><path d="M-17-8.6L17-9.4V-6.8L-17-6zM-17-4.4L17-5.2V-2.6L-17-1.8z"/>
      <path d="M-12.6 1V-11L-11-12.2L-9.4-11V1zM-1.6 1V-11.3L0-12.5L1.6-11.3V1zM9.4 1V-11.6L11-12.8L12.6-11.6V1z" fill="#dcae74"/></g>`
  };

  const BARRENS = {
    wreck: `<path d="M-30 3C-20-2 20-3 34 4C22 9-20 9-30 3z" fill="#7b6a3c" opacity=".32"/>
      <g fill="#8f6f49" stroke="#4d3823" stroke-width=".9" stroke-linejoin="round">
        <path d="M-16-1C-12-8-12-16-16-22L-13.5-22.5C-9-16-9-7-12.5 0zM-5-2C-1-10-1-19-5-26L-2.5-26.5C2-19 2-9-1.5-1zM7-2C11-9 11-18 7-24.5L9.5-25C14-18 14-8 10.5-1z"/></g>
      <path d="M1-2L9-39L11.6-38.5L4.6-1z" fill="#b08d5f" stroke="#4d3823" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M-4-35.5L21-30L20.5-27.9L-4.5-33.4z" fill="#b08d5f" stroke="#4d3823" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M-2-33C0-27-2-24 1-18L4-22L6-15L10-20L12-12L15-18L18-14C19-20 18-25 19.5-28.3z" fill="#fff6e0" stroke="#6b5233" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M1-31.5C2-27 1.5-24.5 2.5-21M8-30C9-26 8-22 9.5-18.5M14.5-28.6C15-25 14.5-21 15.5-17" fill="none" stroke="#cdbb92" stroke-width=".9"/>
      <g fill="#c9a777" stroke="#4d3823" stroke-width="1" stroke-linejoin="round">
        <path d="M-26 2C-31-4-31-12-26-18L-23.6-17C-27-11-27-4-21.5 2zM-15 3C-21-5-21-15-15.5-22L-13-21C-17-14-17-4-10.5 3zM-3 3.5C-9-5-9-16-3.5-23.5L-1-22.5C-5-15-5-4 1.5 3.5zM9 3C4-5 4-13 8.5-20L11-19C7.5-13 8-4 13.5 3z"/>
        <path d="M21 3C28-5 30-15 27-24C26-27 29-28.5 30.5-26C34-17 32-4 26 4z"/>
        <path d="M-27-4C-15 1 8 1 27-5L26-1C9 5-15 5-25.5 0z"/></g>
      <path d="M-22-1.6C-12 1.6 8 1.6 24-2.4" fill="none" stroke="#7c5c3a" stroke-width=".8"/>
      <path d="M-29 3C-20 .5-14 5-6 4C4 2.5 14 5.5 32 3.5C26 9-20 9-29 3z" fill="#e9dfbb"/>`,
    cactus: `<ellipse cx="4" cy=".4" rx="9.5" ry="2.3" fill="#7b6a3c" opacity=".4"/>
      <path d="M-2.8 0V-8.3H-5.5C-8.3-8.3-9.8-9.8-9.8-12.5V-15.5A1.9 1.9 0 0 1-6-15.5V-12.8C-6-12.2-5.7-12-5.2-12H-2.8V-22.2A2.9 2.9 0 0 1 3-22.2V-9H5C5.5-9 5.8-9.3 5.8-9.9V-17A1.9 1.9 0 0 1 9.6-17V-9.5C9.6-6.8 8.2-5.3 5.4-5.3H3V0z" fill="#7fa868" stroke="#33532f" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M1-24.6A2.9 2.9 0 0 1 3-22.2V0H1zM7.8-18.8A1.9 1.9 0 0 1 9.6-17V-9.5C9.6-6.8 8.2-5.3 5.4-5.3H3V-7C6.5-7 7.8-7.6 7.8-10z" fill="#4c7a47" opacity=".7"/>
      <path d="M-1.2-21V-1.5M-7.9-15V-11.5" stroke="#c3dd9f" stroke-width=".8" stroke-linecap="round" stroke-dasharray="2 1.6"/>
      <path d="M0-25l-2-2.3 1.5.2L.4-29l.7 1.9 1.6-.2z" fill="#e0654f" stroke="#7d2f22" stroke-width=".5"/>`,
    skull: `<ellipse cx="1" cy="1" rx="9" ry="2" fill="#7b6a3c" opacity=".38"/>
      <path d="M-3.3-5C-6.5-5-9-7-9.3-10.3C-7.8-8.3-5.8-7.7-3.3-7.9zM3.3-5C6.5-5 9-7 9.3-10.3C7.8-8.3 5.8-7.7 3.3-7.9z" fill="#efe5c4" stroke="#6b5a37" stroke-width=".7" stroke-linejoin="round"/>
      <path d="M-3.8-8C-1.5-9.4 1.5-9.4 3.8-8C4.4-5 3.2-3.6 2.5-2.2L2 1H-2L-2.5-2.2C-3.2-3.6-4.4-5-3.8-8z" fill="#fffaea" stroke="#6b5a37" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M-2.6-5.6a1.1 1.3 0 1 0 2 .4zM2.6-5.6a1.1 1.3 0 1 1-2 .4zM-.9-.8v1.3M.9-.8v1.3" fill="#4a3c25" stroke="#4a3c25" stroke-width=".5"/>`,
    bones: `<g fill="none" stroke-linecap="round"><path d="M-9 1C-3-1 4-1 9 1M-6 0C-8-4-7-8-4-9.5M-1.5-.6C-3.5-5-2.5-9 .5-10.5M3-.4C1.5-4 2.3-7.5 5-9" stroke="#6b5a37" stroke-width="3"/><path d="M-9 1C-3-1 4-1 9 1M-6 0C-8-4-7-8-4-9.5M-1.5-.6C-3.5-5-2.5-9 .5-10.5M3-.4C1.5-4 2.3-7.5 5-9" stroke="#fff8e2" stroke-width="1.7"/></g>`
  };

  /* ---- 3. At sea ---------------------------------------------------------------------- */
  const SEA = {
    wave: `<path d="M-13 2C-9-3.5-5-3.5-1.5 1C2-3.5 6-3.5 9.5 1C11-.5 12.5-1.2 14-1.2" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity=".62"/>
      <path d="M-11 5.5C-8 1.5-4.5 1.5-1.5 5C1.5 1.5 5 1.5 8 5" fill="none" stroke="#1f6c8f" stroke-width="1.2" stroke-linecap="round" opacity=".32"/>`,
    ripple: `<path d="M-9 0C-6-3-3-3 0 0S6 3 9 0" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".45"/>`,
    fish: `<path d="M-10 0C-5-5 3-5 8 0L13-4C12-1 12 1 13 4L8 0C3 5-5 5-10 0z" fill="#17566f" opacity=".3"/>`,
    gull: `<path d="M-9-3C-6-6.5-2.5-5 0-.5C2.5-5 6-6.5 9-3C6-3.8 3-2.5 0 2C-3-2.5-6-3.8-9-3z" fill="#fff" stroke="#3a5f6d" stroke-width=".8" stroke-linejoin="round"/>`,
    leap: `<path d="M-15 10C-9 6 9 6 15 10C9 14-9 14-15 10z" fill="none" stroke="#fff" stroke-width="1.5" opacity=".75"/><path d="M-9 10C-5 8 5 8 9 10" fill="none" stroke="#fff" stroke-width="1.4" opacity=".8"/>
      <path d="M-13 3C-9-9 3-14 13-7C9-5.5 5-2.5 3 2C1-2-2-3.6-5-3.4C-8-2-11 0-13 3z" fill="#ef9551" stroke="#7c3d1b" stroke-width="1" stroke-linejoin="round"/>
      <path d="M13-7C9-5.5 5-2.5 3 2C1-2-2-3.6-5-3.4C1-6.5 7-8.5 13-7z" fill="#fff0d2" opacity=".75"/><path d="M3 2L1 10L5 7.5L9 9.5C8.5 6 6 3.5 3 2z" fill="#d9743a" stroke="#7c3d1b" stroke-width=".9" stroke-linejoin="round" transform="rotate(64 3 2)translate(-10 8)"/>
      <circle cx="8.3" cy="-7.3" r="1.1" fill="#2c1a10"/><path d="M-4-9.5C-3-13 1-14.5 4-13.5C3-12 3-11.5 3-10.7z" fill="#d9743a" stroke="#7c3d1b" stroke-width=".8" stroke-linejoin="round"/>
      <g fill="#fff" opacity=".9"><circle cx="-15" cy="4" r="1.2"/><circle cx="-11" cy="7" r=".9"/><circle cx="13" cy="5" r="1.1"/></g>`,
    whale: `<ellipse cx="0" cy="3" rx="30" ry="6.5" fill="#1f6c8f" opacity=".3"/>
      <path d="M-8.5 3C-6.5-8-5-15-4-21C-10-24-20-23-29-30C-24-40-9-41-.5-31.5C8-41 23-40 28-30C19-23 10-24 4-21C5-15 7-8 9 3z" fill="#3f6f8c" stroke="#17394b" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M-.5-31.5C8-41 23-40 28-30C19-23 10-24 4-21C5-15 7-8 9 3H2C2-8 1-16 0-22C5-26 12-27 20-31C13-33 5-32-.5-31.5z" fill="#274f68" opacity=".75"/>
      <path d="M-26-30.5C-20-36-10-36-4-30M-5-13H-1M-6-8H0M-7-3H0" fill="none" stroke="#a9cbd9" stroke-width="1.2" stroke-linecap="round" opacity=".8"/>
      <path d="M-22-23.5V-17.5M-15-22.5V-14M15-22.5V-15M22-24V-19" stroke="#e9fbff" stroke-width="1.5" stroke-linecap="round" stroke-dasharray="2.2 2.6"/>
      <path d="M-27 4C-20-1-14 5-8 1C-3-2 3-2 8 1C14 5 21-1 28 4C20 9-20 9-27 4z" fill="#fff" opacity=".9"/><path d="M-36 8C-28 5-20 11-10 9M12 10C20 8 28 11 37 7" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>`,
    reef: `<path d="${blob(0, 4, 42, 15, 5)}" fill="#c8f2ec" opacity=".38"/><path d="${blob(0, 4, 35, 11.5, 8)}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="17 5 9 4" stroke-linecap="round" opacity=".85"/>
      <g stroke="#3b4149" stroke-width="1.2" stroke-linejoin="round"><path d="M-27 6L-25-6L-19-15L-10-13L-5-3L-3 7C-10 9.5-20 9.5-27 6z" fill="#8c9199"/><path d="M-6 8L-4-13L3-27L12-23L18-9L21 7C12 10.5 2 10.5-6 8z" fill="#9ba0a8"/><path d="M17 8L19-2L26-7L31-1L33 6C28 9 22 9.5 17 8z" fill="#848991"/></g>
      <path d="M-25-6L-19-15L-10-13L-16-7zM-4-13L3-27L12-23L5-14zM19-2L26-7L31-1L25 1z" fill="#dfe3e6"/><path d="M5-14L12-23L18-9L21 7C17 8.5 12 9.3 8 9.5zM-16-7L-10-13L-5-3L-3 7C-6 8-10 8.7-13 8.7zM25 1L31-1L33 6C31 7.5 28 8.3 25 8.7z" fill="#5f656e" opacity=".8"/>
      <path d="M-27 3.5C-20 6.5-8 6-3 4.5M-5 5C3 8 15 7.5 20.5 4.5M17.5 5.5C23 7 29 6.5 32.7 4" fill="none" stroke="#4f8069" stroke-width="2.6" stroke-linecap="round" opacity=".85"/>
      <path d="M-32 9C-24 12-14 9-6 11C4 13.5 14 10 22 11.5C28 12.5 34 10 38 8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".9"/>`
  };

  /* A stout little merchant ship under one big sail. */
  SEA.ship = `<path d="M-40 10C-25 4 25 4 44 9C30 18-25 19-40 10z" fill="#185a78" opacity=".3"/>
      <g stroke="#3d2615" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-21-13V-45" stroke-width="2.6" stroke="#5c3b22"/><path d="M-20-44C-31-37-37-27-38-17C-31-15-25-15-18-17C-21-27-21-36-20-44z" fill="#f0c366"/>
        <path d="M4-12V-71" stroke-width="3.2" stroke="#5c3b22"/>
        <path d="M-15-60C-11-46-11-34-16-21C-5-15 14-15 26-21C31-34 31-46 24-60C12-56-3-56-15-60z" fill="#fff6e0"/>
        <path d="M-5-57.8C-2-46-2-32-6.5-17.4C-3-16.5 0-16.3 3-16.2C5.5-30 5.5-45 3-57C0-57-3-57.3-5-57.8zM13-57.8C17-46 17-31 14-17.2L23-19.8C27.5-33 27.5-46 21-59z" fill="#d9614b" stroke="none"/>
        <path d="M16-58.6C22-46 22-31 18-18.4C21-19.2 24-20 26-21C31-34 31-46 24-60C21.5-59.4 19-58.9 16-58.6z" fill="#7a3a2b" opacity=".22" stroke="none"/>
        <path d="M-15-60C-11-46-11-34-16-21C-5-15 14-15 26-21C31-34 31-46 24-60C12-56-3-56-15-60z" fill="none"/>
        <path d="M-18-61.5C-4-57.5 12-57.5 27-61.5" fill="none" stroke-width="2.6" stroke="#5c3b22"/>
        <path d="M5-71C11-75 16-69 23-73C21-69 21-67 23-63.5C16-61 11-67 5-63.5z" fill="#3c746b"/>
      </g>
      <g stroke="#3d2615" stroke-width="1.2" stroke-linejoin="round"><path d="M8-14h9v-8H8z" fill="#c48f57"/><path d="M8-22l9 8M17-22l-9 8" stroke-width=".8"/><path d="M-11-13V-20C-8-21.5-4-21.5-1-20V-13z" fill="#a96f3f"/><path d="M-11-18.5C-8-17.5-4-17.5-1-18.5" stroke-width=".9" fill="none"/></g>
      <path d="M-34-21C-32-4-25 7-15 9H21C31 7 38-4 42-20C34-15 28-12.5 20-12H-19C-25-13-30-16-34-21z" fill="#b5713d" stroke="#3d2615" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M-28-1C-24 5-20 8-15 9H21C28 7.6 33 2 37-5.5C20 1-10 2-28-1z" fill="#6d4023" opacity=".75"/>
      <path d="M-33-17C-28-12-22-9.5-17-9H20C28-9.5 35-12.5 41-17" fill="none" stroke="#f6dfae" stroke-width="2.4"/>
      <path d="M-30-10C-20-4 25-4 38-11" fill="none" stroke="#6d4023" stroke-width=".9"/>
      <g fill="#f6dfae" stroke="#3d2615" stroke-width=".9"><circle cx="-14" cy="-2.5" r="2.3"/><circle cx="-2" cy="-1.8" r="2.3"/><circle cx="10" cy="-2" r="2.3"/><circle cx="22" cy="-3.5" r="2.3"/></g>
      <path d="M-44 9C-36 3-30 11-22 7C-14 3-8 11 0 7.5C8 4 14 11 22 7C30 3 36 10 47 5C42 14 30 13 22 12C12 15 4 11-4 13C-14 15-20 11-28 13C-36 14-41 13-44 9z" fill="#fff" opacity=".92"/>
      <path d="M-58 14C-52 11-46 15-40 13M50 11C55 9 60 12 66 9" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" opacity=".7"/>`;

  /* A fishing skiff with one leaning sail. */
  SEA.skiff = `<path d="M-26 6C-16 2 16 2 28 6C18 11-16 12-26 6z" fill="#185a78" opacity=".3"/>
      <path d="M-2-6L1-45" stroke="#5c3b22" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M2-43C14-35 22-22 24-10C16-8 8-8 .5-9.5C2.5-20 3-32 2-43z" fill="#4e9a7a"/><path d="M2-43C5-41 7-39 9-36.5C8-28 7-22 5.5-16.5L1.7-17C2.8-26 2.9-35 2-43z" fill="#7fc09d"/>
      <path d="M1.7-17C9-15.5 16-15.5 22.8-17C23.3-14.7 23.7-12.4 24-10C16-8 8-8 .5-9.5C1-12 1.4-14.5 1.7-17z" fill="#fdf6e0"/>
      <path d="M2-43C14-35 22-22 24-10C16-8 8-8 .5-9.5C2.5-20 3-32 2-43z" fill="none" stroke="#2b4a3a" stroke-width="1.2" stroke-linejoin="round"/>
      <path d="M-4-38C-10-28-14-18-15-10C-11-8.5-7-8.5-3-9.5z" fill="#e9dcb9" stroke="#2b4a3a" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M-24-9C-22-1-17 5-10 6H14C21 5 26-2 29-10C22-7 14-6 6-6H-10C-16-6-20-7-24-9z" fill="#c9824a" stroke="#3d2615" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M-19 0C-16 4-13 5.6-10 6H14C19 5 23 1 25.5-3C12 1-6 2-19 0z" fill="#7b4826" opacity=".75"/><path d="M-22.5-6C-10-2.5 16-2.5 27.5-7" fill="none" stroke="#f6dfae" stroke-width="1.5"/>
      <path d="M-30 7C-24 3-19 9-13 6C-7 3-2 9 4 6C10 3 15 9 21 6C26 4 29 6 33 4C29 11 20 10 14 9C6 12-2 9-8 10C-16 12-26 11-30 7z" fill="#fff" opacity=".92"/>`;

  /* Compass rose: eight two-tone points inside a graduated ring. */
  SEA.compass = (() => {
    const point = (turn, long, wide, light, dark) => `<g transform="rotate(${turn})"><path d="M0-${long}L${wide}-${wide}L0 0z" fill="${dark}"/><path d="M0-${long}L-${wide}-${wide}L0 0z" fill="${light}"/></g>`;
    const ticks = every => [...Array(360 / every)].map((_, i) => {
      const a = i * every * Math.PI / 180;
      return `M${xy(Math.cos(a) * 38.5, Math.sin(a) * 38.5)}L${xy(Math.cos(a) * 42, Math.sin(a) * 42)}`;
    }).join('');
    return `<circle r="44" fill="#fff6dd" opacity=".2"/><circle r="42" fill="none" stroke="#fff6dd" stroke-width="1.6"/><circle r="38.5" fill="none" stroke="#fff6dd" stroke-width=".8"/>
      <path d="${ticks(10)}" stroke="#fff6dd" stroke-width="1"/><path d="${ticks(45)}" stroke="#fff6dd" stroke-width="2.6"/><circle r="22" fill="none" stroke="#fff6dd" stroke-width="1" opacity=".8"/>
      <g stroke="#1d434b" stroke-width=".8" stroke-linejoin="round">${[45, 135, 225, 315].map(t => point(t, 30, 5.5, '#f1cf86', '#b3803a')).join('')}${[90, 180, 270].map(t => point(t, 41, 6.5, '#fff6dd', '#2f6570')).join('')}${point(0, 47, 7, '#f08a72', '#b33f31')}
      <circle r="5" fill="#fff6dd"/><circle r="2" fill="#b33f31"/></g>
      <g fill="#fff6dd" stroke="#1d4f63" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="14" text-anchor="middle"><text y="-50">N</text><text x="52" y="5">E</text><text y="60">S</text><text x="-52" y="5">W</text></g>`;
  })();

  /* None of these can be used, and nobody should try. So they have the colors of the sea, like the pictures on an old
   * chart, and only ports and wrecks have those of wood and cloth. */
  const TIDE = [116, 190, 217];
  const quiet = (art, much) => art.replace(/#([0-9a-f]{6}|[0-9a-f]{3})\b/g, (all, hex) => '#' + (hex.length > 3 ? hex : hex.replace(/./g, '$&$&')).match(/../g)
    .map((part, i) => Math.round(parseInt(part, 16) * (1 - much) + TIDE[i] * much).toString(16).padStart(2, '0')).join(''));
  for (const [id, much] of [['ship', .62], ['skiff', .62], ['reef', .5], ['whale', .45], ['leap', .5], ['compass', .4], ['gull', .25]]) SEA[id] = quiet(SEA[id], much);

  /* Small finds on the beach. */
  const SHORE = {
    shell: `<path d="M0 2.6C-3 2-4.2-.8-3-3C-1-4.6 1-4.6 3-3C4.2-.8 3 2 0 2.6z" fill="#f7c3ad" stroke="#9a5a45" stroke-width=".7" stroke-linejoin="round"/><path d="M0 2.4V-4M-.5 2L-2.5-3M.5 2L2.5-3" stroke="#9a5a45" stroke-width=".5"/>`,
    star: `<path d="M0-4.5L1.3-1.5L4.5-1.3L2 .8L2.9 4L0 2.2L-2.9 4L-2 .8L-4.5-1.3L-1.3-1.5z" fill="#e8795a" stroke="#8d3a25" stroke-width=".7" stroke-linejoin="round"/>`,
    stone: `<path d="M-4.5 1.5C-5-1.5-2-3.6.8-3.2C3.8-2.8 5-.5 4.4 1.5C2 2.6-2.5 2.6-4.5 1.5z" fill="#a8a79f" stroke="#5c5d58" stroke-width=".7"/><path d="M-2.8-.8q1.4-1.4 3.4-1.1" stroke="#eceae0" stroke-width=".9" fill="none" stroke-linecap="round"/>`,
    wood: `<path d="M-7 1.5L5.5-2.8L7-.8L-6 3.5z" fill="#c09a68" stroke="#6b4c2c" stroke-width=".7" stroke-linejoin="round"/><path d="M0-1L1-4.5L2.6-4L2-1.6" fill="#c09a68" stroke="#6b4c2c" stroke-width=".7" stroke-linejoin="round"/>`,
    grass: `<path d="${blade(-4.5, -4, .4, .6)}${blade(-1.5, -6.5, .5, .6)}${blade(2, -6, .5, .6)}${blade(5, -3.5, .4, .6)}" fill="#8fb56a" stroke="#53753f" stroke-width=".5"/>`
  };

  /* ---- 4. Shared definitions ------------------------------------------------------------ */
  /* Each terrain: light, base and dark ground, then the colour of the tile's cut edge. */
  const GROUND = {
    timber: ['#8fc87d', '#6eaa68', '#4b8a53', '#2f5f3a'],
    grain: ['#f6d98c', '#e5b85f', '#cf9a40', '#8c5f1d'],
    clay: ['#e0935f', '#c8703f', '#a5522b', '#6b3118'],
    ore: ['#b1b0ba', '#8c8b94', '#6c6b78', '#45444f'],
    sheep: ['#e9f6ab', '#d8ee90', '#b6d868', '#6d8f3f'],
    barrens: ['#efe5c2', '#d8cda4', '#bfae7c', '#7d6c3e']
  };

  /* Flecks of light and dark paint, laid over the ground of every tile, under its props. */
  function grainPattern() {
    const rnd = stream(77);
    const flecks = (count, len) => [...Array(count)].map(() => `M${xy(rnd(2, 58), rnd(2, 58))}l${xy(rnd(-len, len), rnd(-1.5, 1.5))}`).join('');
    return `<pattern id="ba-paint" width="60" height="60" patternUnits="userSpaceOnUse"><g fill="none" stroke-linecap="round"><path d="${flecks(34, 2.4)}" stroke="#fff" stroke-width=".8" opacity=".2"/><path d="${flecks(34, 2.4)}" stroke="#1c1a10" stroke-width=".8" opacity=".08"/></g></pattern>`;
  }

  /* Everything that is stored once and stamped: id -> markup. */
  let stored = null;
  function library() {
    if (stored) return stored;
    const stops = list => list.map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}"${alpha === undefined ? '' : ` stop-opacity="${alpha}"`}/>`).join('');
    const symbols = Object.assign({}, TIMBER, GRAIN, CLAY, ORE, PASTURE, BARRENS, SEA, SHORE);
    const fades = {
      rim: ['linear', 'x1=".2" y1="0" x2=".8" y2="1"', [[0, '#fff', .6], [.42, '#fff', .1], [.6, '#1a120a', .06], [1, '#1a120a', .34]]],
      pale: ['radial', '', [[0, '#eaffff', .26], [.55, '#eaffff', .12], [1, '#eaffff', 0]]],
      deep: ['radial', '', [[0, '#0f5c80', .24], [.55, '#0f5c80', .12], [1, '#0f5c80', 0]]],
      edge: ['radial', 'cx=".5" cy=".46" r=".6"', [[.62, '#2a1a08', 0], [.84, '#2a1a08', .07], [1, '#2a1a08', .24]]],
      kiln: ['radial', 'cx=".32" cy=".25" r=".85"', [[0, '#eda06f'], [.5, '#cb6b3e'], [1, '#8f4122']]],
      token: ['radial', 'cx=".4" cy=".3" r=".8"', [[0, '#fffef8'], [.65, '#fbf0d6'], [1, '#e8d5a8']]],
      cloak: ['linear', 'x1=".2" y1="0" x2=".8" y2="1"', [[0, '#5b566c'], [.45, '#3b3848'], [1, '#24222d']]],
      shadow: ['radial', '', [[0, '#10201f', .5], [.6, '#10201f', .3], [1, '#10201f', 0]]]
    };
    for (const t in GROUND) fades[t] = ['linear', 'x1=".2" y1="0" x2=".75" y2="1"', [[0, GROUND[t][0]], [.5, GROUND[t][1]], [1, GROUND[t][2]]]];
    stored = new Map([
      ...Object.entries(fades).map(([id, [kind, place, list]]) => ['ba-g-' + id, `<${kind}Gradient id="ba-g-${id}" ${place}>${stops(list)}</${kind}Gradient>`]),
      ['ba-paint', grainPattern()],
      ['ba-hex', `<path id="ba-hex" d="${hexPath(TILE, 6)}"/>`],
      ['ba-clip', `<clipPath id="ba-clip"><path d="${hexPath(TILE, 6)}"/></clipPath>`],
      ['ba-rim', `<g id="ba-rim"><path d="${hexPath(TILE, 6)}" fill="url(#ba-g-edge)"/><path d="${hexPath(TILE - .6, 6)}" fill="none" stroke="url(#ba-g-rim)" stroke-width="1.3"/></g>`],
      ...Object.entries(symbols).map(([id, body]) => ['ba-' + id, `<g id="ba-${id}">${body}</g>`])
    ]);
    return stored;
  }
  const defs = () => `<defs>${[...library().values()].join('')}</defs>`;

  /* ---- 5. The sea and the shore ---------------------------------------------------------- */
  /* How far the island reaches, compared with the one of 19 tiles. Both have the same six sides. */
  const reach = topo => Math.max(...topo.vertices.map(({ x, y }) => Math.max(Math.abs(y), Math.abs(x) * Math.sqrt(3) / 2 + Math.abs(y) / 2)));
  const far = topo => reach(topo) / reach(IT.Board.topo);

  /* Everything at sea is placed around the small island. `away` is far(topo): it moves as far out as a larger
   * island needs, and grows a little, so that it is no speck where one sees all of it. */
  function sea(away = 1) {
    const rnd = stream(21), size = away ** .6;
    const put = (id, x, y, scale, flip) => use(id, x * away, y * away, scale * size, flip);
    const big = [[-470, -300], [-560, -236], [-318, -262], [-420, -52], [-345, 40], [-475, 52], [-590, -20], [-352, 262], [-470, 226], [-590, 200],
      [346, -292], [520, -262], [606, -160], [326, -40], [450, -22], [590, 20], [330, 132], [404, 262], [-232, 312], [-60, 318], [120, 316], [280, 306],
      [-180, -312], [30, -318], [210, -312], [-640, 90], [640, 110], [640, -270]];
    const small = [[-318, -196], [-430, -170], [-520, -120], [-300, 284], [-420, 130], [-540, 120], [-620, -140], [312, -196], [500, -206], [560, -70],
      [318, 50], [430, 70], [540, 90], [352, 190], [450, 276], [610, 230], [-140, 300], [40, 296], [200, 292], [-90, -298], [120, -296], [-520, 290]];
    /* Broad soft washes of paler and deeper water. */
    const washes = [[-470, -150, 200, 110, 'pale'], [-430, 190, 240, 110, 'deep'], [500, -170, 240, 130, 'deep'], [420, 60, 220, 90, 'pale'], [-60, 300, 380, 60, 'pale'], [620, 250, 240, 130, 'deep']]
      .map(([x, y, rx, ry, tone]) => `<ellipse cx="${n(x * away)}" cy="${n(y * away)}" rx="${n(rx * away)}" ry="${n(ry * away)}" fill="url(#ba-g-${tone})"/>`).join('');
    /* Faint bearing lines fan out from the compass, as on an old sea chart. */
    const lines = [...Array(16)].map((_, i) => {
      const a = (i * 22.5 + 11.25) * Math.PI / 180;
      return [66 * size, 1300 * away].map((r, end) => (end ? 'L' : 'M') + xy(478 * away + Math.cos(a) * r, 150 * away + Math.sin(a) * r)).join('');
    }).join('');
    return `<g class="ba-sea" aria-hidden="true" style="--away:${fine(away)}">` + washes +
      `<path d="${lines}" stroke="#fff" stroke-width="1" opacity=".15"/>` +
      big.map(([x, y]) => put('wave', x + rnd(-6, 6), y, rnd(.85, 1.15))).join('') +
      small.map(([x, y]) => put('ripple', x + rnd(-6, 6), y, rnd(.8, 1.1))).join('') +
      [[-388, -8, .9, 1], [-366, 2, .75, 2], [-398, 14, .7, 3], [-372, 22, .8, 4]].map(([x, y, s, i]) =>
        `<g class="ba-fish ba-fish-r" style="--fdelay:${-i * 1.4}s">${put('fish', x, y, s)}</g>`).join('') +
      [[556, -14, .9, 1], [580, -4, .8, 2], [552, 8, .7, 3]].map(([x, y, s, i]) =>
        `<g class="ba-fish ba-fish-l" style="--fdelay:${-i * 1.7}s">${put('fish', x, y, s, true)}</g>`).join('') +
      '<g class="ba-compass">' + put('compass', 478, 150, 1.05) + '</g>' +
      '<g class="ba-boat">' + put('ship', 440, -124, 1.15) + '</g>' +
      '<g class="ba-boat ba-boat-small">' + put('skiff', -386, 176, 1.2) + '</g>' +
      '<g class="ba-whale">' + put('whale', 378, 26, 1) + '</g>' +
      put('reef', -372, -118, .95) + put('reef', 352, 226, .66, true) +
      `<g class="ba-leap ba-leap-a">${put('leap', -336, 92, .9)}</g>` +
      `<g class="ba-leap ba-leap-b">${put('leap', 590, 214, .9, true)}</g>` +
      '<g class="ba-gulls">' + put('gull', 330, -214, 1) + put('gull', 356, -230, .8) + put('gull', -330, 226, .8) + put('gull', -404, -214, .9) + '</g>' +
      '</g>';
  }

  /* The outer corners of the island in walking order. */
  function outline(topo) {
    const coast = topo.edges.filter(e => e.hexes.length === 1);
    const order = [coast[0].a];
    let edge = coast[0], at = coast[0].b;
    while (at !== order[0]) {
      order.push(at);
      const came = edge, here = at;
      edge = coast.find(e => e !== came && (e.a === here || e.b === here));
      at = edge.a === here ? edge.b : edge.a;
    }
    return order.map(id => topo.vertices[id]);
  }

  /* A shoreline some distance outside the tiles. Bays between tiles fill with sand, so the
   * coast reads as one natural curve rather than a row of hexagons. */
  function shoreline(corners, distance, seed, wobble) {
    const rnd = stream(seed), points = [];
    corners.forEach((v, i) => {
      const next = corners[(i + 1) % corners.length];
      const bay = v.hexes.length > 1;
      const reach = (x, y, extra) => {
        const away = Math.hypot(x, y), push = distance + extra + rnd(-wobble, wobble);
        return [x + x / away * push, y + y / away * push];
      };
      points.push(reach(v.x, v.y, bay ? 9 : -1));
      points.push(reach((v.x + next.x) / 2, (v.y + next.y) / 2, 3));
    });
    return ring(points);
  }

  function island(topo) {
    const corners = outline(topo), rnd = stream(5);
    const at = (distance, seed, wobble) => shoreline(corners, distance, seed, wobble);
    const hexes = topo.hexes.map(h => `<use href="#ba-hex" transform="translate(${xy(h.x, h.y)})scale(${fine(SIZE / TILE * 1.02)})"/>`).join('');
    /* Shells and driftwood lie on the sand beside some of the outer paths. */
    const finds = corners.map((v, i) => {
      const next = corners[(i + 1) % corners.length], kind = ['shell', '', 'grass', 'stone', '', 'star', 'wood', 'grass', '', 'stone'][i % 10];
      if (!kind) return '';
      const x = (v.x + next.x) / 2, y = (v.y + next.y) / 2, away = Math.hypot(x, y);
      return use(kind, x + x / away * 11.5 + rnd(-3, 3), y + y / away * 11.5 + rnd(-2, 2), rnd(.85, 1.1), rnd() > .5);
    }).join('');
    return '<g class="ba-island">' +
      `<path d="${at(21, 3, 3)}" fill="#0f4a68" opacity=".28" transform="translate(5 10)"/>` +
      `<path d="${at(44, 11, 4)}" fill="#c9f6f2" opacity=".2"/>` +
      `<path d="${at(33, 12, 3)}" fill="#c9f6f2" opacity=".38"/>` +
      `<path d="${at(25, 13, 2.5)}" fill="#d9fbf5" opacity=".6"/>` +
      `<path d="${at(31, 14, 3)}" fill="none" stroke="#fff" stroke-width="1.8" stroke-dasharray="26 9 12 7 40 12" stroke-linecap="round" opacity=".75"/>` +
      `<path d="${at(19, 15, 2)}" fill="#fff"/>` +
      IT.Themes.tint('sand', `<path d="${at(16.5, 16, 1.6)}" fill="#d3b67c"/>` +
      `<path d="${at(14, 16, 1.6)}" fill="#edd9a6"/>` +
      `<g fill="#f5e9c8" stroke="#f5e9c8" stroke-width="5" stroke-linejoin="round">${hexes}</g>` +
      finds) + '</g>';
  }

  /* ---- 6. Terrain tiles -------------------------------------------------------------------- */
  /* A gently rolling line across the tile, used for field edges, hills and dunes. */
  const roll = (base, height, phase, tilt = 0) => x => base + height * Math.sin(x / 21 + phase) + x * tilt;
  const line = f => [...Array(13)].map((_, i) => { const x = i * 10 - 60; return (i ? 'L' : 'M') + xy(x, f(x)); }).join('');
  const land = f => line(f) + 'V60H-60z';
  const fill = (d, color, alpha) => `<path d="${d}" fill="${color}"${alpha ? ` opacity="${alpha}"` : ''}/>`;
  const stroke = (d, color, width, more = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${more}/>`;
  /* Half the width of a tile at height y, so that rows are only drawn where they show. */
  const halfWidth = y => Math.max(0, Math.min(48, (TILE - Math.abs(y)) * Math.sqrt(3)));

  /* A row of standing wheat along a curve. Each stalk leans and grows a little differently, so a
   * row never looks like a fence. */
  function crop(f, rnd, step, tall, color, rim) {
    const half = halfWidth(f(0) - tall / 2) + 1;
    let d = '';
    for (let x = -half + rnd(0, step); x <= half; x += step * rnd(.75, 1.25)) {
      const h = tall * rnd(.78, 1.12), lean = rnd(-1.5, 1.7);
      d += `M${xy(x, f(x) + 1)}q${xy(lean * .3 - 1.9, -h * .55)} ${xy(lean, -h)}q${xy(1.9 - lean * .3, h * .5)} ${xy(-lean, h)}z`;
    }
    return `<path d="${d}" fill="${color}" stroke="${rim}" stroke-width=".5" stroke-linejoin="round"/>`;
  }
  /* The rounded skyline of a distant jungle. */
  function treetops(f, rnd) {
    let d = `M-60 60V${n(f(-60))}`;
    for (let x = -60; x < 60;) {
      const w = rnd(7, 13);
      d += `a${n(w * .55)} ${n(w * .62)} 0 0 1 ${n(w)} ${n(f(x + w) - f(x))}`;
      x += w;
    }
    return d + 'V60z';
  }

  /* A dry stone wall along a curve: two courses of field stones, and cap stones on top. */
  const drystone = f => stroke(line(x => f(x) - 3.4), '#77745f', 8.4) +
    [[.9, '#b3b09c', '3.4 3.5 5 3.5 2.4 3.5'], [3.7, '#c9c6b2', '4.6 3.5 2.6 3.5 3.6 3.5'], [6.6, '#e8e5d3', '2.8 3.4 4 3.4']]
      .map(([lift, color, stones]) => stroke(line(x => f(x) - lift), color, 2.6, ` stroke-dasharray="${stones}"`)).join('');
  /* Short grass in a loose row. */
  function grass(f, rnd) {
    let d = '';
    for (let x = rnd(-50, -40); x < 50; x += rnd(9, 18)) {
      const y = f(x) + rnd(-3, 3);
      d += `M${xy(x, y)}l-1.4-2.2M${xy(x + .8, y)}l.2-3M${xy(x + 1.6, y)}l1.5-2`;
    }
    return stroke(d, '#86ad3f', .8, ' opacity=".8"');
  }

  /* Each scene returns [ground, props]; the paint flecks go between the two. */
  const SCENES = {
    /* Palm grove: three tall palms round a clearing, jungle behind. */
    timber(rnd) {
      const flip = rnd() > .5, s = x => (flip ? -x : x), far = rnd(0, 6);
      return [
        fill(treetops(roll(-37, 2, far), rnd), '#5d9f61') + fill(treetops(roll(-29, 2.5, far + 2), rnd), '#3d8148') +
        fill(land(roll(-25, 2, far + 1)), '#7ab871') +
        fill(blob(0, 19, 29, 18, 4 + Math.floor(rnd(0, 9))), '#b4dd95', .6) +
        fill('M-60 24C-46 18-41 33-28 34C-14 36-10 47 4 46C20 45 24 34 38 33C48 32 52 22 60 22V60H-60z', '#468d4f', .75),
        use('bush', s(-36), -17, .8) + use('bush', s(21), -24, .7, true) +
        [[1, -10, .9, flip], [-26, 18, 1.06, !flip], [28, 15, 1.02, flip]].map(([x, y, size, turned]) =>
          use('palm', s(x + rnd(-2.5, 2.5)), y + rnd(-2.5, 1.5), size * rnd(.92, 1.05), turned, rnd(-5, 5))).join('') +
        use('fern', s(-40), 23, .9) + use('fern', s(42), 21, .8) +
        use('bush', s(-26), 38, .9) + (rnd() > .5 ? use('logs', s(23), 38, .95, flip) : use('bush', s(25), 38, .9, true)) +
        use('fern', s(-9), 48, .9) + use('fern', s(8), 49, .8)
      ];
    },
    /* Golden terrace: fields stepping down the slope, with sheaves and tall wheat. */
    grain(rnd) {
      const flip = rnd() > .5, s = x => (flip ? -x : x), phase = rnd(0, 6);
      const steps = [roll(-38, 2, phase, .02), roll(-22, 2.4, phase + 1, -.03), roll(-4, 2.4, phase + 2, .03)];
      const field = (f, color) => fill(land(f), '#a06c25') + fill(land(x => f(x) + 2.6), color);
      return [
        fill('M-60-60H60V0H-60z', '#f9e3a2', .7) +
        steps.map((f, i) => crop(f, rnd, 4, 9.5, '#dba544', '#b07c2c') + crop(x => f(x) + .8, rnd, 4.2, 7.5, '#fbe49c', '#a06c25') + field(f, ['#eec671', '#e7b95b', '#efca77'][i])).join('') +
        [8, 16, 24, 32].map((y, i) => stroke(line(roll(y, 1.6, phase + 2.4, .01)), '#c08a31', 1, ` stroke-dasharray="${9 + i} 4 5 6" opacity=".5"`)).join('') +
        field(roll(41, 2, phase + 3, -.02), '#e0ae50'),
        use('sheaf', s(-22), -9, 1.02) + use('sheaf', s(18), -17, .88, true) + (rnd() > .5 ? use('sheaf', s(33), -5, .9) : '') +
        use('wheat', s(-36), 31, 1.05) + use('wheat', s(37), 31, 1.02, true) + use('wheat', s(-19), 47, .78) + use('wheat', s(20), 47, .78, true)
      ];
    },
    /* Red pit: stepped diggings with the token on the pit floor, a kiln and its bricks. */
    clay(rnd) {
      const flip = rnd() > .5, s = x => (flip ? -x : x), seed = Math.floor(rnd(1, 50));
      const step = (rx, ry, color, i) => fill(blob(0, 17, rx, ry, seed + i, .05), '#8f4020') +
        `<path d="${blob(0, 20.6, rx - 1.8, ry - 3.2, seed + i, .05)}" fill="${color}" stroke="#f3b688" stroke-width=".9" stroke-opacity=".85"/>`;
      const plain = roll(-17, 1.6, seed);
      return [
        fill('M-60-60H60V0H-60z', '#f6c79c', .85) + use('mesa', s(-26), -14, .95, flip) + use('mesa', s(5), -15, .8, flip) +
        fill(land(plain), '#dc8a59') + stroke(line(plain), '#f6c39a', 1) +
        step(45, 33, '#cf7746', 0) + step(34, 25.5, '#c0683a', 1) + step(24, 18.5, '#dc9060', 2),
        use('kiln', s(25), -2, .98, !flip) + use('bricks', s(-31), 6, .9) + use('pot', s(-36), 26, 1.05) + use('pot', s(-27), 33.5, .82)
      ];
    },
    /* Grey peaks: snow-capped mountains, loose boulders and a gleam of metal. */
    ore(rnd) {
      const flip = rnd() > .5, s = x => (flip ? -x : x), digs = rnd() > .4, phase = rnd(0, 6);
      return [
        fill('M-60-60H60V0H-60z', '#c9cad6', .75) + use('crag', s(-32), 0, .95) + use('crag', s(33), -2, 1) + use('peak', s(-2), 2, 1.02) +
        fill('M-60 0C-42-6-30 2-14-1C2-4 16 3 30-1C42-4 52 0 60-3V60H-60z', '#a3a2ae') +
        fill('M-60 2C-46-4-32 6-16 3C0 0 14 7 30 3C42 0 52 4 60 1V9C40 6 26 13 8 9C-12 6-34 12-60 8z', '#8a8996', .55) +
        fill('M-60 28C-44 22-34 35-18 37C0 40 14 41 28 35C42 29 50 31 60 25V60H-60z', '#7d7c8a', .75) +
        stroke(line(roll(12, 3, phase)), '#6b6a78', 1.6, ' stroke-dasharray="0 11 0 19" opacity=".6"') + stroke(line(roll(30, 3, phase + 2)), '#d3d3dc', 1.6, ' stroke-dasharray="0 17 0 9" opacity=".7"'),
        use('vein', s(-15), -8, 1) + use('vein', s(-35), -7, .85) + use('vein', s(28), -8, .85) +
        (digs ? use('mine', s(32), 15, .95) : use('rock', s(33), 15, 1.15)) +
        use('rock', s(-33), 21, 1.25) + use('rock', s(-20), 40, .9) + use('rock', s(23), 40, 1, true) + use('rock', s(1), 49, .65) +
        use('spark', s(-22), -24, .8) + use('spark', s(-27), 11, .9) + use('spark', s(30), 31, .8)
      ];
    },
    /* Green pasture: three sheep on rolling meadows, a dry stone wall and the shepherd's hut behind them. */
    sheep(rnd) {
      const flip = rnd() > .5, s = x => (flip ? -x : x), phase = rnd(0, 6), back = roll(-22, 2, phase, .02);
      const meadows = [[back, '#e6f3a2', '#d8ec86'], [roll(-3, 2.6, phase + 2, -.04), '#e2f099', '#cce477'],
        [roll(15, 2.4, phase + 3.4, .04), '#e4f29b', '#d4e97f'], [roll(35, 2.2, phase + 5, -.02), '#d2e881', '#bbdb64']];
      return [
        fill('M-60-60H60V0H-60z', '#f6facd', .85) + fill(land(roll(-40, 3, phase + 4)), '#dcec9f') +
        fill(treetops(roll(-33, 2, phase + 2), rnd), '#a9cf66') + fill(treetops(roll(-29, 2, phase + 1), rnd), '#90bd57') + drystone(back) +
        meadows.map(([f, crest, ground]) => fill(land(f), crest) + fill(land(x => f(x) + 4), ground) + grass(x => f(x) + 9, rnd)).join(''),
        use('hut', s(20), -21, .78) +
        use('ewe', s(-12), -5, 1.1, flip) + use('grazer', s(31.5), 12, .95, !flip) + use(rnd() > .5 ? 'ewe' : 'grazer', s(-33), 27, .82, flip) +
        (rnd() > .5 ? use('trough', s(20), 39, .9) : use('fence', s(27), 42, .86)) + use('tuft', s(-12), 47, .9) + use('tuft', s(43), 23, .8) +
        [[-42, 1], [-37, 4], [15, -12], [43, -12], [26, 24], [-22, 38], [-4, 39], [2, 46], [-41, -12]].map(([x, y]) =>
          use('daisy', s(x + rnd(-1.5, 1.5)), y + rnd(-1.5, 1.5), rnd(.7, 1))).join('')
      ];
    },
    /* The Barrens: dunes round an old wreck. Nothing grows here but one cactus. */
    barrens(rnd) {
      const sun = '#ecdfb6', sand = '#dbcb9a', shadow = '#bda469';
      return [
        fill('M-60-60H60V0H-60z', '#f7efd8', .7) +
        fill('M-60-22C-46-36-30-30-16-20C-4-14 14-32 30-31C44-30 52-20 60-16V60H-60z', sand) + fill('M30-31C44-30 52-20 60-16V8C46 4 42-18 30-31z', shadow, .75) +
        fill('M-60-22C-46-36-30-30-16-20C-28-20-40-14-60-6z', sun) +
        fill('M-60 10C-44-2-26 2-10 8C8 15 30-2 60 6V60H-60z', sun) + fill('M-10 8C8 15 30-2 60 6V20C40 8 16 22-10 8z', shadow, .5) +
        fill('M-60 36C-40 24-20 39 0 37C22 34 38 23 60 31V60H-60z', sand) + fill('M0 37C22 34 38 23 60 31V46C44 35 24 46 0 37z', shadow, .6) +
        stroke('M-20 19q7-2.6 14 0t14 0 14 0M-13 24.5q7-2.6 14 0t12 0M-46 43q7-2.6 14 0t14 0M-36 48q7-2.6 14 0t12 0M2 48q6-2.4 12 0', '#b59f66', 1),
        use('wreck', -8, -3, .98) + use('cactus', 36, 12, 1) + use('bones', -32, 31, 1.15) + use('skull', 24, 34, 1.2) + use('grass', -8, 45, .9) + use('stone', 42, 21, .9)
      ];
    }
  };

  function tile(terrain, hex) {
    const [ground, props] = SCENES[terrain](stream(hex.id + 1));
    return `<g class="ba-tile ba-tile-${terrain}" transform="translate(${xy(hex.x, hex.y)})">` +
      `<use href="#ba-hex" y="2.2" fill="${GROUND[terrain][3]}"/><use href="#ba-hex" fill="url(#ba-g-${terrain})"/>` +
      `<g clip-path="url(#ba-clip)">${ground}<use href="#ba-hex" fill="url(#ba-paint)"/>${props}</g><use href="#ba-rim"/></g>`;
  }

  /* A tile as a picture of its own, for <use>. A tile is made of some hundred shapes. The browser would keep all
   * of them in mind for each of 91 tiles, and go through them whenever anything moves. Of a picture it only knows
   * that it is one. So there are a few pictures of each terrain, and every tile shows one of them. */
  const PICTURES = 5;
  const pictureId = (terrain, n) => `ba-tile-${terrain}-${n % PICTURES}`;
  function picture(terrain, n) {
    const art = tile(terrain, { id: n % PICTURES * 7 + terrain.length, x: 0, y: 0 }), parts = new Map();
    (function collect(markup) {
      for (const [, id] of markup.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) {
        if (parts.has(id)) continue;
        parts.set(id, library().get(id));
        collect(parts.get(id));
      }
    })(art);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="116" viewBox="-50 -57 100 116"><defs>${[...parts.values()].join('')}</defs>${art}</svg>`;
    return `<image id="${pictureId(terrain, n)}" x="-50" y="-57" width="100" height="116" href="data:image/svg+xml,${encodeURIComponent(IT.Themes.tint(terrain, svg.replace(/\n\s*/g, '')))}"/>`;
  }
  /* The ground below is there at once, even before the browser has read the picture. */
  const stamp = (terrain, n, hex) => `<g class="ba-tile ba-tile-${terrain}" transform="translate(${xy(hex.x, hex.y)})">` +
    `<use href="#ba-hex" fill="${IT.Themes.tint(terrain, GROUND[terrain][1])}"/><use href="#${pictureId(terrain, n)}"/></g>`;

  /* ---- 7. Number tokens and playing pieces ---------------------------------------------------- */
  /* Pieces and tokens are two nested groups: the outer one holds the position, and the inner
   * "ba-pop" group has no transform of its own, so CSS is free to animate it. */
  const piece = (kind, x, y, body, turn) => `<g class="ba-piece ba-${kind}" transform="translate(${xy(x, y)})${turn ? `rotate(${n(turn)})` : ''}"><g class="ba-pop">${body}</g></g>`;

  function token(number, hex, { raided = false } = {}) {
    if (!number) return '';
    const hot = number === 6 || number === 8, count = IT.Board.pips(number);
    const color = raided ? '#5f5847' : hot ? '#b8281c' : '#2b2a24';
    const pips = [...Array(count)].map((_, i) => `<circle cx="${n((i - (count - 1) / 2) * 3.7)}" cy="9.7" r="1.35"/>`).join('');
    const size = number > 9 ? 18 : hot ? 21 : 20;
    return `<g class="ba-token${hot ? ' is-hot' : ''}${raided ? ' is-raided' : ''}" transform="translate(${xy(hex.x, hex.y + SPOT_Y)})"><g class="ba-pop">` +
      `<ellipse cx="1" cy="2.6" rx="15.4" ry="15" fill="#1c1408" opacity=".32"/>` +
      `<circle r="15" fill="${raided ? '#b5ab94' : 'url(#ba-g-token)'}" stroke="${raided ? '#6d6554' : '#8c6a35'}" stroke-width="1.1"/>` +
      `<circle r="13.1" fill="none" stroke="${raided ? '#988e78' : hot ? '#d98d7f' : '#d3ba84'}" stroke-width=".8"/>` +
      `<text y="3.6" text-anchor="middle" fill="${color}" font-family="Georgia, 'Times New Roman', serif" font-weight="700" font-size="${size}"${number > 9 ? ' textLength="19.5" lengthAdjust="spacingAndGlyphs"' : ''} style="font-variant-numeric:lining-nums">${number}</text>` +
      `<g fill="${color}">${pips}</g></g></g>`;
  }

  /* Colours for one piece: body, lit side, shaded side and detail lines. */
  function tones(color) {
    const light = lightness(color);
    if (isPale(color)) return { base: color, hi: '#ffffff', lo: '#d8ccb2', plank: '#f4ecda', wall: '#f3ead6', line: '#213c3d', soft: '#8b8a78' };
    if (light < .25) return { base: color, hi: '#6c7083', lo: '#15161c', plank: '#41444f', wall: '#555969', line: '#0e1216', soft: '#a9afc2' };
    return { base: color, hi: shade(color, .38), lo: shade(color, -.34), plank: shade(color, .14), wall: shade(color, .3), line: '#1b2c30', soft: shade(color, -.5) };
  }

  function road(edge, color, topo = IT.Board.topo) {
    const a = topo.vertices[edge.a], b = topo.vertices[edge.b], c = tones(color);
    let turn = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
    if (turn > 90) turn -= 180;
    if (turn <= -90) turn += 180;
    /* Seven planks over a dark bed. Each end stops 5 units short of its corner: near enough
     * for neighbouring roads to read as one, and hidden under any building that stands there. */
    const planks = [0, 1, 2, 3, 4, 5, 6].map(i => `<path d="M${n(-22.9 + i * 6.65)} ${n(-4.2 - i % 2 * .5)}h6v${n(8.5 + i % 2 * .6)}h-6z" fill="${i % 2 ? c.base : c.plank}"/>`).join('');
    return piece('road', (a.x + b.x) / 2, (a.y + b.y) / 2,
      `<rect x="-25" y="-7" width="50" height="14" rx="4" fill="${CREAM}"/><rect x="-23.7" y="-5.7" width="47.4" height="11.4" rx="2.8" fill="${c.line}"/>` +
      planks + `<path d="M-21.8-3.2H21.8" stroke="${c.hi}" stroke-width="1.3" stroke-linecap="round" opacity=".75"/><path d="M-21.8 3.5H21.8" stroke="${c.lo}" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`, turn);
  }

  function outpost(x, y, color) {
    const c = tones(color);
    const shape = 'M-9 9.5V1L-12.6.6C-13.6-.2-13.2-1.4-12.2-2.2L-1.4-12.8C-.6-13.6.6-13.6 1.4-12.8L12.2-2.2C13.2-1.4 13.6-.2 12.6.6L9 1V9.5z';
    return piece('outpost', x, y,
      `<ellipse cx="1.5" cy="9.8" rx="13" ry="3.2" fill="#10201f" opacity=".3"/><path d="${shape}" fill="${CREAM}" stroke="${CREAM}" stroke-width="4.6" stroke-linejoin="round"/>` +
      `<path d="M-9 9.5V0L0-8L9 0V9.5z" fill="${c.wall}" stroke="${c.line}" stroke-width="1.5" stroke-linejoin="round"/><path d="M3.5-5L9 0V9.5H3.5z" fill="${c.lo}" opacity=".45"/>` +
      `<path d="M-12.6.6C-13.6-.2-13.2-1.4-12.2-2.2L-1.4-12.8C-.6-13.6.6-13.6 1.4-12.8L12.2-2.2C13.2-1.4 13.6-.2 12.6.6C10.5 1.6 9.5-.6 7.4.8C5.6 2-4.8 2-7.4.8C-9.5-.6-10.5 1.6-12.6.6z" fill="${c.base}" stroke="${c.line}" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M-9.8-2.2L-.6-11.2" stroke="${c.hi}" stroke-width="1.7" stroke-linecap="round"/><path d="M-4-2.5L-1-6.5M0-1.5V-6M4-2.5L2-6.5" stroke="${c.soft}" stroke-width=".9" stroke-linecap="round" opacity=".8"/>` +
      `<path d="M-2.7 9.5V5.8a2.7 2.7 0 0 1 5.4 0V9.5z" fill="${c.line}"/>`);
  }

  function haven(x, y, color) {
    const c = tones(color), stripe = isPale(color) ? '#8fa0a0' : '#fff6e0';
    const shape = 'M-16 11L-14.2-10.5L-15.5-12.5L-15-19.5L-16-20.5L-10-26.5L-4-20.5L-5-19.5L-4.5-12.5L-5.6-11L-4.8-3L6-11.5L18 0L15.5 1.5V11z';
    return piece('haven', x, y,
      `<ellipse cx="1.5" cy="11.4" rx="18" ry="3.6" fill="#10201f" opacity=".3"/><path d="${shape}" fill="${CREAM}" stroke="${CREAM}" stroke-width="4.6" stroke-linejoin="round"/>` +
      `<g stroke="${c.line}" stroke-width="1.4" stroke-linejoin="round"><path d="M-3.5 11V0L6-7.5L15 0V11z" fill="${c.wall}"/><path d="M9.5-4.5L15 0V11H9.5z" fill="${c.lo}" stroke="none" opacity=".45"/>` +
      `<path d="M-6 1.2L5-10.8C5.6-11.5 6.4-11.5 7-10.8L18 .2C17 2 14.5 1.6 13 .6C10 1.8-1 1.8-3.5.8z" fill="${c.base}"/>` +
      `<path d="M-15.8 11L-14-12H-6L-4.2 11z" fill="${c.base}"/></g>` +
      `<path d="M-14.8-1.5L-14.3-7.2H-5.7L-5.2-1.5zM-15.5 8L-15 3.2H-5L-4.5 8z" fill="${stripe}"/><path d="M-8.3-12H-6L-4.2 11H-8z" fill="${c.lo}" opacity=".42"/>` +
      `<path d="M-15.8 11L-14-12H-6L-4.2 11z" fill="none" stroke="${c.line}" stroke-width="1.4" stroke-linejoin="round"/>` +
      `<g stroke="${c.line}" stroke-width="1.3" stroke-linejoin="round"><path d="M-13.6-13V-19.5H-6.4V-13z" fill="#ffdf7a"/><path d="M-15.4-13.7H-4.6V-11.7H-15.4z" fill="${c.base}"/><path d="M-15.4-19.3L-10-25.5L-4.6-19.3z" fill="${c.base}"/></g>` +
      `<path d="M-11.8-18V-15" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/><path d="M-3-1L5.2-9" stroke="${c.hi}" stroke-width="1.6" stroke-linecap="round"/>` +
      `<path d="M3.6 11V6.8a2.4 2.4 0 0 1 4.8 0V11z" fill="${c.line}"/>`);
  }

  /* The raider stands about 26 wide and 34 tall, centred on (x, y). */
  function raider(x, y) {
    const cloak = 'M0-17C7-17 10-12 10-6C10 0 11.3 7 13.3 14.5C10 17 6.5 15.3 4 16.8C1.5 18-1.5 18-4 16.8C-6.5 15.3-10 17-13.3 14.5C-11.3 7-10 0-10-6C-10-12-7-17 0-17z';
    return `<g class="ba-piece ba-raider" transform="translate(${xy(x, y)})"><ellipse cx="2" cy="14.5" rx="18" ry="5" fill="url(#ba-g-shadow)"/><g class="ba-pop"><g transform="translate(0-1.5)">` +
      `<path d="M9 5C15 3 18-4 15.5-11C20-5 19.5 5 11 9z" fill="#e8eef0" stroke="${CREAM}" stroke-width="3" stroke-linejoin="round"/><path d="${cloak}" fill="${CREAM}" stroke="${CREAM}" stroke-width="3.4" stroke-linejoin="round"/>` +
      `<path d="M9 5C15 3 18-4 15.5-11C20-5 19.5 5 11 9z" fill="#dfe8ea" stroke="#22252e" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="${cloak}" fill="url(#ba-g-cloak)" stroke="#16151d" stroke-width="1.2" stroke-linejoin="round"/>` +
      `<path d="M3 1C5 7 5.5 12 4 16.8C6.5 15.3 10 17 13.3 14.5C11.3 7 10 0 10-6C9-1 6 1 3 1z" fill="#14131b" opacity=".5"/>` +
      `<path d="M-6.5 4C-7.5 8-8.5 11.5-9.5 14M-1.5 6C-2 10-2.3 13-2.5 16" fill="none" stroke="#7d7890" stroke-width="1" stroke-linecap="round" opacity=".8"/>` +
      `<path d="M-7.5-9C-6-14-3-15.4.5-15.4" fill="none" stroke="#918ba6" stroke-width="1.3" stroke-linecap="round"/>` +
      `<path d="M-6.2-5.5C-6.2-10.5-3.8-13 0-13S6.2-10.5 6.2-5.5C4.5-2.7 2.4-1.5 0-1.5S-4.5-2.7-6.2-5.5z" fill="#0d0c12"/>` +
      `<path d="M-4.6-7.6L-1-5.8L-4-4.5zM4.6-7.6L1-5.8L4-4.5z" fill="#ffcf4d"/>` +
      `<path d="M-7.8-2.5C-4 1.8 4 1.8 7.8-2.5L8.6.8C4.5 5-4.5 5-8.6.8z" fill="#cf4b3e" stroke="#4b1510" stroke-width=".9" stroke-linejoin="round"/><path d="M-3 3.5L-6.5 9.5L-3.2 8.8L-1.2 11L.5 4z" fill="#cf4b3e" stroke="#4b1510" stroke-width=".9" stroke-linejoin="round"/>` +
      '</g></g></g>';
  }

  IT.BoardArt = { defs, far, sea, island, tile, picture, pictureId, stamp, token, road, outpost, haven, raider, isPale };
})(globalThis.IT = globalThis.IT || {});
