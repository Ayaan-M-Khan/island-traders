/* scenes.js: the large illustrations for the start menu, the result screen and online rooms.
 *
 * The first two show the same island. island() draws it from a palette, so the menu gets broad
 * daylight and a victory gets golden hour. An online room gets its harbour early in the morning.
 * The light always comes from the left. Moving parts only carry a class name (sc-flag, sc-boat,
 * sc-burst, sc-glow, sc-confetti, berth); the stylesheet decides whether they move.
 */
(function (IT) {
  'use strict';

  const INK = '#213c3d', CREAM = '#fff6dd';

  /* rock: lit, base, shade. leaf: sunlit to deep shade. grain: crop, wall, straw. meadow: sunlit,
   * grass, shade. wool: lit, shade, face. clay, sand, trunk: surface, shade. column: left face,
   * right face, top, grass. */
  const DAY = {
    rock: ['#ebe9e3', '#b9bac4', '#8a8da1'],
    leaf: ['#bfe08a', '#7ab86e', '#4f9669', '#2f6f5a'],
    grain: ['#f2ca6f', '#b98334', '#fff3c0'],
    meadow: ['#e6f3a4', '#cde47c', '#a9cd62'],
    wool: ['#fffaf0', '#d8cbb4', '#54413a'],
    clay: ['#d5814d', '#98522e'],
    sand: ['#fdf1d3', '#e9cf9b'],
    column: ['#d3d3d9', '#a0a2b2', '#eceae5', '#a5d47d'],
    trunk: ['#9a6a42', '#6b4327'],
    foam: '#ffffff', glass: '#bfe3ea', lamp: '#fff0b0'
  };
  const DUSK = {
    rock: ['#f6c19a', '#b0869a', '#6b5e80'],
    leaf: ['#e2c765', '#86a05a', '#44765a', '#285350'],
    grain: ['#f9ca6a', '#a9672f', '#ffebad'],
    meadow: ['#eee08a', '#bcc066', '#8b9e54'],
    wool: ['#fff0d2', '#d6a78c', '#4b3038'],
    clay: ['#db7641', '#8c4432'],
    sand: ['#fde0a8', '#dba26c'],
    column: ['#dcaa95', '#94758f', '#f4d4b0', '#bfc05d'],
    trunk: ['#8a5238', '#54323a'],
    foam: '#fff0cf', glass: '#ffe08a', lamp: '#fff3b8'
  };

  /* Every picture gets its own id prefix, so two on one page never share a gradient. */
  let pictures = 0;
  const prefix = () => 'sc-' + (++pictures) + '-';

  const n1 = n => Math.round(n * 10) / 10;
  /* Drops the line breaks, spaces and zeros that an SVG does not need. */
  const tidy = svg => svg.replace(/\n\s*/g, '').replace(/ -(?=[\d.])/g, '-').replace(/([ \-,(a-z])0\.(?=\d)/g, '$1.');
  const isLight = hex => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16) > 600;
  /* Repeatable random numbers, so the confetti lands in the same places every time. */
  const random = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const gradient = (id, stops, attrs) => `<linearGradient id="${id}" ${attrs || 'x2="0" y2="1"'}>` +
    stops.map(([at, color, alpha]) => `<stop offset="${at}" stop-color="${color}"${alpha === undefined ? '' : ` stop-opacity="${alpha}"`}/>`).join('') + '</linearGradient>';

  /* The picture frame. Every line in the drawings has round ends and corners. */
  const frame = (w, h, body) => tidy(`<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`);

  /* ---- Plants and rocks ------------------------------------------------------------- */

  /* A bank of foliage with a scalloped edge. With `lit`, each clump gets a stroke of that colour
   * on its sunny side. */
  function foliage(x, y, clumps, ground, fill, lit) {
    let edge = `M${x} ${ground}V${y}`, light = '';
    for (const [dx, dy] of clumps) {
      const d = Math.hypot(dx, dy), r = n1(d * .53);
      edge += `a${r} ${r} 0 0 1 ${dx} ${dy}`;
      light += `M${Math.round(x + dx * .16)} ${Math.round(y + dy * .2 + 1)}a${r} ${r} 0 0 1 ${Math.round(d * .42)} ${Math.round(dy * .4 - d * .2)}`;
      x += dx; y += dy;
    }
    return `<path d="${edge}V${ground}z" fill="${fill}"/>` + (lit ? `<path d="${light}" fill="none" stroke="${lit}" stroke-width="4"/>` : '');
  }

  /* Hexagonal basalt columns, [x, top] each. hexTops() draws the flat tops, columns() a whole
   * row standing on y = base. */
  const hexTops = (row, fill) => `<path d="${row.map(([x, y]) => `M${x} ${y - 7}l14 3.5v7l-14 3.5-14-3.5v-7z`).join('')}" fill="${fill}"/>`;
  function columns(row, base, [left, right, top]) {
    const part = f => row.map(f).join('');
    return `<path d="${part(([x, y]) => `M${x - 14} ${y + 3.5}l14 3.5V${base}h-14z`)}" fill="${left}"/>` +
      `<path d="${part(([x, y]) => `M${x} ${y + 7}l14-3.5V${base}h-14z`)}" fill="${right}"/>` + hexTops(row, top);
  }

  /* A round bush that can hang over an edge. */
  const bush = (x, y, s, [, mid, dark]) => `<g transform="translate(${x} ${y})scale(${s})"><path d="M-30 4a11 11 0 0 1 1-19 15 15 0 0 1 25-10 15 15 0 0 1 24 5 12 12 0 0 1 10 22q-8 7-15 1-8 8-17 1-10 8-16 1-7 4-12-1z" fill="${dark}"/>` +
    `<path d="M-26-10a11 11 0 0 1 9-8M-4-20a11 11 0 0 1 12-2M19-9a8 8 0 0 1 7 4" fill="none" stroke="${mid}" stroke-width="4.5"/></g>`;

  function palmDefs(id, P) {
    const right = a => `<use href="#${id}frond" transform="rotate(${a})"/>`;
    const left = a => `<use href="#${id}frond" transform="scale(-1 1)rotate(${a})"/>`;
    return `<path id="${id}frond" d="M0 0C12-19 42-24 70 12L58 7 58 17 48 2 45 15 36 0 32 12 25-4 20 7 14-5 8 4z"/>
      <g id="${id}palm">
        <g transform="translate(-32 -122)" fill="${P.leaf[3]}">${right(-74)}${left(-78)}${right(-34)}${left(-36)}</g>
        <path d="M-7 2C-7-42-17-86-35-121l7-3C-9-88 5-44 8 2z" fill="${P.trunk[0]}"/>
        <path d="M2 2C0-44-11-88-30-122l2-2C-9-88 5-44 8 2zM-7-14l14 2M-8-32l12 1M-11-50h12M-15-68l11-1M-21-86l10-3M-28-104l9-4" fill="${P.trunk[1]}" stroke="${P.trunk[1]}" stroke-width="1.6"/>
        <g transform="translate(-32 -122)">
          <g fill="${P.leaf[2]}">${right(6)}${left(8)}${left(38)}${right(40)}</g>
          <g fill="${P.leaf[1]}">${right(-20)}${left(-16)}${left(-54)}</g>
          <path d="M3-3C18-16 40-17 60 2M-3-3C-18-14-40-15-62 4M-2-4C-8-22-22-38-40-44" fill="none" stroke="${P.leaf[0]}" stroke-width="2.4"/>
          <path d="M-5 5h.1M4 6h.1M0 10h.1" stroke="${P.trunk[1]}" stroke-width="9"/>
        </g>
      </g>`;
  }
  const palm = (id, x, y, s, flip) => `<use href="#${id}palm" transform="translate(${x} ${y})scale(${flip ? -s : s} ${s})"/>`;

  /* Stepped grain terraces, [left, right, y] each, listed from the top of the hill down. */
  const terraces = ([gold, wall, straw]) => [[458, 540, -130], [432, 556, -113], [414, 576, -94], [388, 590, -74], [374, 606, -53]].map(([l, r, y]) => {
    const m = (l + r) / 2;
    return `<path d="M${l - 9} ${y + 12}Q${m} ${y - 4} ${r + 9} ${y + 12}l3 12Q${m} ${y + 9} ${l - 12} ${y + 24}z" fill="${wall}"/>` +
      `<path d="M${l} ${y}Q${m} ${y - 16} ${r} ${y}l9 12Q${m} ${y - 4} ${l - 9} ${y + 12}z" fill="${gold}"/>` +
      `<path d="M${l + 2} ${y + 6}Q${m} ${y - 10} ${r - 2} ${y + 6}" fill="none" stroke="${straw}" stroke-width="7" stroke-dasharray="1.8 5" stroke-linecap="butt"/>`;
  }).join('');

  /* The pasture: a sunny clearing with a fence along its upper edge. */
  const pasture = ([sun, grass, shade], rail) => `<path d="M170-30c4-36 36-64 80-74 36-7 88-5 118 8 4 24 0 46-8 66z" fill="${grass}"/>
      <path d="M189-71c14-16 36-28 61-33 36-7 88-5 118 8l1.6 13c-31-13-79-15-115-8-28 6-52 17-68 31z" fill="${sun}"/><path d="M172-41c44-22 96-28 194-18L360-30H170z" fill="${shade}" opacity=".55"/>
      <path d="M180-69c12-24 36-39 68-46 18-4 38-5 58-4M181-62c12-24 36-39 68-46 18-4 37-5 56-4" fill="none" stroke="${rail}" stroke-width="2.2"/>
      <path d="M183-61v-15M194-77v-15M208-89v-15M225-98v-15M244-104v-15M264-107v-15M284-108v-15" stroke="${rail}" stroke-width="3.4"/>`;
  /* One small sheep with her nose in the grass. She stands on 0,0. */
  const sheepDefs = (id, [lit, shade, face]) => `<g id="${id}sheep"><path d="M-5-6v6M-1.5-6v5M4.5-6v5M8-6v6" stroke="${face}" stroke-width="2.4"/>
      <path d="M-7.9-12.6a4 4 0 0 1 5-3.3 4 4 0 0 1 6.3-.5 4 4 0 0 1 5.8 1.9 3.6 3.6 0 0 1 1.1 4.5 3.6 3.6 0 0 1-3.6 4 4 4 0 0 1-5.5 1.2 4 4 0 0 1-6-1.2 3.6 3.6 0 0 1-3.6-3.6 2.4 2.4 0 0 1 .5-3z" fill="${shade}"/>
      <path d="M-7.3-13.2a3.4 3.4 0 0 1 4.4-2.6 3.7 3.7 0 0 1 5.6-.4 3.5 3.5 0 0 1 5.1 1.5 3 3 0 0 1 1 3.5 3.2 3.2 0 0 1-3.2 3.1 3.5 3.5 0 0 1-4.9 1 3.7 3.7 0 0 1-5.3-1 3.2 3.2 0 0 1-3.2-2.8 2 2 0 0 1 .5-2.3z" fill="${lit}"/>
      <path d="M-6-11.5c-4 0-7 3.5-7.5 8 0 2.5 3 3 4.5 1 1-1.8 2.5-3.5 4.5-4.5z" fill="${face}"/></g>`;
  const sheep = (id, x, y, s, flip) => `<use href="#${id}sheep" transform="translate(${x} ${y})scale(${flip ? -s : s} ${s})"/>`;

  /* ---- Buildings and boats ------------------------------------------------------------ */

  /* The outpost piece as a real hut. It is drawn once and coloured where it is used. */
  const hutDefs = (id, P) => `<g id="${id}hut" stroke="${INK}" stroke-width="2.2">
      <path d="M-16-22h32V0h-32zM-24-20L0-44l24 24z" fill="currentColor"/><path d="M4-20h12V0H4z" fill="${INK}" fill-opacity=".2" stroke="none"/>
      <path d="M-24-20L0-44l24 24z" fill="${INK}" fill-opacity=".2"/><path d="M-17-23.5L0-40.5" stroke="#fff" stroke-opacity=".5"/>
      <path d="M-5 0v-10a5 5 0 0 1 10 0V0z" fill="${P.glass}"/></g>`;
  const hut = (id, x, y, s, color) => `<use href="#${id}hut" transform="translate(${x} ${y})scale(${s})" color="${color}"/>`;

  /* The haven piece at full size: lighthouse, keeper's house and a flag in the owner's colour. */
  function haven(x, y, color, P) {
    const band = isLight(color) ? '#e5b85f' : CREAM, mark = isLight(color) ? '#a9591f' : CREAM;
    return `<g transform="translate(${x} ${y})" stroke="${INK}" stroke-width="2.4">
      <path d="M20-36h64V0H20z" fill="${color}"/><path d="M60-36h24V0H60z" fill="${INK}" fill-opacity=".2" stroke="none"/>
      <path d="M10-34l42-30 42 30z" fill="${color}"/><path d="M10-34l42-30 42 30z" fill="${INK}" fill-opacity=".22"/>
      <path d="M22-37l30-21" stroke="#fff" stroke-opacity=".5"/>
      <path d="M28-25h13v13H28zM66-25h13v13H66z" fill="${P.glass}"/><path d="M34.5-25v13M28-18.5h13M72.5-25v13M66-18.5h13" stroke-width="1.4"/>
      <path d="M47 0v-15a6.5 6.5 0 0 1 13 0V0z" fill="${INK}"/>
      <path d="M-22 0l8-120h28l8 120z" fill="${color}"/>
      <path d="M-20.2-27Q0-21 20.2-27L18.4-54Q0-48-18.4-54zM-16.6-81Q0-76 16.6-81L15-105Q0-100-15-105z" fill="${band}" stroke="none"/>
      <path d="M5 0L4-120h10l8 120z" fill="${INK}" fill-opacity=".22" stroke="none"/>
      <path d="M-15-8l6-106" stroke="#fff" stroke-opacity=".45" stroke-width="3.4"/>
      <path d="M-22 0l8-120h28l8 120z" fill="none"/>
      <path d="M-6-62v-8a5 5 0 0 1 10 0v8zM-7 0v-13a6 6 0 0 1 12 0V0z" fill="${INK}"/>
      <path d="M-12-148h24v24h-24z" fill="${P.lamp}"/><path d="M-4-148v24M4-148v24" stroke-width="1.4"/>
      <path d="M-21-120h42v-5h-42z" fill="${CREAM}"/><path d="M-20-125v-10h40v10M-12-135v10M12-135v10" fill="none" stroke-width="1.5"/>
      <path d="M-16-147Q-12-165 0-169q12 4 16 22z" fill="#315e68"/><path d="M-9-151q2-9 8-13" stroke="#fff" stroke-opacity=".5" fill="none"/>
      <path d="M0-169v-48" stroke-width="3"/>
      <g transform="translate(1 -199)"><g class="sc-flag"><path d="M0-17c13-8 25 6 38 0 9-4 16-4 25-1l-5 17 5 17c-9-3-16-3-25 1-13 6-25-8-38 0z" fill="${color}"/>
        <path d="M29-11l3 6.5 7 .8-5.2 4.8 1.4 7-6.2-3.5-6.2 3.5 1.4-7-5.2-4.8 7-.8z" fill="${mark}" stroke="none"/></g></g>
    </g>`;
  }

  /* A broad little trading boat. The clip path is the water it sits in. Signal flags run from
   * bow to masthead to stern when `dressed`, which is how real ships celebrate. */
  const boatDefs = id => `<clipPath id="${id}afloat"><path d="M-150-170h300V18${'q-15-11-30 0'.repeat(10)}z"/></clipPath>`;
  function boat(id, x, y, s, stripe, dressed) {
    const signal = ['#e5b85f', '#b84a3c', CREAM, '#3c746b', '#a587b3'];
    const flags = (x1, y1, x2, y2, sag, n) => {
      const at = t => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + sag * 4 * t * (1 - t)];
      const d = signal.map(() => '');
      for (let i = 0; i < n; i++) {
        const [ax, ay] = at((i + .15) / n), [bx, by] = at((i + .9) / n);
        d[i % 5] += `M${n1(ax)} ${n1(ay)}L${n1(bx)} ${n1(by)} ${n1((ax + bx) / 2 + 1)} ${n1((ay + by) / 2 + 14)}z`;
      }
      return `<g stroke-width="1.1"><path d="M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}" fill="none"/>` +
        d.map((path, i) => `<path d="${path}" fill="${signal[i]}"/>`).join('') + '</g>';
    };
    return `<g transform="translate(${x} ${y})scale(${s})">
      <path d="M-62 20C-30 30 36 30 66 20L50 38C22 46-22 46-46 38z" fill="${INK}" opacity=".22"/>
      <g clip-path="url(#${id}afloat)"><g class="sc-boat" stroke="${INK}" stroke-width="2.2">
        <path d="M6-6v-112" stroke="#6b4327" stroke-width="5"/>
        <path d="M-32-102C-8-112 26-112 48-102c12 22 12 48-2 74-22 9-52 9-74 0 14-24 12-50-4-74z" fill="${CREAM}"/>
        <path d="M-25-85c23-8 57-8 82 1l1 19c-26-9-58-9-79-1z" fill="${stripe}" stroke-width="1.3"/>
        <path d="M-6-107c9 24 9 54 0 84M24-107c9 24 9 54 0 84" fill="none" stroke-opacity=".28" stroke-width="1.6"/>
        <path d="M34-104c15 22 15 50 0 80 4-1 9-2 12-4 14-26 14-52 2-74z" fill="${INK}" fill-opacity=".13" stroke="none"/>
        <path d="M-36-102C-10-113 28-113 54-102" fill="none" stroke="#6b4327" stroke-width="4.5"/>
        <path d="M6-120c10-8 18 2 30-4l-6 8 6 7c-12 5-20-5-30 1z" fill="${stripe}" stroke-width="1.6"/>
        <path d="M-55-28h21v18h-21zM-33-21h15v12h-15z" fill="#d9a566"/><path d="M-55-28l21 18M-34-28l-21 18" stroke-width="1.4"/>
        <path d="M48-11c-6-5-5-14-1-17v-4h11v4c4 3 5 12-1 17z" fill="#cb7344"/><path d="M26-9c-3-9 0-15 5-16l-2-4h8l-2 4c5 1 8 7 5 16z" fill="#f0dcae"/>
        <path d="M-9-22l11-12" stroke="#7a4632" stroke-width="4.5"/><path d="M-19-8l3-20h10l3 20z" fill="#315e68"/><circle cx="-11" cy="-33" r="5.5" fill="#7a4632"/><path d="M-17-35c0-5 2-8 6-8s6 3 6 8z" fill="#f0cf86"/><path d="M-22-35h22" stroke="#b98334" stroke-width="3.4"/>
        <path d="M-68-20C-62 8-46 26-20 26h48C52 26 68 4 78-30 64-18 48-11 32-10h-72c-12 0-22-4-28-10z" fill="#ad683c"/>
        <path d="M-64-8C-40 2 44 2 74-20l-4 10C44 8-40 9-61 0z" fill="#f3d08c" stroke="none"/>
        <path d="M-57 7C-30 14 40 14 61 1L40 26h-70z" fill="${INK}" fill-opacity=".25" stroke="none"/>
        ${dressed ? flags(-66, -20, 6, -119, 7, 6) + flags(6, -119, 78, -30, 5, 6) : ''}
      </g></g>
      <path d="M-90 18q15-11 30 0M-60 18q15-11 30 0M-30 18q15-11 30 0M0 18q15-11 30 0M30 18q15-11 30 0M60 18q15-11 30 0" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="2.6"/></g>`;
  }

  /* ---- The island -------------------------------------------------------------------- */

  /* 900 wide, standing on y = 0. Each of the five terrains has its place on the slopes, and the
   * haven stands on a headland of basalt columns: the board's hexagons, found in nature. */
  function island(id, P, huts, havenColor) {
    const [rockLit, rock, rockDark] = P.rock, [, leaf, leafDark, leafDeep] = P.leaf;
    const grassy = [P.column[0], P.column[1], P.column[3]];
    return `<g>
        <path d="M92-30l58-56 38-22 26-40 24-14 24 12 24-28 32-46 20-20 14 4 26 34 18 14 28-6 22 14 30 40 44 26 46 38 44 50z" fill="${rock}" stroke="${rock}" stroke-width="5"/>
        <path d="M338-244l-20 20-32 46-24 28 18 24 22-14 12-26 16-10 6-34zM238-162l-24 14-26 40-38 22-36 34 56-18 36-26 20-30zM424-198l-28 8-10 30 12 30 14-26z" fill="${rockLit}"/>
        <path d="M352-240l26 34 18 16-10 32-14 34-14-20 4-40-18-26zM238-162l24 12 18 24-8 34-22-18-4-26zM424-198l22 14 30 40 44 26 40 34-58-10-40-18-20-38z" fill="${rockDark}"/>
        <path d="M322-214l-14 24M306-180l-10 14M220-140l-12 18M436-176l14 24M370-190l4 26" fill="none" stroke="${INK}" stroke-opacity=".25" stroke-width="2.4"/>
      </g>
      ${foliage(22, -6, [[20, -34], [26, -18], [30, -12], [30, -12], [34, -12], [32, 0], [38, -8], [34, 4], [36, -6], [34, -4], [38, 4], [34, -8], [38, -2], [36, 2], [34, 4], [40, -2], [36, 8], [34, 6], [34, 12]], 0, leafDeep)}
      <path d="M30-8C50-58 100-82 160-88c60-16 130-14 190-16 70-18 130-16 190-2 70 12 120 32 160 54V0H30z" fill="${leafDark}"/>
      ${pasture(P.meadow, P.sand[1])}
      ${sheep(id, 206, -63, 1.1)}${sheep(id, 232, -82, .9)}${sheep(id, 254, -63, 1.1, 1)}${sheep(id, 345, -50, 1.1, 1)}
      ${terraces(P.grain)}
      <path d="M612-30l8-32 20-16 34-4 30 12 8 40z" fill="${P.clay[0]}"/><path d="M622-60l20-8 30-2 30 9M616-44l28-6h40l24 6" fill="none" stroke="${P.clay[1]}" stroke-width="5"/>
      ${foliage(40, -4, [[18, -18], [24, -18], [28, -8], [26, 4], [30, -8], [28, 10], [26, 4], [30, 8]], 0, leafDark, leaf)}
      ${foliage(322, -4, [[14, -16], [22, -12], [24, -2], [22, 8], [26, -4], [26, 8]], 0, leafDark, leaf)}
      ${foliage(572, -4, [[14, -14], [24, -12], [28, -6], [26, 4], [26, -4]], 0, leafDark, leaf)}
      <path d="M-16-3C4-22 56-32 130-32l570 2V4c-50 10-100 2-160 5-60 7-110 8-156-1-34-5-64-2-114 4-70 5-150 4-200-3C30 7-26 8-16-3z" fill="${P.sand[1]}"/>
      <path d="M0-6c22-14 66-19 130-19l560 1v20c-50 8-90 1-150 5-60 6-110 7-154-1-36-5-66-2-116 4-70 4-146 3-194-3C40-1-10 1 0-6z" fill="${P.sand[0]}"/>
      ${bush(652, -14, .8, P.leaf)}
      <path d="M350-6h34l30 36h-46z" fill="#b98a58"/><path d="M355 1h34M359 8h36M362 15h39M365 22h42M366 30h48M368 30v9M412 30v9M388-4v6" fill="none" stroke="#6b4327" stroke-width="2.4"/>
      ${palm(id, 842, -84, .62, 1)}
      ${hexTops([[704, -108], [732, -108], [760, -108], [788, -108], [816, -108], [690, -99], [718, -99], [746, -99], [774, -99], [802, -99], [830, -99]], P.column[3])}
      ${haven(742, -96, havenColor, P)}
      ${columns([[676, -72], [704, -90], [732, -90], [760, -90], [788, -90], [816, -90], [844, -74]], 0, grassy)}
      ${bush(692, -74, .95, P.leaf)}${bush(836, -80, .9, P.leaf)}
      ${columns([[662, -36], [690, -54], [718, -28], [774, -40], [830, -48], [858, -30]], 2, P.column)}
      ${columns([[676, -14], [704, -18], [746, -12], [788, -20], [816, -24], [844, -12], [872, -8]], 6, P.column)}
      <path d="M710-64l9 4M738-40l10 5M765-66l9-4M796-60l9 4M822-62l8-4M694-34l9-4" stroke="${INK}" stroke-opacity=".3" stroke-width="2"/>
      ${palm(id, 96, -8, 1.05)}${palm(id, 50, -4, .8)}${palm(id, 134, -14, .82, 1)}
      ${hut(id, 214, -10, 1, huts[1])}${hut(id, 272, -4, 1.14, huts[0])}${hut(id, 470, -6, 1.12, huts[2])}
      ${palm(id, 332, -12, .74)}${palm(id, 566, -6, .92, 1)}${palm(id, 606, -4, .7)}
      <path d="M-24 10C30 18 110 24 200 22c60-2 110-8 150-5M420 20c60 4 110-4 160-6 40-1 70 2 100 1M664 14c60 8 150 8 224 0" fill="none" stroke="${P.foam}" stroke-width="4.4"/>
      <path d="M40 30c40 4 90 5 130 3M470 33c40 2 90-2 130-4M720 30c40 3 80 3 120 0" fill="none" stroke="${P.foam}" stroke-opacity=".6" stroke-width="3"/>`;
  }

  /* ---- Water and sky -------------------------------------------------------------------- */

  /* Small curved wave crests, [x, y, width] each. */
  const crests = list => list.map(([x, y, w]) => `M${x} ${y}q${n1(w / 2)} ${n1(-w * .17)} ${w} 0-${n1(w / 2)} ${n1(-w * .08)}-${w} 0z`).join('');

  /* A swell right across the picture: a wavy top edge, filled down to `bottom`. */
  function swell(width, y, length, height, bottom, fill, shift) {
    let d = `M${-shift} ${y}`;
    for (let x = -shift; x < width; x += length) d += `q${n1(length * .3)} ${-height} ${n1(length * .55)} ${-n1(height * .2)}t${n1(length * .45)} ${n1(height * .2)}`;
    return `<path d="${d}V${bottom}H${-shift}z" fill="${fill}"/>`;
  }

  /* A firework around 0,0: streaks that droop a little, sparks at the tips, a bright core. */
  function burst(r, n, seed) {
    const rnd = random(seed);
    let rays = '', sparks = '', inner = '';
    for (let i = 0; i < n; i++) {
      const a = (i + rnd() * .5) / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), len = r * (.82 + rnd() * .2);
      const at = (k, drop) => `${Math.round(c * len * k)} ${Math.round(s * len * k + drop)}`;
      rays += `M${at(.42, 0)}Q${at(.72, 0)} ${at(.94, r * .06)}`;
      sparks += `M${at(1.08, r * .1)}h.1`;
      if (i % 2) inner += `M${at(.16, 0)}L${at(.32, 0)}`;
    }
    return `<path d="${rays}" stroke-width="2.3"/><path d="${sparks}" stroke-width="4.6"/><path d="${inner}" stroke="${CREAM}" stroke-width="3"/>`;
  }

  /* ---- Scenes ------------------------------------------------------------------------------ */

  function victory(color) {
    color = color || '#cf463f';
    const id = prefix(), P = DUSK, rnd = random(77);

    /* Paper lanterns on sagging lines from tree to tree and up to the lighthouse. */
    const paper = ['#f4b84f', '#e4694a', '#fff0c2', '#c98fc0', '#8ccbb4'];
    let hue = 0;
    const lanterns = (x1, y1, x2, y2, sag, n) => {
      let out = `<path d="M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}" fill="none" stroke="#3b2c3f"/>`;
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        out += `<use href="#${id}lantern" x="${n1(x1 + (x2 - x1) * t)}" y="${n1(y1 + (y2 - y1) * t + sag * 4 * t * (1 - t))}" color="${paper[hue++ % 5]}"/>`;
      }
      return out;
    };

    const firework = (kind, x, y, s, tint) => `<g transform="translate(${x} ${y})scale(${s})"><use href="#${id + kind}" class="sc-burst" stroke="${tint}"/></g>`;

    /* Sunbeams fan out from the setting sun and run off the picture. */
    const rays = [174, 153, 129, 105, 80, 54, 32, 15].map(deg => {
      const [x1, y1, x2, y2] = [deg - 4, deg + 4].flatMap(a => [Math.round(318 + Math.cos(a * Math.PI / 180) * 1100), Math.round(184 - Math.sin(a * Math.PI / 180) * 1100)]);
      return `M318 184L${x1} ${y1} ${x2} ${y2}z`;
    }).join('');

    let confetti = '';
    ['#ffe08a', CREAM, '#ff9c7a', '#bfeadd', color].forEach((tint, g) => {
      let d = '';
      for (let i = 0; i < 9; i++) {
        const a = rnd() * 3, k = 2.2 + rnd() * 2, c = n1(Math.cos(a) * k), s = n1(Math.sin(a) * k);
        d += `M${Math.round(rnd() * 1000)} ${Math.round(rnd() * rnd() * 220 + 14)}l${n1(c * 1.7)} ${n1(s * 1.7)} ${-s} ${c} ${n1(-c * 1.7)} ${n1(-s * 1.7)}z`;
      }
      confetti += `<path class="sc-confetti" style="--i:${g}" d="${d}" fill="${tint}"/>`;
    });

    /* Revellers on the beach, [x, y] each: the winner's people, and one guest from every rival. */
    const fans = [[414, 222], [427, 219], [538, 223], [562, 222], [634, 220]], guests = [[402, 220], [550, 220], [573, 220], [623, 222], [440, 221], [585, 223]];
    const rivals = IT.SEATS.map(s => s.color).filter(c => c !== color);
    const all = fans.concat(guests), coats = list => list.map(([x, y]) => `M${x} ${y - 8}l3 8h-6z`).join('');

    return frame(1000, 300, `<defs>
        ${gradient(id + 'sky', [[0, '#274f66'], [.26, '#6b5f88'], [.5, '#c8746c'], [.68, '#f2a667'], [.84, '#ffd68b'], [1, '#fff1c9']])}
        ${gradient(id + 'sea', [[0, '#f9d092'], [.1, '#dda07f'], [.26, '#7d8f95'], [.45, '#3f7a84'], [1, '#244e55']])}
        ${gradient(id + 'beam', [[0, '#fff3b8', .8], [1, '#fff3b8', 0]], 'x1="1" x2="0"')}
        <radialGradient id="${id}glow"><stop offset="0" stop-color="#fff3c4" stop-opacity=".95"/><stop offset=".4" stop-color="#ffd87a" stop-opacity=".45"/><stop offset="1" stop-color="#ffc35c" stop-opacity="0"/></radialGradient>
        ${palmDefs(id, P)}${sheepDefs(id, P.wool)}${hutDefs(id, P)}${boatDefs(id)}
        <g id="${id}big" fill="none">${burst(60, 20, 11)}</g>
        <g id="${id}small" fill="none">${burst(36, 13, 29)}</g>
        <g id="${id}lantern"><circle cy="8" r="15" fill="url(#${id}glow)"/>
          <path d="M-4.5 2.5C-8 6-8 11-4.5 14.5h9C8 11 8 6 4.5 2.5z" fill="currentColor" stroke="#5a3340" stroke-width=".9"/>
          <path d="M-1.5 2.5c-2 4-2 8 0 12M1.5 2.5c2 4 2 8 0 12" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width=".8"/>
          <path d="M0-.5v3M-2.5 2.5h5M-2.5 14.5h5M0 15v4" stroke="#5a3340" stroke-width="1.3"/></g>
      </defs>
      <path d="M0 0h1000v206H0z" fill="url(#${id}sky)"/>
      <g fill="#ffc27d"><path d="${rays}" opacity=".16"/>
        <circle cx="318" cy="184" r="98" opacity=".22"/><circle cx="318" cy="184" r="70" opacity=".4"/><circle cx="318" cy="184" r="48" fill="#fff4cf"/></g>
      <g fill="#8c5f83" opacity=".55"><path d="M-10 116c12-9 30-11 42-5 12-12 40-13 54-2 14-8 36-6 46 3 20-3 42 0 54 7-60 6-140 4-196-3zM650 132c12-9 30-10 42-4 12-11 38-11 52-1 16-6 34-4 46 5-44 5-98 5-140 0zM884 106c12-10 32-11 44-4 14-10 42-10 58 1l14 3v9c-40 2-82-2-116-9z"/></g>
      <g fill="#ffe0aa" opacity=".8"><path d="M30 158c10-7 24-8 34-4 10-10 32-11 44-2 12-6 30-5 40 2 14-3 32-1 42 5-46 5-116 4-160-1zM806 146c12-8 28-9 38-4 10-11 36-12 50-2 14-6 32-5 42 3 20-3 44 0 64 5v6c-60 5-140 2-194-8zM416 150c12-7 28-8 38-3 10-8 30-8 42 0 14-4 32-2 42 4-36 4-86 4-122-1z"/></g>
      ${firework('big', 150, 92, 1, '#ffe59a')}${firework('small', 606, 62, 1.15, '#ffb591')}${firework('big', 906, 92, .88, '#cdebdf')}
      ${firework('small', 430, 50, .7, '#ecccf3')}${firework('small', 46, 56, .6, '#ffb591')}${firework('small', 968, 166, .5, '#ffe59a')}
      <path d="M0 203c30-11 66-13 92-4 30-10 60-8 84 4zM846 203c30-15 70-15 96-4 20-7 40-6 58 0v6H846z" fill="#8d6480"/>
      <path d="M0 201h1000v99H0z" fill="url(#${id}sea)"/>
      <path d="M262 206h112M250 212h70M232 219h66M270 219h26M262 227h60M288 235h44M268 244h40M292 254h26M280 264h20" stroke="#ffe9ae" stroke-opacity=".9" stroke-width="3.4"/>
      ${swell(1000, 250, 190, 7, 300, '#2c626c', 60)}${swell(1000, 274, 240, 8, 300, '#244e55', 150)}
      <path d="${crests([[16, 216, 30], [92, 224, 40], [40, 240, 44], [452, 240, 30], [560, 244, 46], [862, 226, 40], [936, 236, 34], [776, 246, 44]])}" fill="#ffe3b3" opacity=".75"/>
      <path d="${crests([[150, 262, 50], [372, 262, 60], [520, 266, 36], [640, 262, 56], [866, 258, 60], [60, 284, 60], [300, 288, 56], [470, 286, 60], [700, 284, 70], [900, 288, 50]])}" fill="#8fc0bf" opacity=".7"/>
      <g fill="url(#${id}beam)"><path d="M761 82L486 30v44z"/><path d="M761 82L486 30v44z" transform="matrix(-1 0 0 1 1522 0)"/></g>
      <path d="M312 230c90 14 440 16 536 0l-40 12c-90 8-400 8-470 0z" fill="#274f58" opacity=".4"/>
      <circle cx="761" cy="83" r="44" fill="url(#${id}glow)" class="sc-glow"/>
      <g transform="translate(316 222)scale(.6)">${island(id, P, [color, CREAM, color], color)}</g>
      <circle cx="761" cy="83" r="13" fill="url(#${id}glow)"/>
      ${lanterns(354, 142, 501, 162, 12, 6)}${lanterns(501, 162, 672, 152, 14, 7)}${lanterns(672, 152, 749, 92, 11, 4)}
      <g stroke-width="2"><path d="${all.map(([x, y]) => `M${x - 6} ${y - 14}l6 8 6-8`).join('')}" stroke="#7a4632" stroke-width="1.7" fill="none"/>
        <path d="${coats(fans)}" fill="${color}" stroke="${color}"/>${guests.map((at, i) => `<path d="${coats([at])}" fill="${rivals[i]}" stroke="${rivals[i]}"/>`).join('')}
        <path d="${all.map(([x, y]) => `M${x} ${y - 11}h.1`).join('')}" stroke="#7a4632" stroke-width="5.4"/></g>
      <path d="M902 203l2-20 12 19zM900 204h18l-4 4h-11zM66 202l1-15 9 14zM64 203h14l-3 3h-9z" fill="${CREAM}" stroke="${INK}" stroke-width=".8"/>
      ${boat(id, 242, 240, .84, color, true)}
      ${confetti}`);
  }

  function menu() {
    const id = prefix(), P = DAY, [you, mako, tansy, , briar, finch, lark] = IT.SEATS.map(s => s.color);
    const cloud = (x, y, s, flip) => `<use href="#${id}cloud" transform="translate(${x} ${y})scale(${flip ? -s : s} ${s})"/>`;
    const gull = (x, y, s) => `<path transform="translate(${x} ${y})scale(${s})" d="M-22-2C-14-12-5-9 0 0 6-10 15-12 23-3 14-7 7-3 1 6-5-2-13-6-22-2z"/>`;
    /* A swell with a light edge along its crest. */
    const wave = (y, length, height, shift, tone, edge) => swell(1600, y - 5, length, height, y + 24, edge, shift) + swell(1600, y, length, height, 1000, tone, shift);

    return frame(1600, 1000, `<defs>
        ${gradient(id + 'sky', [[0, '#86d0e6'], [.5, '#c4ebee'], [.82, '#f1f6e0'], [1, '#fff0cd']])}
        ${gradient(id + 'sea', [[0, '#bdeae4'], [.2, '#7fcddb'], [.5, '#58b2cd'], [1, '#2e82a2']])}
        ${palmDefs(id, P)}${sheepDefs(id, P.wool)}${hutDefs(id, P)}${boatDefs(id)}
        <g id="${id}cloud"><path d="M-148 32c-24-4-28-36 0-42-2-28 34-42 58-26 12-36 68-44 90-10 24-16 58-4 60 22 28-8 54 10 52 32 22 2 24 20 6 24q-136 8-266-1z" fill="#fffdf4"/>
          <path d="M-150 36c-16-3-24-16-20-30 12 14 36 16 50 4 18 16 50 14 62-4 20 18 56 16 72-2 16 14 42 12 54-4 14 12 30 12 42 4 26 2 32 28 10 31q-136 8-270 1z" fill="#cfe9ee"/></g>
      </defs>
      <path d="M0 0h1600v640H0z" fill="url(#${id}sky)"/>
      <g fill="#fffbe2"><circle cx="292" cy="196" r="128" opacity=".3"/><circle cx="292" cy="196" r="92" opacity=".45"/><circle cx="292" cy="196" r="58"/></g>
      ${cloud(196, 292, 1.05)}${cloud(1404, 214, 1.25, 1)}${cloud(560, 430, .6, 1)}${cloud(40, 470, .7)}${cloud(1560, 470, .8)}
      <path d="M0 616V590c60-26 130-26 190-8 44-22 120-18 170 34zM1214 616c40-34 110-46 170-22 60-28 150-26 216-4v26z" fill="#a5d3d0"/>
      <path d="M0 612h1600v388H0z" fill="url(#${id}sea)"/>
      <path d="M140 700c60-34 200-30 300-44h760c90 8 190 10 226 34 20 20-70 22-110 32-60 14-130 4-200 16-90 14-170 2-260 12-110 10-190-4-300-2-90 2-130-14-220-14-80-2-230-8-196-34z" fill="#a5e4de" opacity=".7"/><path d="M220 704c60-22 160-28 250-40h700c70 8 130 12 156 28 4 16-80 16-130 26-70 10-130 2-210 12-90 8-170-2-260 2-110 4-180-10-290-8-80 0-240 2-216-20z" fill="#c9f2e3" opacity=".7"/>
      <path d="${crests([[60, 650, 70], [210, 640, 46], [1330, 646, 60], [1480, 660, 70], [1400, 712, 90], [70, 716, 90], [700, 742, 70], [980, 738, 90]])}" fill="#fff" opacity=".75"/>
      <g transform="translate(1428 660)scale(.42)">${boat(id, 0, 0, 1, mako)}</g>
      ${boat(id, 176, 664, .3, finch)}${boat(id, 92, 690, .4, lark)}${boat(id, 1322, 640, .24, briar)}
      <g transform="translate(306 682)scale(1.08)">${island(id, P, [you, mako, tansy], you)}</g>
      ${wave(776, 320, 12, 90, '#4aa5c4', '#93d3de')}
      <g class="sc-near"><path d="M256 816q-60 8-120 2M268 832q-40 6-84 4" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="4"/>
        ${boat(id, 420, 806, 1.36, '#a9591f')}</g>
      ${wave(868, 400, 14, 260, '#3a93b4', '#7cc3d4')}${wave(944, 360, 12, 40, '#2e82a2', '#62b0c6')}
      <path d="${crests([[640, 812, 90], [900, 826, 110], [1180, 806, 90], [1400, 824, 110], [40, 812, 70], [120, 906, 120], [520, 912, 110], [860, 898, 120], [1260, 908, 130], [300, 976, 120], [720, 972, 140], [1080, 980, 110], [1440, 970, 130]])}" fill="#d8f3f4" opacity=".7"/>
      <g fill="#4a6062">${gull(640, 352, 1)}${gull(706, 388, .7)}${gull(1010, 330, .8)}${gull(980, 470, .55)}</g>`);
  }

  /* The harbour in front of an online room. Every seat has a berth: a boat in its colour once
   * somebody sits there, or a buoy. The page says which of the two to show, see Part E of the
   * stylesheet. The middle of the picture stays in view when a phone crops its sides. */
  function harbor() {
    const id = prefix(), P = DAY;
    const buoy = color => `<g stroke="${INK}" stroke-width="1.8"><path d="M-9 6l5-22h8l5 22z" fill="${color}"/><path d="M-6.500-5h13l-1.500-6h-10z" fill="${isLight(color) ? '#e5b85f' : CREAM}" stroke="none"/>
      <path d="M0-16v-7" stroke-width="2.4"/><circle cy="-25" r="3" fill="${P.lamp}"/></g><path d="M-19 8q9.500-7 19 0t19 0" fill="none" stroke="#fff" stroke-width="2.4"/>`;
    const berth = ({ color }, i) => {
      const x = 222 + i * 117, y = 190 + (i % 2) * 17;
      return `<g class="berth buoy-${i}"><g transform="translate(${x} ${y})">${buoy(color)}</g></g>
        <g class="berth boat-${i}">${boat(id, x, y, .5, color)}</g>`;
    };
    const post = (x, y) => `<path d="M${x - 5} ${y + 46}v-52h10v52z" fill="#8a5a36"/><path d="M${x + 1} ${y + 46}v-52h4v52z" fill="#6b4327" stroke="none"/><path d="M${x - 6} ${y - 6}h12" stroke-width="4"/>`;

    return frame(1000, 260, `<defs>
        ${gradient(id + 'sky', [[0, '#8fd0e2'], [.45, '#c9eaea'], [.8, '#fdf0d2'], [1, '#ffdfae']])}
        ${gradient(id + 'sea', [[0, '#d9eede'], [.12, '#a4dcdc'], [.45, '#5fb4cc'], [1, '#3584a5']])}
        ${palmDefs(id, P)}${sheepDefs(id, P.wool)}${hutDefs(id, P)}${boatDefs(id)}
      </defs>
      <path d="M0 0h1000v160H0z" fill="url(#${id}sky)"/>
      <g fill="#fff6cf"><circle cx="196" cy="140" r="74" opacity=".35"/><circle cx="196" cy="140" r="50" opacity=".55"/><circle cx="196" cy="140" r="30" fill="#fffbe6"/></g>
      <g fill="#fffdf4" opacity=".9"><path d="M30 62c14-9 30-10 42-4 14-14 42-14 54 0 16-6 34-2 42 8-44 5-100 4-138-4zM838 44c14-9 32-10 44-3 14-14 44-13 56 2 14-5 30-2 38 7-44 5-98 4-138-6zM610 84c9-6 20-7 29-2 9-9 29-9 37 1 10-4 21-2 27 4-30 4-64 3-93-3z"/></g>
      <path d="M0 150c40-20 92-26 146-16 30-14 74-16 112 0 24-4 52 0 70 16zM566 150c26-14 60-18 96-10 34-22 92-30 142-12 52-14 130-16 196 6v16z" fill="#9fcfcb"/>
      <path d="M0 148h1000v112H0z" fill="url(#${id}sea)"/>
      <path d="M148 158h96M166 166h60M138 174h72M172 183h44" stroke="#fff3c9" stroke-width="3" stroke-opacity=".9"/>
      <g transform="translate(742 158)scale(.3)">${island(id, P, IT.SEATS.slice(1).map(s => s.color), IT.SEATS[0].color)}</g>
      <path d="${crests([[40, 176, 40], [340, 168, 34], [470, 172, 44], [620, 168, 36], [690, 180, 40], [940, 190, 40], [20, 214, 50]])}" fill="#fff" opacity=".7"/>
      ${IT.SEATS.map(berth).join('')}
      ${swell(1000, 236, 180, 7, 260, '#8ccbdc', 50)}${swell(1000, 239, 180, 7, 260, '#2f7d9f', 50)}
      <path d="${crests([[300, 222, 44], [452, 226, 50], [640, 224, 48], [860, 222, 50], [180, 250, 60], [400, 252, 50], [560, 250, 60], [760, 252, 60], [930, 250, 40]])}" fill="#d8f3f4" opacity=".75"/>
      <g stroke="${INK}" stroke-width="1.8">${post(34, 206)}${post(112, 210)}<path d="M-10 212h158l10 12h-168z" fill="#c69563"/><path d="M-10 224h168v9h-168z" fill="#8a5a36"/>
        <path d="M14 213l3 11M44 213l4 11M74 213l5 11M104 213l6 11M132 213l8 11" stroke-width="1.2"/>${post(70, 222)}${post(146, 224)}</g>
      <g fill="#4a6062"><path transform="translate(750 66)scale(.5)" d="M-22-2C-14-12-5-9 0 0 6-10 15-12 23-3 14-7 7-3 1 6-5-2-13-6-22-2z"/><path transform="translate(896 92)scale(.42)" d="M-22-2C-14-12-5-9 0 0 6-10 15-12 23-3 14-7 7-3 1 6-5-2-13-6-22-2z"/></g>`);
  }

  /* A nautilus-shell cup on a gold medallion with a rope rim. The ribbon takes the winner's
   * colour. The shell is a true logarithmic spiral. */
  function trophy(color) {
    color = color || '#cf463f';
    const id = prefix(), GOLD = '#a66f26', BROWN = '#6b4327';
    const polar = (cx, cy, r, a) => `${n1(cx + r * Math.cos(a))} ${n1(cy + r * Math.sin(a))}`;

    let rope = '', rays = '';
    for (let i = 0; i < 40; i++) {
      const a = i / 40 * Math.PI * 2;
      rope += `M${polar(100, 100, 80, a)}L${polar(100, 100, 89, a + .1)}`;
      if (i % 4 === 0) rays += `M100 100L${polar(100, 100, 72, a)} ${polar(100, 100, 72, a + .16)}z`;
    }

    /* Growth angle 0 is the lip at the mouth of the shell; larger angles wind inwards. */
    const radius = a => 56 * Math.exp(-.19 * a), at = (a, k) => polar(88, 88, radius(a) * (k || 1), a);
    const spiral = (from, to, k) => {
      let d = '';
      for (let i = 0, n = Math.ceil(Math.abs(to - from) / .2); i <= n; i++) d += (d ? 'L' : 'M') + at(from + (to - from) * i / n, k);
      return d;
    };
    let stripes = '';
    for (let i = 0; i < 9; i++) {
      const a = 1.75 + i * .46;
      stripes += `M${at(a, .98)}L${at(a + .2, .98)}Q${at(a + .34, .76)} ${at(a + .5, .6)}Q${at(a + .18, .78)} ${at(a, .98)}z`;
    }
    return tidy(`<svg viewBox="0 0 200 228" aria-hidden="true" focusable="false"><defs>
        <radialGradient id="${id}gold" cx=".4" cy=".32" r=".8"><stop offset="0" stop-color="#fff0bd"/><stop offset=".5" stop-color="#eec266"/><stop offset="1" stop-color="#c98f38"/></radialGradient>
        <linearGradient id="${id}cup"><stop offset="0" stop-color="#fff1b9"/><stop offset=".45" stop-color="#e3aa45"/><stop offset="1" stop-color="#a66f26"/></linearGradient>
      </defs><g stroke-linecap="round" stroke-linejoin="round">
      <g stroke="${INK}" stroke-width="2"><path d="M62 158L40 222l22-10 14 16 24-66zM138 158l22 64-22-10-14 16-24-66z" fill="${color}"/>
        <path d="M64 166l-18 49M87 172l-13 40M136 166l18 49M113 172l13 40" stroke="#f3cf7c" stroke-width="3.4"/>
        <path d="M62 158l-5 15 40 14 3-25zM138 158l5 15-40 14-3-25z" fill="${INK}" fill-opacity=".3" stroke="none"/></g>
      <circle cx="100" cy="100" r="92" fill="${GOLD}" stroke="${BROWN}" stroke-width="2"/>
      <path d="${rope}" stroke="#f6d78a" stroke-width="7"/>
      <circle cx="100" cy="100" r="76" fill="url(#${id}gold)" stroke="${GOLD}" stroke-width="3"/>
      <path d="${rays}" fill="#fff" opacity=".28"/><circle cx="100" cy="100" r="70" fill="none" stroke="${GOLD}" stroke-opacity=".55" stroke-width="1.5"/>
      <g stroke="${BROWN}" stroke-width="2.2" transform="translate(100 99)scale(1.16)translate(-103-113)">
        <path d="M70 158c0-7 12-9 20-11 5-6 4-12 1-18h22c-3 6-4 12 1 18 8 2 20 4 20 11v5H70z" fill="url(#${id}cup)"/><path d="M78 155c14-4 34-4 48 0" fill="none" stroke-width="1.4"/>
        <path d="${spiral(0, 6.3)}L${at(0)}z" fill="#fff7e2"/>
        <path d="${stripes}" fill="#c8703f" stroke="none"/>
        <path d="${spiral(0, 13)}" fill="none"/>
        <path d="${spiral(0, 1.55)}${spiral(1.55, 0, .82).replace('M', 'L')}z" fill="url(#${id}cup)"/>
        <path d="${spiral(2.9, 4.1, .88)}" fill="none" stroke="#fff" stroke-width="3.4"/>
        <ellipse cx="124" cy="87" rx="21" ry="6" fill="url(#${id}cup)"/><ellipse cx="124" cy="87" rx="15" ry="3" fill="${BROWN}" stroke="none"/>
      </g></g></svg>`);
  }

  IT.Scenes = { victory, menu, harbor, trophy };
})(globalThis.IT = globalThis.IT || {});
