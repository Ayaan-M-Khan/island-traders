/* brand.test.js: one name and one logo everywhere, and the script of the tutorial against the real rules.
 *
 *   node --test tests/brand.test.js
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const IT = require('./load.js').load();

const ROOT = path.join(__dirname, '..'), read = name => fs.readFileSync(path.join(ROOT, name), 'utf8');
function add(name) {
  const outer = globalThis.IT;
  globalThis.IT = IT;
  try { vm.runInThisContext(read(name), { filename: path.join(ROOT, name) }); } finally { globalThis.IT = outer; }
}
add('src/logo.js');
add('src/tutorial.js');

test('what is read before any script runs has the same name as IT.NAME', () => {
  const page = read('index.html'), manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(/<title>(.*?)<\/title>/.exec(page)[1], IT.NAME);
  assert.equal(/apple-mobile-web-app-title" content="(.*?)"/.exec(page)[1], IT.NAME);
  assert.ok(page.includes(`aria-label="${IT.NAME}: open the start menu"`) && page.includes(`${IT.NAME} needs JavaScript`));
  assert.deepEqual([manifest.name, manifest.short_name, JSON.parse(read('metadata.json')).name], [IT.NAME, IT.NAME, IT.NAME]);
  assert.match(read('README.md'), new RegExp(`^# ${IT.NAME}\n`));
});

test('the old name is gone from the page, but not from what machines read', () => {
  for (const name of ['index.html', 'manifest.webmanifest', 'metadata.json', 'server.js', 'sw.js', ...fs.readdirSync(path.join(ROOT, 'src')).map(f => 'src/' + f)]) {
    assert.doesNotMatch(read(name), /Island Traders/, name);
  }
  assert.ok(read('src/main.js').includes("'island-traders-game'") && read('src/main.js').includes("'island-traders-settings'"), 'or old saves would be lost');
  assert.ok(read('server.js').includes('{"relay":"island-traders"}'));
  assert.equal(JSON.parse(read('manifest.webmanifest')).id, 'island-traders', 'or phones would take it for another app');
});

test('the icons show the logo, and the PNG files have their sizes', () => {
  const page = read('index.html'), icon = read('icons/icon.svg'), { mast, upper, lower, hull } = IT.Logo.SIGN;
  for (const [name, text] of [['index.html', page], ['icons/icon.svg', icon]]) assert.ok(text.includes(mast + upper + lower) && text.includes(hull), name);
  for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['maskable-512', 512], ['apple-touch-icon', 180]]) {
    const png = fs.readFileSync(path.join(ROOT, 'icons', name + '.png'));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], name);
  }
});

test('the tutorial can be played to its victory by the rules, with what each step allows', () => {
  const { create, rival, STEPS } = IT.Tutorial, state = create();
  const total = r => state.supply[r] + state.players.reduce((n, p) => n + p.hand[r], 0);
  for (const r of IT.RESOURCES) assert.equal(total(r), state.limits.supply, `no ${r} out of nowhere`);
  const moves = {
    setupOutpost: id => ({ vertex: id }), setupRoad: id => ({ edge: id }), buildRoad: id => ({ edge: id }), buildOutpost: id => ({ vertex: id }), buildHaven: id => ({ vertex: id }),
    moveRaider: id => ({ hex: id }), roll: () => ({}), endTurn: () => ({})
  };
  for (const step of STEPS) {
    if (step.begin && !step.point) step.begin(state);          // the one about the port moves the map
    if (!step.move) { assert.ok(step.next, step.title); continue; }
    assert.equal(step.done(state), false, step.title);
    const type = typeof step.move === 'string' ? step.move : 'marketTrade';
    const action = type === 'marketTrade' ? { give: 'sheep', get: 'ore' } : moves[type](step.ids && step.ids(state)[0]);
    if (type === 'marketTrade') assert.deepEqual([step.move({ type, ...action }), IT.State.marketRate(state, 0, 'sheep')], [null, 2], 'at the rate of the port');
    const { ok, error } = IT.Rules.perform(state, { type, player: 0, ...action });
    assert.ok(ok, `${step.title}: ${error}`);
    while (state.current === 1 && state.phase !== 'over') assert.ok(IT.Rules.perform(state, rival(state)).ok);
    assert.equal(step.done(state), true, step.title);
  }
  assert.deepEqual([state.phase, state.winner, IT.State.score(state, 0).total], ['over', 0, 4]);
});
