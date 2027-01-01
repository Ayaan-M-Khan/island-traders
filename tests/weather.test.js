/* weather.test.js: unit tests for ambient ocean clouds and passing rain showers. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadWeather() {
  const outer = globalThis.IT;
  globalThis.IT = {};
  const file = path.join(__dirname, '..', 'src', 'weather.js');
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
  const mod = globalThis.IT.Weather;
  globalThis.IT = outer;
  return mod;
}

test('createPlan is deterministic with a seed and bounds cloud and shower motion', () => {
  const W = loadWeather();
  const a = W.createPlan({ seed: 17 });
  const b = W.createPlan({ seed: 17 });
  assert.deepEqual(a, b);

  assert.ok(a.clouds.length >= 5 && a.clouds.length <= 10);
  for (const c of a.clouds) {
    assert.ok(c.duration >= 45 && c.duration <= 100);
    assert.ok(c.opacity > 0 && c.opacity <= 0.55);
    assert.ok(c.shadowOpacity > 0 && c.shadowOpacity <= 0.3);
    assert.ok(c.scale >= 0.45 && c.scale <= 1.2);
  }

  assert.equal(a.showers.length, 2);
  for (const s of a.showers) {
    assert.ok(s.duration >= 36 && s.duration <= 70);
    assert.ok(s.streaks.length >= 14);
    assert.ok(s.ripples.length >= 6);
    for (const st of s.streaks) {
      assert.ok(st.dx < 0 && st.dy > 0, 'rain streaks should slant gently down-left');
      assert.ok(st.opacity > 0 && st.opacity <= 0.65);
    }
    for (const r of s.ripples) {
      assert.ok(r.rx > r.ry, 'water ripples should sit flat in perspective');
      assert.ok(r.duration >= 1.2 && r.duration <= 3.0);
    }
  }
});

test('renderSeaMarkup and renderSkyMarkup share shower timing and produce safe aria-hidden SVG', () => {
  const W = loadWeather();
  const plan = W.createPlan({ seed: 23 });
  const defs = W.renderDefs();
  const sea = W.renderSeaMarkup(plan);
  const sky = W.renderSkyMarkup(plan);

  for (const out of [defs, sea, sky]) {
    assert.equal(out.includes('undefined'), false);
    assert.equal(out.includes('NaN'), false);
  }

  assert.ok(defs.includes('wx-g-cloud'));
  assert.ok(defs.includes('wx-g-rain'));
  assert.ok(defs.includes('wx-g-shadow'));
  assert.ok(defs.includes('wx-g-veil'));

  assert.ok(sea.includes('aria-hidden="true"'));
  assert.ok(sea.includes('wx-cloud-shadow-wrap'));
  assert.ok(sea.includes('wx-ripple'));
  assert.ok(sky.includes('aria-hidden="true"'));
  assert.ok(sky.includes('wx-rain-curtain'));
  assert.ok(sky.includes('wx-shower-clouds'));

  // Every shower ID must appear in both sea (ripples/veil) and sky (clouds/rain) layers.
  for (const s of plan.showers) {
    assert.ok(sea.includes(`data-shower="${s.id}"`));
    assert.ok(sky.includes(`data-shower="${s.id}"`));
    assert.ok(sea.includes(`--wx-dur:${s.duration}s;--wx-delay:${s.delay}s`));
    assert.ok(sky.includes(`--wx-dur:${s.duration}s;--wx-delay:${s.delay}s`));
  }
});
