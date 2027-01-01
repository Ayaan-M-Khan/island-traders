/* celebration.js: pure particle layout generator for the victory result screen.
 *
 * Builds deterministic-when-seeded confetti cannons, overhead shower pieces, curling paper
 * streamers, warm horizon embers, and 4-point sparkles tailored to the winner's seat colour.
 * dialogs.js mounts the markup as GPU-composited CSS animations inside the result dialog.
 */
(function (IT) {
  'use strict';

  const GOLD = '#f6d88f';
  const AMBER = '#e5b85f';
  const CREAM = '#fff4d2';
  const CORAL = '#e4694a';
  const MINT = '#8ccbb4';
  const LAVENDER = '#d2a2cf';

  const SHAPES = ['rect', 'strip', 'diamond', 'circle', 'rect', 'strip'];

  /* Perceptual luminance (0..255) for #rrggbb hex strings. */
  function luminance(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return 128;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  /* Curate a warm, golden-hour tabletop palette featuring the winner's seat colour while keeping
   * very light or very dark colours clearly visible against both the dusk sky and deep teal panel. */
  function buildPalette(winnerColor) {
    const color = typeof winnerColor === 'string' && /^#[0-9a-f]{6}$/i.test(winnerColor)
      ? winnerColor.toLowerCase()
      : '#cf463f';
    const lum = luminance(color);
    const isLight = lum > 220;
    const isDark = lum < 55;
    const accent = isDark ? '#7f8aa3' : color;
    const edge = isLight ? '#b48739' : isDark ? '#f6d88f' : '';

    return {
      winner: color,
      accent,
      isLight,
      isDark,
      edge,
      // Weight gold, cream, and the winner's colour highest so the burst reads as theirs immediately.
      confetti: [GOLD, accent, CREAM, AMBER, MINT, CORAL, LAVENDER, accent, GOLD, isLight ? '#fffdf7' : CREAM],
      embers: [GOLD, '#ffe9a8', '#ffcf78', CREAM],
      sparkles: ['#fff8df', GOLD, '#ffe394']
    };
  }

  function createRng(seed) {
    if (typeof seed === 'number' && Number.isFinite(seed)) {
      let s = Math.max(1, Math.floor(Math.abs(seed)) % 2147483647);
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    }
    return Math.random;
  }

  const pick = (list, rng) => list[Math.floor(rng() * list.length)];
  const range = (min, max, rng) => min + (max - min) * rng();
  const round = (n, places = 1) => {
    const f = Math.pow(10, places);
    return Math.round(n * f) / f;
  };

  /* Generate the complete celebratory particle descriptor for one result screen opening.
   *   isWin: true when the local player won (full cannons + shower + sparkles),
   *          false when a rival won (lighter festive drift in the winner's colours). */
  function createPlan(options = {}) {
    const isWin = options.isWin !== false;
    const palette = buildPalette(options.winnerColor);
    const rng = createRng(options.seed);
    const mode = isWin ? 'win' : 'rival';

    const cannons = [];
    const waves = isWin
      ? [
          { count: 30, delayBase: 20, spread: 180, power: 1.05 },
          { count: 16, delayBase: 980, spread: 180, power: 0.85 }
        ]
      : [
          { count: 14, delayBase: 80, spread: 180, power: 0.8 }
        ];

    for (const wave of waves) {
      for (let i = 0; i < wave.count; i++) {
        const fromLeft = i % 2 === 0;
        const x = fromLeft ? range(2, 11, rng) : range(89, 98, rng);
        const y = range(26, 40, rng);
        const dir = fromLeft ? 1 : -1;
        // Wide parabolic arcs spanning across the dusk sky and sweeping across the deep teal header.
        const vx = dir * range(140, 560, rng) * wave.power;
        const peakY = -range(115, 255, rng) * wave.power;
        const endY = range(380, 620, rng);
        const sway = (rng() < 0.5 ? -1 : 1) * range(22, 54, rng);
        const size = range(9, 16, rng);
        const shape = pick(SHAPES, rng);
        const color = pick(palette.confetti, rng);
        const delay = Math.round(wave.delayBase + rng() * wave.spread);
        const duration = Math.round(range(2900, 4200, rng));

        cannons.push({
          x: round(x),
          y: round(y),
          vx: round(vx),
          peakY: round(peakY),
          endY: round(endY),
          sway: round(sway),
          size: round(size),
          shape,
          color,
          outline: color === '#fffdf7' || color === CREAM ? palette.edge : '',
          rotX: Math.round(range(360, 1080, rng)) * (rng() < 0.5 ? -1 : 1),
          rotY: Math.round(range(240, 820, rng)) * (rng() < 0.5 ? -1 : 1),
          rotZ: Math.round(range(220, 760, rng)) * dir,
          delay,
          duration
        });
      }
    }

    const showerCount = isWin ? 46 : 22;
    const shower = [];
    for (let i = 0; i < showerCount; i++) {
      const x = ((i + 0.15 + rng() * 0.7) / showerCount) * 100;
      const shape = pick(SHAPES, rng);
      const color = pick(palette.confetti, rng);
      // Half the shower drops immediately so the headline and upper sheets sparkle right away.
      const early = i < Math.ceil(showerCount * 0.45);
      shower.push({
        x: round(Math.max(2, Math.min(98, x))),
        y: round(early ? range(4, 34, rng) : -range(3, 12, rng)),
        drift: round((rng() < 0.5 ? -1 : 1) * range(26, 70, rng)),
        fall: round(range(early ? 58 : 90, early ? 92 : 114, rng)),
        size: round(range(8.5, 14.5, rng)),
        shape,
        color,
        outline: color === '#fffdf7' || color === CREAM ? palette.edge : '',
        rotX: Math.round(range(280, 820, rng)) * (rng() < 0.5 ? -1 : 1),
        rotY: Math.round(range(200, 640, rng)) * (rng() < 0.5 ? -1 : 1),
        rotZ: Math.round(range(180, 560, rng)) * (rng() < 0.5 ? -1 : 1),
        delay: Math.round(early ? range(0, 420, rng) : range(450, isWin ? 2100 : 1500, rng)),
        duration: Math.round(range(3000, 4600, rng))
      });
    }

    const streamerCount = isWin ? 14 : 6;
    const streamers = [];
    for (let i = 0; i < streamerCount; i++) {
      const fromLeft = i % 2 === 0;
      const x = fromLeft ? range(5, 42, rng) : range(58, 95, rng);
      const color = pick([palette.accent, GOLD, CORAL, MINT, CREAM, LAVENDER], rng);
      streamers.push({
        x: round(x),
        y: round(range(6, 36, rng)),
        vx: round((fromLeft ? 1 : -1) * range(30, 115, rng)),
        fall: round(range(240, 460, rng)),
        scale: round(range(0.9, 1.35, rng), 2),
        rot: Math.round(range(-34, 34, rng)),
        spin: Math.round(range(120, 280, rng)) * (fromLeft ? 1 : -1),
        color,
        delay: Math.round(range(0, isWin ? 1100 : 760, rng)),
        duration: Math.round(range(2700, 4000, rng))
      });
    }

    const emberCount = isWin ? 22 : 10;
    const embers = [];
    for (let i = 0; i < emberCount; i++) {
      embers.push({
        x: round(range(6, 94, rng)),
        y: round(range(28, 52, rng)),
        rise: round(range(85, 200, rng)),
        drift: round(range(-32, 32, rng)),
        size: round(range(5, 9.5, rng)),
        color: pick(palette.embers, rng),
        delay: Math.round(range(0, isWin ? 1900 : 1400, rng)),
        duration: Math.round(range(1900, 3400, rng))
      });
    }

    const sparkleCount = isWin ? 16 : 8;
    const sparkles = [];
    for (let i = 0; i < sparkleCount; i++) {
      // Spread sparkles across the dusk sky AND the deep teal headline band where gold pops best.
      const x = range(6, 94, rng);
      const y = range(8, 49, rng);
      sparkles.push({
        x: round(x),
        y: round(y),
        size: round(range(14, 26, rng)),
        color: pick(palette.sparkles, rng),
        delay: Math.round(range(40, isWin ? 1800 : 1300, rng)),
        duration: Math.round(range(950, 1650, rng))
      });
    }

    const maxEnd = Math.max(
      ...cannons.map(p => p.delay + p.duration),
      ...shower.map(p => p.delay + p.duration),
      ...streamers.map(p => p.delay + p.duration),
      ...embers.map(p => p.delay + p.duration),
      ...sparkles.map(p => p.delay + p.duration),
      0
    );

    return {
      mode,
      palette,
      cannons,
      shower,
      streamers,
      embers,
      sparkles,
      cleanupMs: maxEnd + 250
    };
  }

  /* Static 4-point star sparkle SVG. */
  const SPARKLE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 1l2.7 8.3L23 12l-8.3 2.7L12 23l-2.7-8.3L1 12l8.3-2.7z" fill="currentColor"/></svg>';
  /* Curling paper streamer ribbon SVG. */
  const STREAMER_SVG = '<svg viewBox="0 0 28 56" aria-hidden="true" focusable="false"><path d="M14 2C24 10 4 19 14 28s10 18 0 26" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>';

  /* Convert a celebration plan into lightweight HTML markup for .result-fx. */
  function renderMarkup(plan) {
    if (!plan) return '';
    const out = [];

    for (const p of plan.cannons) {
      const style = `--x:${p.x}%;--y:${p.y}%;--vx:${p.vx}px;--py:${p.peakY}px;--ey:${p.endY}px;` +
        `--sway:${p.sway}px;--s:${p.size}px;--c:${p.color};--rx:${p.rotX}deg;--ry:${p.rotY}deg;--rz:${p.rotZ}deg;` +
        `--d:${p.delay}ms;--dur:${p.duration}ms` + (p.outline ? `;--edge:${p.outline}` : '');
      out.push(`<i class="cf-piece cf-cannon cf-${p.shape}${p.outline ? ' has-edge' : ''}" style="${style}"></i>`);
    }

    for (const p of plan.shower) {
      const style = `--x:${p.x}%;--y:${p.y}%;--dx:${p.drift}px;--fy:${p.fall}%;` +
        `--s:${p.size}px;--c:${p.color};--rx:${p.rotX}deg;--ry:${p.rotY}deg;--rz:${p.rotZ}deg;` +
        `--d:${p.delay}ms;--dur:${p.duration}ms` + (p.outline ? `;--edge:${p.outline}` : '');
      out.push(`<i class="cf-piece cf-shower cf-${p.shape}${p.outline ? ' has-edge' : ''}" style="${style}"></i>`);
    }

    for (const s of plan.streamers) {
      const style = `--x:${s.x}%;--y:${s.y}%;--vx:${s.vx}px;--fy:${s.fall}px;--sc:${s.scale};` +
        `--r0:${s.rot}deg;--rs:${s.spin}deg;--c:${s.color};--d:${s.delay}ms;--dur:${s.duration}ms`;
      out.push(`<i class="cf-streamer" style="${style}">${STREAMER_SVG}</i>`);
    }

    for (const e of plan.embers) {
      const style = `--x:${e.x}%;--y:${e.y}%;--rise:${e.rise}px;--dx:${e.drift}px;--s:${e.size}px;` +
        `--c:${e.color};--d:${e.delay}ms;--dur:${e.duration}ms`;
      out.push(`<i class="cf-ember" style="${style}"></i>`);
    }

    for (const sp of plan.sparkles) {
      const style = `--x:${sp.x}%;--y:${sp.y}%;--s:${sp.size}px;--c:${sp.color};--d:${sp.delay}ms;--dur:${sp.duration}ms`;
      out.push(`<i class="cf-sparkle" style="${style}">${SPARKLE_SVG}</i>`);
    }

    return out.join('');
  }

  /* Sparkle + sunburst ring layer anchored around the trophy medallion. */
  function renderMedallionFx(isWin) {
    const rays = [];
    const rayCount = isWin ? 12 : 8;
    for (let i = 0; i < rayCount; i++) {
      const angle = Math.round((360 / rayCount) * i);
      rays.push(`<i style="--a:${angle}deg;--i:${i}"></i>`);
    }
    const glints = (isWin
      ? [
          { x: 10, y: 12, s: 24, d: 160 },
          { x: 88, y: 10, s: 28, d: 280 },
          { x: 96, y: 52, s: 18, d: 440 },
          { x: 4, y: 58, s: 20, d: 560 },
          { x: 52, y: -4, s: 16, d: 380 }
        ]
      : [
          { x: 86, y: 12, s: 20, d: 240 },
          { x: 12, y: 18, s: 18, d: 440 }
        ]
    ).map(g => `<i class="med-sparkle" style="--x:${g.x}%;--y:${g.y}%;--s:${g.s}px;--d:${g.d}ms">${SPARKLE_SVG}</i>`).join('');

    return `<span class="med-halo" aria-hidden="true"></span>` +
      `<span class="med-rays" aria-hidden="true">${rays.join('')}</span>` +
      `<span class="med-glint" aria-hidden="true"></span>` +
      `<span class="med-sparkles" aria-hidden="true">${glints}</span>`;
  }

  IT.Celebration = { buildPalette, createPlan, renderMarkup, renderMedallionFx, luminance };
})(globalThis.IT = globalThis.IT || {});
