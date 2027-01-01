/* weather.js: subtle ambient clouds and passing rain showers over the ocean board.
 *
 * Pure markup and layout generator extending IT.Weather. All artwork is inline SVG so the
 * board stays self-contained, crisp at any zoom, and fast on desktop and mobile. Two layers
 * share the same shower timing so ocean ripples stay tucked beneath the moving rain cloud
 * while naturally disappearing behind the island shoreline.
 *
 * 1 helpers   2 cloud shapes   3 deterministic plan   4 SVG markup   5 public API
 */
(function (IT) {
  'use strict';

  /* ---- 1. Helpers ------------------------------------------------------------------------ */

  const round = (v, digits = 1) => {
    const k = Math.pow(10, digits);
    return Math.round(v * k) / k;
  };

  function stream(seed) {
    let s = ((Math.floor(seed) || 1) * 48271) % 2147483647;
    if (s <= 0) s += 2147483646;
    return (lo = 0, hi = 1) => {
      s = (s * 48271) % 2147483647;
      return lo + (hi - lo) * s / 2147483647;
    };
  }

  /* ---- 2. Illustrated cloud silhouettes --------------------------------------------------- */

  /* Soft, hand-drawn coastal cumulus clouds inspired by illustrated sea charts. */
  const CLOUD_SHAPES = [
    // Wide fair-weather cumulus
    {
      body: 'M-64 12C-74 12-78-2-67-8C-63-19-46-25-33-19C-25-34-1-38 14-25C27-31 45-24 49-10C63-9 70 3 62 12Z',
      under: 'M-62 12C-65 6-58 2-46 5C-31-1-12 2 6 0C26-2 44 2 57 4C62 6 63 9 62 12Z',
      puff: 'M-48-11C-41-19-28-21-20-14M-15-24C-4-31 11-28 17-18M25-19C35-22 44-16 45-7'
    },
    // Compact drifting puff
    {
      body: 'M-44 10C-54 10-56-3-46-8C-41-20-25-24-15-16C-6-29 15-29 24-15C35-17 44-9 43 1C52 3 50 10 40 10Z',
      under: 'M-41 10C-43 5-35 2-24 4C-10 0 8 1 23 3C34 2 41 5 40 10Z',
      puff: 'M-30-10C-23-17-14-16-8-10M-2-19C7-24 18-20 22-12'
    },
    // Long gentle sea-breeze bank
    {
      body: 'M-84 11C-96 10-96-4-83-9C-77-19-60-22-48-15C-38-30-16-33-2-21C11-31 32-30 43-17C54-22 70-18 75-7C87-5 91 5 81 11Z',
      under: 'M-80 11C-82 5-72 2-58 4C-41-1-18 2 0 1C21-1 45 2 62 4C74 4 82 6 81 11Z',
      puff: 'M-66-10C-57-17-44-17-37-11M-29-22C-16-28 0-24 5-15M16-21C27-26 40-22 45-12M54-12C63-14 71-10 72-3'
    }
  ];

  function cloudMarkup(variant, tone, scale, opacity, shadowOnly) {
    const c = CLOUD_SHAPES[variant % CLOUD_SHAPES.length];
    if (shadowOnly) {
      return `<g transform="scale(${round(scale * 1.18, 2)} ${round(scale * 0.72, 2)})" opacity="${round(opacity, 2)}">` +
        `<path d="${c.body}" fill="url(#wx-g-shadow)"/></g>`;
    }
    const bodyFill = tone === 'rain' ? 'url(#wx-g-rain)' : 'url(#wx-g-cloud)';
    const underFill = tone === 'rain' ? '#88aebc' : '#b7dbe6';
    const lineStroke = tone === 'rain' ? '#eef7fa' : '#ffffff';
    return `<g transform="scale(${round(scale, 2)})" opacity="${round(opacity, 2)}">` +
      `<path d="${c.body}" fill="${bodyFill}"/>` +
      `<path d="${c.under}" fill="${underFill}" opacity="${tone === 'rain' ? '.48' : '.36'}"/>` +
      `<path d="${c.puff}" fill="none" stroke="${lineStroke}" stroke-width="1.6" stroke-linecap="round" opacity="${tone === 'rain' ? '.45' : '.72'}"/>` +
      '</g>';
  }

  /* ---- 3. Deterministic ambient weather plan -------------------------------------------- */

  /* Positions use board SVG units (visible core roughly -306..306 x -282..282; wide ocean reaches ±640 x ±320). */
  function createPlan(options = {}) {
    const seed = options.seed === undefined ? 17 : options.seed;
    const rnd = stream(seed);

    // 7 gentle sunlit clouds drifting across upper, lower, and outer ocean bands.
    // Negative delays distribute them across the board immediately on first paint.
    const clouds = [
      { id: 'c1', lane: 'upper', y: -232, scale: 0.96, variant: 2, duration: 76, delay: -14, opacity: 0.44, shadowOpacity: 0.24 },
      { id: 'c2', lane: 'upper', y: -158, scale: 0.68, variant: 1, duration: 64, delay: -38, opacity: 0.34, shadowOpacity: 0.18 },
      { id: 'c3', lane: 'edge',  y: -76,  scale: 0.82, variant: 0, duration: 84, delay: -52, opacity: 0.30, shadowOpacity: 0.16 },
      { id: 'c4', lane: 'edge',  y: 44,   scale: 0.74, variant: 1, duration: 72, delay: -9,  opacity: 0.28, shadowOpacity: 0.15 },
      { id: 'c5', lane: 'lower', y: 162,  scale: 0.92, variant: 0, duration: 68, delay: -28, opacity: 0.38, shadowOpacity: 0.21 },
      { id: 'c6', lane: 'lower', y: 238,  scale: 1.04, variant: 2, duration: 88, delay: -61, opacity: 0.42, shadowOpacity: 0.22 },
      { id: 'c7', lane: 'upper', y: -206, scale: 0.56, variant: 0, duration: 58, delay: -44, opacity: 0.32, shadowOpacity: 0.16 }
    ].map(base => ({
      id: base.id,
      lane: base.lane,
      y: round(base.y + rnd(-10, 10)),
      scale: round(base.scale + rnd(-0.05, 0.05), 2),
      variant: base.variant,
      duration: round(base.duration + rnd(-4, 4)),
      delay: round(base.delay),
      opacity: round(base.opacity, 2),
      shadowOpacity: round(base.shadowOpacity, 2)
    }));

    // Two gentle passing rain showers on long staggered cycles so sunlight stays dominant.
    // Shower 1 starts near entry on the west/upper-left flank so players notice calm weather early.
    const showers = [
      makeShower('s1', 'a', {
        y: -116,
        scale: 1.08,
        duration: 46,
        delay: -11,
        width: 176,
        dropHeight: 150,
        streakCount: 22,
        rippleCount: 10
      }, rnd),
      makeShower('s2', 'b', {
        y: 126,
        scale: 0.98,
        duration: 54,
        delay: -34,
        width: 160,
        dropHeight: 136,
        streakCount: 18,
        rippleCount: 8
      }, rnd)
    ];

    return { seed, clouds, showers };
  }

  function makeShower(id, track, spec, rnd) {
    const streaks = [];
    for (let i = 0; i < spec.streakCount; i++) {
      const band = i % 3;
      const spread = (i + 0.5) / spec.streakCount - 0.5;
      const x = round(spread * spec.width + rnd(-8, 8));
      const y = round(rnd(6, spec.dropHeight - 30));
      const len = round(rnd(16, 28));
      const dx = round(-len * 0.24);
      const dy = len;
      streaks.push({
        band,
        x,
        y,
        dx,
        dy,
        width: round(rnd(1.0, 1.45), 2),
        opacity: round(rnd(0.32, 0.54), 2)
      });
    }

    const ripples = [];
    for (let i = 0; i < spec.rippleCount; i++) {
      ripples.push({
        x: round(rnd(-spec.width * 0.46, spec.width * 0.46)),
        y: round(rnd(spec.dropHeight * 0.42, spec.dropHeight * 1.02)),
        rx: round(rnd(6.5, 11.5)),
        ry: round(rnd(2.6, 4.4)),
        duration: round(rnd(1.6, 2.5), 2),
        delay: round(-rnd(0, 2.4), 2)
      });
    }

    return {
      id,
      track,
      y: spec.y,
      scale: spec.scale,
      duration: spec.duration,
      delay: spec.delay,
      width: spec.width,
      dropHeight: spec.dropHeight,
      streaks,
      ripples
    };
  }

  /* ---- 4. SVG markup builders ----------------------------------------------------------- */

  function renderDefs() {
    return '<defs id="wx-defs">' +
      '<linearGradient id="wx-g-cloud" x1=".2" y1="0" x2=".6" y2="1">' +
        '<stop offset="0" stop-color="#fffef9" stop-opacity=".96"/>' +
        '<stop offset=".62" stop-color="#eef8fb" stop-opacity=".9"/>' +
        '<stop offset="1" stop-color="#cde6ee" stop-opacity=".86"/>' +
      '</linearGradient>' +
      '<linearGradient id="wx-g-rain" x1=".15" y1="0" x2=".65" y2="1">' +
        '<stop offset="0" stop-color="#eef6f9" stop-opacity=".92"/>' +
        '<stop offset=".55" stop-color="#c3dce5" stop-opacity=".88"/>' +
        '<stop offset="1" stop-color="#8eb2c2" stop-opacity=".84"/>' +
      '</linearGradient>' +
      '<radialGradient id="wx-g-shadow">' +
        '<stop offset="0" stop-color="#0f4761" stop-opacity=".55"/>' +
        '<stop offset=".58" stop-color="#145875" stop-opacity=".28"/>' +
        '<stop offset="1" stop-color="#145875" stop-opacity="0"/>' +
      '</radialGradient>' +
      '<radialGradient id="wx-g-veil">' +
        '<stop offset="0" stop-color="#286680" stop-opacity=".18"/>' +
        '<stop offset=".62" stop-color="#286680" stop-opacity=".08"/>' +
        '<stop offset="1" stop-color="#286680" stop-opacity="0"/>' +
      '</radialGradient>' +
    '</defs>';
  }

  /* Beneath the island: soft cloud shadows + ocean-only raindrop ripples locked to showers. */
  function renderSeaMarkup(plan) {
    const shadows = plan.clouds.map(c =>
      `<g class="wx-drift wx-cloud-shadow-wrap" style="--wx-y:${c.y + 42}px;--wx-dur:${c.duration}s;--wx-delay:${c.delay}s">` +
        cloudMarkup(c.variant, 'cloud', c.scale, c.shadowOpacity, true) +
      '</g>'
    ).join('');

    const showerSea = plan.showers.map(s => {
      const rings = s.ripples.map(r =>
        `<ellipse class="wx-ripple" cx="${r.x}" cy="${r.y}" rx="${r.rx}" ry="${r.ry}" ` +
        `style="--wx-r-dur:${r.duration}s;--wx-r-delay:${r.delay}s"/>`
      ).join('');
      return `<g class="wx-shower wx-shower-${s.track}" data-shower="${s.id}" ` +
        `style="--wx-y:${s.y}px;--wx-dur:${s.duration}s;--wx-delay:${s.delay}s">` +
          `<ellipse cx="-14" cy="${round(s.dropHeight * 0.72)}" rx="${round(s.width * 0.78)}" ry="${round(s.dropHeight * 0.56)}" fill="url(#wx-g-veil)"/>` +
          `<g class="wx-shower-ripples">${rings}</g>` +
        '</g>';
    }).join('');

    return `<g class="map-weather-sea" aria-hidden="true">${shadows}${showerSea}</g>`;
  }

  /* Above the board: airy sunlit clouds + passing rain cloud banks with angled rain curtains. */
  function renderSkyMarkup(plan) {
    const clouds = plan.clouds.map(c =>
      `<g class="wx-drift wx-cloud-wrap wx-lane-${c.lane}" style="--wx-y:${c.y}px;--wx-dur:${c.duration}s;--wx-delay:${c.delay}s">` +
        cloudMarkup(c.variant, 'cloud', c.scale, c.opacity, false) +
      '</g>'
    ).join('');

    const showerSky = plan.showers.map(s => {
      const bands = [0, 1, 2].map(b => {
        const lines = s.streaks
          .filter(st => st.band === b)
          .map(st => `<path d="M${st.x} ${st.y}l${st.dx} ${st.dy}" stroke-width="${st.width}" opacity="${st.opacity}"/>`)
          .join('');
        return `<g class="wx-rain-band wx-rain-band-${b}">${lines}</g>`;
      }).join('');

      const bank =
        cloudMarkup(2, 'rain', s.scale * 1.02, 0.42, false) +
        `<g transform="translate(-36 -10)">${cloudMarkup(0, 'rain', s.scale * 0.80, 0.30, false)}</g>` +
        `<g transform="translate(38 2)">${cloudMarkup(1, 'rain', s.scale * 0.72, 0.28, false)}</g>`;

      return `<g class="wx-shower wx-shower-${s.track}" data-shower="${s.id}" ` +
        `style="--wx-y:${s.y}px;--wx-dur:${s.duration}s;--wx-delay:${s.delay}s">` +
          `<g class="wx-rain-curtain">${bands}</g>` +
          `<g class="wx-shower-clouds">${bank}</g>` +
        '</g>';
    }).join('');

    return `<g class="map-weather-sky" aria-hidden="true">${clouds}${showerSky}</g>`;
  }

  /* ---- 5. Public API -------------------------------------------------------------------- */

  IT.Weather = { createPlan, renderDefs, renderSeaMarkup, renderSkyMarkup };
})(globalThis.IT = globalThis.IT || {});
