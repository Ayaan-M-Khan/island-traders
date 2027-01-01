/* celebration.test.js: unit tests for victory confetti & particle layout generation. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadCelebration() {
  const outer = globalThis.IT;
  globalThis.IT = {};
  const file = path.join(__dirname, '..', 'src', 'celebration.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  const mod = globalThis.IT.Celebration;
  globalThis.IT = outer;
  return mod;
}

test('buildPalette preserves winner color and handles light and dark seats', () => {
  const C = loadCelebration();

  const red = C.buildPalette('#cf463f');
  assert.equal(red.accent, '#cf463f');
  assert.equal(red.isLight, false);
  assert.equal(red.isDark, false);
  assert.ok(red.confetti.includes('#cf463f'));

  const tansy = C.buildPalette('#fffdf7');
  assert.equal(tansy.isLight, true);
  assert.ok(tansy.edge.length > 0, 'light winner needs a contrasting edge token');

  const sable = C.buildPalette('#2b2d36');
  assert.equal(sable.isDark, true);
  assert.notEqual(sable.accent, '#2b2d36', 'dark winner should lift its confetti accent');
  assert.ok(C.luminance(sable.accent) > 90, 'lifted accent must stay visible on deep teal');
});

test('createPlan is deterministic with a seed and bounds particle properties', () => {
  const C = loadCelebration();
  const a = C.createPlan({ winnerColor: '#3561c9', isWin: true, seed: 42 });
  const b = C.createPlan({ winnerColor: '#3561c9', isWin: true, seed: 42 });
  assert.deepEqual(a, b);

  assert.equal(a.mode, 'win');
  assert.ok(a.cannons.length >= 30);
  assert.ok(a.shower.length >= 30);
  assert.ok(a.streamers.length >= 8);
  assert.ok(a.embers.length >= 14);
  assert.ok(a.sparkles.length >= 10);

  for (const p of [...a.cannons, ...a.shower]) {
    assert.ok(p.x >= 0 && p.x <= 100);
    assert.ok(p.size > 0 && p.size <= 16);
    assert.ok(p.duration >= 2000 && p.duration <= 5200);
    assert.ok(p.delay + p.duration < a.cleanupMs);
  }
});

test('rival victory plan is noticeably lighter than local player win', () => {
  const C = loadCelebration();
  const win = C.createPlan({ winnerColor: '#cf463f', isWin: true, seed: 7 });
  const rival = C.createPlan({ winnerColor: '#3561c9', isWin: false, seed: 7 });

  assert.equal(rival.mode, 'rival');
  assert.ok(rival.cannons.length < win.cannons.length);
  assert.ok(rival.shower.length < win.shower.length);
  assert.ok(rival.streamers.length < win.streamers.length);
  assert.ok(rival.embers.length < win.embers.length);
  assert.ok(rival.sparkles.length < win.sparkles.length);
});

test('renderMarkup and renderMedallionFx produce safe aria-hidden particle markup', () => {
  const C = loadCelebration();
  const plan = C.createPlan({ winnerColor: '#cf463f', isWin: true, seed: 99 });
  const html = C.renderMarkup(plan);

  assert.ok(html.includes('cf-cannon'));
  assert.ok(html.includes('cf-shower'));
  assert.ok(html.includes('cf-streamer'));
  assert.ok(html.includes('cf-ember'));
  assert.ok(html.includes('cf-sparkle'));
  assert.equal(html.includes('undefined'), false);
  assert.equal(html.includes('NaN'), false);

  const med = C.renderMedallionFx(true);
  assert.ok(med.includes('med-halo'));
  assert.ok(med.includes('med-rays'));
  assert.ok(med.includes('med-glint'));
  assert.ok(med.includes('med-sparkles'));
  assert.ok(med.includes('aria-hidden="true"'));
});
