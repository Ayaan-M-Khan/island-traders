/* colors.test.js: can seven players be told apart, on every ground and with every kind of colour vision?
 *
 *   node --test tests/colors.test.js
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const outer = globalThis.IT;
const IT = globalThis.IT = require('./load.js').load();
for (const name of ['icons', 'boardArt', 'scenes', 'preview']) vm.runInThisContext(fs.readFileSync(path.join(SRC, name + '.js'), 'utf8'), { filename: name + '.js' });
globalThis.IT = outer;
/* What is drawn asks for the game while it is drawn. */
const drawn = draw => { const was = globalThis.IT; globalThis.IT = IT; try { return draw(); } finally { globalThis.IT = was; } };

/* A colour in OKLab, where distance is how different two colours look, as seen with each kind of
 * colour vision (Machado, Oliveira and Fernandes, 2009). */
const VISION = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  deuteranopia: [.367322, .860646, -.227968, .280085, .672501, .047413, -.01182, .04294, .968881],
  tritanopia: [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .3039]
};
const times = (m, v) => [0, 3, 6].map(i => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
const light = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255).map(v => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4));
function seen(color, vision) {
  const cones = times([.41222, .53633, .05145, .2119, .6807, .1074, .0883, .28172, .62998], times(VISION[vision], light(color)).map(v => Math.min(1, Math.max(0, v))));
  return times([.21045, .79362, -.00407, 1.978, -2.42859, .45059, .0259, .78277, -.80868], cones.map(Math.cbrt));
}
const apart = (a, b, vision) => Math.hypot(...seen(a, vision).map((v, i) => v - seen(b, vision)[i]));
const bright = color => light(color).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], .05);
const contrast = (a, b) => Math.max(bright(a), bright(b)) / Math.min(bright(a), bright(b));

test('seven players have seven colours that nobody mixes up', () => {
  assert.equal(IT.SEATS.length, 7);
  assert.equal(new Set(IT.SEATS.map(s => s.colorName)).size, 7);
  for (const vision in VISION) {
    for (const [i, a] of IT.SEATS.entries()) for (const b of IT.SEATS.slice(i + 1)) {
      const d = apart(a.color, b.color, vision);
      assert.ok(d > .12, `${a.colorName} and ${b.colorName}, ${vision}: ${d.toFixed(3)}`);
    }
  }
});

test('letters can be read on every colour', () => {
  for (const { color, ink, colorName } of IT.SEATS) assert.ok(contrast(color, ink) > 4.4, `${colorName}: ${contrast(color, ink).toFixed(2)}`);
});

test('every piece shows on every ground: by its colour, and by a light and a dark edge around it', () => {
  const { BoardArt } = IT, grounds = [...BoardArt.defs().matchAll(/id="ba-g-(timber|grain|clay|ore|sheep|barrens)".*?offset="0.5" stop-color="(#\w{6})"/g)].map(m => [m[1], m[2]]);
  assert.equal(grounds.length, 6);
  for (const { color, colorName } of IT.SEATS) {
    for (const [terrain, ground] of grounds) assert.ok(apart(color, ground, 'usual') > .07, `${colorName} on ${terrain}: ${apart(color, ground, 'usual').toFixed(3)}`);
    for (const [name, art] of [['road', BoardArt.road(IT.Board.topo.edges[0], color)], ['outpost', BoardArt.outpost(0, 0, color)], ['haven', BoardArt.haven(0, 0, color)]]) {
      const [casing] = art.match(/fill="#fff6dd"/) || [], lines = [...art.matchAll(/(?:stroke|fill)="(#\w{6})"/g)].map(m => m[1]);
      assert.ok(casing, `a light edge around the ${colorName} ${name}`);
      assert.ok(lines.some(line => contrast(line, '#fff6dd') > 10), `and a dark one inside it`);
    }
  }
});

test('every scene has a place for seven players, and every picture all its parts', () => {
  const scenes = { menu: [], harbor: [], victory: [], trophy: [] };
  drawn(() => { for (const name in scenes) for (const { color } of IT.SEATS) scenes[name].push(IT.Scenes[name](color)); });
  for (const name in scenes) for (const svg of scenes[name]) {
    assert.doesNotMatch(svg, /undefined|NaN/, name);
    for (const [, id] of svg.matchAll(/(?:href="#|url\(#)([\w-]+)/g)) assert.ok(svg.includes(`id="${id}"`), `${name} needs ${id}`);
  }
  for (let i = 0; i < 7; i++) for (const what of ['boat', 'buoy']) {
    assert.match(scenes.harbor[0], new RegExp(`class="berth ${what}-${i}"`));
  }
  for (const svg of scenes.victory) for (const { color } of IT.SEATS) assert.ok(svg.includes(`fill="${color}"`), 'everybody is at the party');
});

test('the preview draws every size with its numbers, ports and wrecks, and stays small', () => {
  for (let tiles = 19; tiles <= 91; tiles++) {
    const board = drawn(() => IT.Board.generate({ ...IT.DEFAULT_SETTINGS, map: 'custom', tiles, apart: false, fair: false }, tiles)), { coast } = IT.Board.topoFor(tiles);
    board.ports = [{ edge: coast[0], kind: 'any' }, { edge: coast[6], kind: 'ore' }];
    board.wrecks = [{ edge: coast[3] }];
    const svg = drawn(() => IT.Preview.island(board, { color: '#cf463f' }));
    assert.doesNotMatch(svg, /undefined|NaN/);
    assert.equal(svg.match(/<text /g).length, board.tiles.filter(t => t.token).length + 1);
    assert.match(svg, new RegExp(`aria-label="An island of ${tiles} tiles, 2 ports, 1 shipwreck"`));
    assert.ok(svg.length < 16000, svg.length + ' characters');
  }
});

test('whatever swims or sails stays off the island, whatever its size', () => {
  for (let tiles = 19; tiles <= 91; tiles++) {
    const topo = IT.Board.topoFor(tiles), sea = IT.BoardArt.sea(IT.BoardArt.far(topo));
    const things = [...sea.matchAll(/<use href="#ba-(\w+)" transform="translate\((-?[\d.]+) (-?[\d.]+)\)(?:scale\((-?[\d.]+))?/g)];
    assert.ok(things.length > 50);
    for (const [, name, x, y, scale = 1] of things) {
      // Half as wide as it is drawn. It sits on the water, so what is above matters less.
      const half = Math.abs(scale) * ({ compass: 44, ship: 42, reef: 42, whale: 37, skiff: 28, leap: 16 }[name] || 10);
      const near = Math.min(...topo.hexes.map(h => Math.hypot(h.x - x, h.y - y))) - 52;
      assert.ok(near > half, `${name} at ${x}, ${y} with ${tiles} tiles: ${near.toFixed()} away, ${half.toFixed()} wide`);
    }
  }
});

/* ---- Themes and the colours to choose from ------------------------------------------------------------------- */

test('the colours to choose from are all different, and letters can be read on them', () => {
  for (const [i, a] of IT.COLORS.entries()) {
    assert.ok(contrast(a.color, a.ink) > 4.4, `${a.name}: ${contrast(a.color, a.ink).toFixed(2)}`);
    for (const b of IT.COLORS.slice(i + 1)) {
      assert.ok(apart(a.color, b.color, 'usual') > .12, `${a.name} and ${b.name}: ${apart(a.color, b.color, 'usual').toFixed(3)}`);
    }
  }
});

test('in every theme the terrains can be told apart, words can be read on the cards, and every player shows', () => {
  const { THEMES, tint } = IT.Themes, KINDS = [...IT.RESOURCES, 'barrens'], INK = '#213c3d';
  assert.deepEqual(Object.keys(THEMES), ['classic', 'ember', 'frost', 'moon']);
  for (const name in THEMES) {
    const ground = THEMES[name].ground;
    for (const kind of [...KINDS, 'sand']) {
      const shown = tint(kind, THEMES.classic.ground[kind], name);
      assert.ok(apart(shown, ground[kind], 'usual') < .01, `${name}: ${kind} is ${shown}, not ${ground[kind]}`);
      assert.equal(tint(kind, '#ffffff #000000', name), '#ffffff #000000', 'black and white stay');
    }
    for (const [i, a] of KINDS.entries()) for (const b of KINDS.slice(i + 1)) for (const vision in VISION) {
      const d = apart(ground[a], ground[b], vision), least = vision === 'usual' ? .075 : .05;      // as in the classic one
      assert.ok(d > least, `${name}: ${a} and ${b}, ${vision}: ${d.toFixed(3)}`);
    }
    for (const r of IT.RESOURCES) assert.ok(contrast(ground[r], INK) > 2.9, `${name}: ${r} ${contrast(ground[r], INK).toFixed(2)}`);
    for (const c of IT.COLORS) for (const kind of KINDS) {
      const d = apart(c.color, ground[kind], 'usual');
      assert.ok(d > .05, `${name}: ${c.name} on ${kind}: ${d.toFixed(3)}`);      // and every piece has a light and a dark edge
    }
    const { haze, words } = THEMES[name];
    if (haze) assert.ok(contrast(haze, words) > 4.5, `${name}: words on the water ${contrast(haze, words).toFixed(2)}`);
  }
});

test('a tile keeps its drawing in another theme, and only its colours move', () => {
  drawn(() => {
    for (const terrain of [...IT.RESOURCES, 'barrens']) {
      const shape = () => decodeURIComponent(IT.BoardArt.picture(terrain, 1)).replace(/#[0-9a-f]{6}\b/g, '#');
      const classic = [shape(), IT.BoardArt.picture(terrain, 1)];
      IT.Themes.apply({ theme: 'frost' }, null);
      assert.equal(shape(), classic[0]);
      assert.notEqual(IT.BoardArt.picture(terrain, 1), classic[1]);
      IT.Themes.apply({ theme: 'classic' }, null);
      assert.equal(IT.BoardArt.picture(terrain, 1), classic[1]);
    }
  });
});
