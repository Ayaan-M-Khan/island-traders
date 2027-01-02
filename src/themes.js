/* themes.js: how the island looks, and which colour each player has.
 *
 * A theme is a handful of colours. styles.css takes its sea from variables on the page, and boardArt.js and
 * preview.js send what they have drawn through tint(), which moves every colour of a terrain as far as its ground has
 * moved. So all themes share the same drawings, and black lines and white fleece stay what they are.
 *
 * The colours of the players are a list of names from IT.COLORS, one for each of the seven seats. It is a setting of
 * the game (settings.colors, null for the usual ones), so a room can send it. apply() writes them into IT.SEATS, where
 * everything that draws looks them up. Each seat also has a mark of its own, which stays when its colour changes:
 * nobody has to tell two players apart by colour alone.
 *
 * 1 the themes   2 mixing colours   3 colours and marks of the players   4 putting it on
 */
(function (IT) {
  'use strict';

  /* ---- 1. The themes ------------------------------------------------------------------------------ */

  /* `ground` is the middle of each terrain, the same as GROUND in boardArt.js for the classic one. `sea` goes from one corner
   * of the map to the other, with a glow round the island. `haze` lies behind the words on the water. tests/colors.test.js checks that all of them can be told apart. */
  const THEMES = {
    classic: { name: 'Classic', hint: 'A bright day in the tropics',
      ground: { timber: '#6eaa68', grain: '#e5b85f', clay: '#c8703f', ore: '#8c8b94', sheep: '#d8ee90', barrens: '#d8cda4', sand: '#edd9a6' } },
    ember: { name: 'Ember Dusk', hint: 'The last light over a warm, dark shore',
      ground: { timber: '#409b8d', grain: '#efa435', clay: '#cf6974', ore: '#8a84b4', sheep: '#dae07b', barrens: '#dbb8ac', sand: '#c99f88' },
      sea: ['#d3a9c4', '#9a86b6', '#6a629f', 'rgba(255, 205, 190, .42)'], haze: '#c6a0c3', words: '#1d1638' },
    frost: { name: 'Frost Bay', hint: 'Pale ice, cold water, clear air',
      ground: { timber: '#4c9d88', grain: '#e9c46a', clay: '#c97a69', ore: '#8b9ac4', sheep: '#b8f0a5', barrens: '#e1dfef', sand: '#e6eef2' },
      sea: ['#c9ebf4', '#98cbe0', '#6aa9ca', 'rgba(245, 253, 255, .5)'], haze: '#bfe4ef', words: '#12333a' },
    moon: { name: 'Moonlight', hint: 'A quiet night with silver on the water',
      ground: { timber: '#4c9678', grain: '#cfa653', clay: '#c0705a', ore: '#7f86ab', sheep: '#abd08c', barrens: '#b9b2a6', sand: '#b3b0a4' },
      sea: ['#4f74a6', '#345684', '#1e3559', 'rgba(170, 200, 235, .3)'], haze: '#3f6292', words: '#f6f3e4' }
  };

  let theme = 'classic';

  /* ---- 2. Mixing colours ---------------------------------------------------------------------------- */

  /* OKLab: lightness, and two axes of colour. Equal steps look equally large. */
  const times = (m, v) => [0, 3, 6].map(i => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
  const clamp = v => Math.min(1, Math.max(0, v));
  function lab(hex) {
    const light = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
    return times([.2104543, .793618, -.0040720, 1.9779985, -2.4285922, .4505937, .0259040, .7827718, -.8086758],
      times([.4122215, .5363325, .0514460, .2119035, .6806995, .1073970, .0883025, .2817188, .6299787], light).map(Math.cbrt));
  }
  function hex(color) {
    const cones = times([1, .3963378, .2158038, 1, -.1055613, -.0638542, 1, -.0894842, -1.2914855], color).map(v => v ** 3);
    return '#' + times([4.0767417, -3.3077116, .2309699, -1.2684380, 2.6097574, -.3413194, -.0041961, -.7034186, 1.7076147], cones)
      .map(clamp).map(v => (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055))
      .map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
  }

  /* All colours in this markup as they are in the theme. `part` is a terrain, or 'sand'. Black and white do not
   * move at all, and the closer a colour is to them the less it does. */
  const mixed = new Map();
  function tint(part, markup, name = theme) {
    const to = THEMES[name].ground[part];
    if (name === 'classic' || !to) return markup;
    return markup.replace(/#[0-9a-f]{6}\b/g, old => {
      const key = name + part + old;
      if (!mixed.has(key)) {
        const from = lab(THEMES.classic.ground[part]), aim = lab(to), now = lab(old);
        const far = clamp((now[0] > from[0] ? now[0] - from[0] : from[0] - now[0]) / (now[0] > from[0] ? 1 - from[0] : from[0]));
        mixed.set(key, hex(now.map((v, i) => v + (aim[i] - from[i]) * (1 - far * far))));
      }
      return mixed.get(key);
    });
  }

  /* ---- 3. The players ---------------------------------------------------------------------------------- */

  const USUAL = IT.SEATS.map(s => s.colorName);
  const colorOf = name => IT.COLORS.find(c => c.name === name);
  /* One known colour for each seat, and no two alike. Anything else is refused as a whole. */
  const validColors = list => Array.isArray(list) && list.length === USUAL.length && new Set(list).size === list.length && list.every(name => typeof name === 'string' && !!colorOf(name));
  const colorsOf = list => (validColors(list) ? list : USUAL);
  /* This seat takes a colour. Whoever had it gets the old one in exchange, so there are never two alike. */
  function choose(list, seat, name) {
    const next = [...colorsOf(list)], other = next.indexOf(name);
    if (!colorOf(name) || !next[seat]) return next;
    if (other >= 0) next[other] = next[seat];
    next[seat] = name;
    return next;
  }

  /* One shape per seat, about ten units wide, around (0, 0). */
  const MARKS = [
    ['dot', 'M-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0z'],
    ['square', 'M-3.6-3.6h7.2v7.2h-7.2z'],
    ['triangle', 'M0-4.6L4.7 3.6H-4.7z'],
    ['cross', 'M-1.5-4.5h3v3h3v3h-3v3h-3v-3h-3v-3h3z'],
    ['diamond', 'M0-5.2L3.7 0L0 5.2L-3.7 0z'],
    ['star', 'M0-5.2L1.5-1.8L5.1-1.6L2.3.8L3.3 4.4L0 2.4L-3.3 4.4L-2.3.8L-5.1-1.6L-1.5-1.8z'],
    ['stripes', 'M-4.2-4.2h8.4v3h-8.4zM-4.2 1.2h8.4v3h-8.4z']
  ];
  const mark = (seat, fill) => `<path d="${MARKS[seat][1]}" fill="${fill}"/>`;
  const markName = seat => MARKS[seat][0];

  /* The mark on a piece on the board: a disc at its foot, or on the planks of a road, which has turned. */
  function sign(art, seat, kind) {
    const { ink, color } = IT.SEATS[seat], turn = (/rotate\((-?[\d.]+)\)/.exec(art) || [0, 0])[1];
    const at = { road: `rotate(${-turn})scale(.78)`, outpost: 'translate(8.5 7.5)scale(.95)', haven: 'translate(12.5 8.5)scale(1.1)' }[kind];
    return art.replace(/<\/g><\/g>$/, `<g transform="${at}"><g class="seat-sign"><circle r="6.6" fill="${color}" stroke="${ink}" stroke-width="1.3"/>${mark(seat, ink)}</g></g></g></g>`);
  }

  /* The crests of the players are drawn in many places, all with --pc as their colour. No two players share one, so
   * a rule for each colour puts the right mark on all of them. */
  const badge = seat => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 16 16"><circle r="7.2" fill="${IT.SEATS[seat].color}" stroke="${IT.SEATS[seat].ink === '#ffffff' ? '#fffdf7' : '#213c3d'}" stroke-width="1.2"/>${mark(seat, IT.SEATS[seat].ink)}</svg>`)}")`;
  const rules = () => IT.SEATS.map(({ color }, seat) => `:is(.seat, .plaque, .signed)[style*="${color}"] { --badge: ${badge(seat)}; }`).join('\n');

  /* ---- 4. Putting it on ------------------------------------------------------------------------------------ */

  /* The look that somebody has chosen for this screen, and the colours of the game on it. Returns true if the board
   * has to be drawn again. */
  let worn = '';
  function apply(look, colors) {
    const names = colorsOf(colors), next = THEMES[look.theme] ? look.theme : 'classic';
    names.forEach((name, seat) => { const { color, ink } = colorOf(name); Object.assign(IT.SEATS[seat], { color, ink, colorName: name }); });
    theme = next;
    for (const r of IT.RESOURCES) IT.RES_INFO[r].color = tint(r, CARDS[r]);
    if (typeof document !== 'undefined') dress(look);
    const was = worn;
    worn = [theme, ...names].join();
    return was !== '' && was !== worn;
  }
  const CARDS = Object.fromEntries(IT.RESOURCES.map(r => [r, IT.RES_INFO[r].color]));

  function dress(look) {
    const page = document.documentElement, { sea, haze, words } = THEMES[theme];
    const [hi, mid, lo, glow] = sea || [];
    const vars = { '--ocean-hi': hi, '--ocean-mid': mid, '--ocean-lo': lo, '--glow': glow, '--haze': haze, '--haze-words': words };
    for (const key in vars) if (vars[key]) page.style.setProperty(key, vars[key]); else page.style.removeProperty(key);
    page.dataset.theme = theme;
    page.classList.toggle('high-contrast', !!look.contrast);
    page.classList.toggle('big-labels', !!look.bigLabels);
    let sheet = document.getElementById('seat-marks');
    if (!sheet) { sheet = document.createElement('style'); sheet.id = 'seat-marks'; document.head.append(sheet); }
    if (sheet.textContent !== rules()) sheet.textContent = rules();
  }

  IT.Themes = { THEMES, tint, validColors, colorsOf, choose, mark, markName, sign, apply, now: () => theme };
})(globalThis.IT = globalThis.IT || {});
