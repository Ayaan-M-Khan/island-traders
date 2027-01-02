/* audio.js: tactile tabletop sound effects and optional island ambience,
 * synthesised entirely with Web Audio (zero external files or API calls).
 *
 * Design principles:
 *   - Organic, wooden, ceramic, parchment, and coastal timbres (no harsh beeps)
 *   - Short procedural tabletop room reverb + DynamicsCompressor limiter to avoid clipping
 *   - Multiple acoustic variations for repeated actions
 *   - Starts with the first touch on phones, comes back after calls and the lock screen, and mixes with music
 *   - Throttling, polyphony limits, and reconnect deduplication
 *   - Optional seamless ocean/wind/seabird/harbor ambience with smooth fades
 *   - Full preference persistence in localStorage via IT.AudioConfig
 */
(function (IT) {
  'use strict';

  const C = IT.AudioConfig;
  const MASTER_HEADROOM = 0.55; // keeps normalized peaks crisp and comfortable with limiter

  let enabled = true;
  let prefs = C.load();
  let ctx = null;
  let buses = null;           // { master, compressor, sfx, ui, notif, amb, reverb, reverbSend }
  let buffers = null;         // { white, pink, brown, impulse }
  let ambience = null;        // active ambience node graph & timers
  let last = null;             // the sound asked for most recently: { name, opts, at, heard }
  let checking = false;
  let listenersBound = false;
  let pendingTimers = [];
  const LATE = 700;             // milliseconds after which a sound no longer fits what is seen
  const lastVar = new Map();
  const throttle = C.createThrottle(10);
  const tracker = C.createReconnectTracker(3500);
  const stats = { played: [], skipped: 0, errors: 0 };

  /* ---- 1. Context, mastering chain, and cached noise/reverb buffers --------------------- */

  function createNoiseBuffers(c) {
    const rate = c.sampleRate;
    if (buffers && buffers.white.sampleRate === rate) return buffers;      // they outlive a context
    const white = c.createBuffer(1, Math.floor(rate * 1.5), rate);
    const wd = white.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;

    // Pink noise (Voss-McCartney inspired 3-pole approximation) — soft, natural coastal/card hiss
    const pink = c.createBuffer(2, Math.floor(rate * 3.0), rate);
    for (let ch = 0; ch < 2; ch++) {
      const pd = pink.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < pd.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856;
        b4 = 0.55000 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.0168980;
        pd[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.06;
        b6 = w * 0.115926;
      }
      // Gentle loop seam crossfade (last 80ms blended into first 80ms)
      const fade = Math.floor(rate * 0.08);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        pd[i] = pd[i] * k + pd[pd.length - fade + i] * (1 - k);
      }
    }

    // Brown noise — deep rolling surf and gentle ocean body
    const brown = c.createBuffer(2, Math.floor(rate * 4.0), rate);
    for (let ch = 0; ch < 2; ch++) {
      const bd = brown.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < bd.length; i++) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.02 * w) / 1.02;
        bd[i] = last * 2.8;
      }
      const fade = Math.floor(rate * 0.15);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        bd[i] = bd[i] * k + bd[bd.length - fade + i] * (1 - k);
      }
    }

    // Subtle warm tabletop room impulse response (~0.32s natural wood decay)
    const irLen = Math.floor(rate * 0.34);
    const impulse = c.createBuffer(2, irLen, rate);
    for (let ch = 0; ch < 2; ch++) {
      const id = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < irLen; i++) {
        const t = i / irLen;
        const env = Math.pow(1 - t, 2.8) * (i < 16 ? i / 16 : 1);
        const raw = (Math.random() * 2 - 1) * env;
        lp = lp * 0.58 + raw * 0.42; // damped warm wooden reflection
        id[i] = lp * 0.55;
      }
    }

    return { white, pink, brown, impulse };
  }

  function buildGraph(c) {
    buffers = createNoiseBuffers(c);

    // Master dynamics compressor & soft ceiling limiter
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    // Gentle warmth filter (keeps harsh upper frequencies tucked in)
    const shelf = c.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 5200;
    shelf.gain.value = -2.2;
    // Always stereo. Otherwise it starts afresh whenever only mono sounds are left, and Firefox warns that this can click.
    shelf.channelCount = 2;
    shelf.channelCountMode = 'explicit';

    const master = c.createGain();
    master.gain.value = 0;

    // Optional short tabletop convolution reverb
    const reverb = c.createConvolver();
    reverb.buffer = buffers.impulse;
    const reverbWet = c.createGain();
    reverbWet.gain.value = 0.18;

    const sfx = c.createGain();
    const ui = c.createGain();
    const notif = c.createGain();
    const amb = c.createGain();

    sfx.connect(shelf);
    ui.connect(shelf);
    notif.connect(shelf);
    amb.connect(shelf);

    // Send gameplay + notification + ambience lightly into tabletop room
    sfx.connect(reverb);
    notif.connect(reverb);
    amb.connect(reverb);
    reverb.connect(reverbWet);
    reverbWet.connect(shelf);

    shelf.connect(comp);
    comp.connect(master);
    master.connect(c.destination);

    buses = { master, compressor: comp, shelf, sfx, ui, notif, amb, reverb, reverbWet };
    applyGains(true);
  }

  function applyGains(immediate = false) {
    if (!ctx || !buses) return;
    const now = ctx.currentTime;
    const ramp = (param, target, dur = 0.05) => {
      param.cancelScheduledValues(now);
      if (immediate) param.setValueAtTime(target, now);
      else {
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(target, now + dur);
      }
    };

    const active = enabled && !prefs.muted;
    const mTarget = active ? prefs.master * MASTER_HEADROOM : 0;
    ramp(buses.master.gain, mTarget, active ? 0.04 : 0.06);
    ramp(buses.sfx.gain, prefs.categories.gameplay ? prefs.gameplay : 0, 0.05);
    ramp(buses.ui.gain, prefs.categories.ui ? prefs.ui : 0, 0.05);
    ramp(buses.notif.gain, prefs.categories.notifications ? prefs.notifications : 0, 0.05);
    ramp(buses.amb.gain, active && prefs.categories.ambience ? prefs.ambience * 0.72 : 0, 0.35);
  }

  function ensureContext(force = false) {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) {
      if (!force) return null;          // only a touch, a click or a key may begin, see wake()
      // Mix with the music that somebody listens to, and keep quiet when the phone is muted.
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      const mine = ctx = new Ctor();
      buildGraph(ctx);
      ctx.onstatechange = () => { if (ctx === mine) catchUp(); };
    }
    resume();
    return ctx;
  }

  const quietly = promise => { if (promise && promise.catch) promise.catch(() => {}); };
  const resume = () => { if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') quietly(ctx.resume()); };
  function end() {
    stopAmbienceNodes();
    if (ctx && ctx.close && ctx.state !== 'closed') quietly(ctx.close());
    ctx = buses = null;
  }

  /* The sound that woke us could not be heard yet. */
  function catchUp() {
    if (ctx.state !== 'running') return;
    syncAmbience();
    if (last && !last.heard && Date.now() - last.at < LATE) play(last.name, { ...last.opts, bypassThrottle: true });
  }

  function unlock() {
    bindLifecycle();
    if (!enabled || prefs.muted) return false;
    try {
      if (!ensureContext(true)) return false;
      syncAmbience();
      return true;
    } catch (e) {
      stats.errors++;
      return false;
    }
  }

  /* A touch, a click or a key. Phone calls, the lock screen and other apps stop the sound later on, and some
   * versions of Safari leave the context dead after that, or say that it runs while its clock stands still.
   * So every touch looks after it, and if it does not start, there is a new one. The timer is short enough to
   * count as part of the touch. */
  function wake() {
    const had = ctx;
    if (!unlock() || !had || checking) return;
    const clock = had.currentTime;
    checking = true;
    setTimeout(() => {
      checking = false;
      if (ctx !== had || (had.state === 'running' && had.currentTime !== clock)) return;
      end();
      unlock();
    }, 400);
  }

  function bindUnlock() {
    if (typeof addEventListener !== 'function') return;
    for (const what of ['touchend', 'click', 'keydown']) addEventListener(what, wake, { capture: true, passive: true });
  }

  function bindLifecycle() {
    if (listenersBound || typeof document === 'undefined' || !document.addEventListener) return;
    listenersBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        if (ambience && buses) {
          const now = ctx.currentTime;
          buses.amb.gain.cancelScheduledValues(now);
          buses.amb.gain.setValueAtTime(buses.amb.gain.value, now);
          buses.amb.gain.linearRampToValueAtTime(0, now + 0.25);
        }
      } else {
        if (enabled && !prefs.muted) resume();
        applyGains(false);
        syncAmbience();
      }
    });
  }

  /* ---- 2. Organic tabletop synthesis primitives ------------------------------------------ */

  function busFor(category) {
    if (!buses) return null;
    if (category === 'ui') return buses.ui;
    if (category === 'notifications') return buses.notif;
    if (category === 'ambience') return buses.amb;
    return buses.sfx;
  }

  function nextVar(name) {
    const meta = C.SOUND_META[name] || { variations: 1 };
    const idx = C.pickVariation(meta.variations, lastVar.get(name));
    lastVar.set(name, idx);
    return idx;
  }

  function jitter(base, amount = 0.04) {
    return base * (1 + (Math.random() * 2 - 1) * amount);
  }

  function envNode(target, at, attack, length, level) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, level), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + length);
    g.connect(target);
    return g;
  }

  /* Pitched voice with optional pitch slide and harmonic warmth. */
  function tone(bus, at, freq, length, level, type = 'sine', toFreq = null, attack = 0.005) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (toFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, toFreq), at + length);
    const g = envNode(bus, at, attack, length, level);
    osc.connect(g);
    osc.start(at);
    osc.stop(at + attack + length + 0.03);
  }

  /* Filtered noise burst: wood knocks, dice clacks, card slides, linen rustles, pebbles. */
  function noiseBurst(bus, at, bufName, freq, length, level, q = 3.5, filterType = 'bandpass', toFreq = null, attack = 0.003) {
    const buf = buffers[bufName] || buffers.white;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const startOffset = Math.random() * Math.max(0.05, buf.duration - length - 0.1);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, at);
    if (toFreq) filter.frequency.exponentialRampToValueAtTime(Math.max(40, toFreq), at + length);
    filter.Q.value = q;
    const g = envNode(bus, at, attack, length, level);
    src.connect(filter);
    filter.connect(g);
    src.start(at, startOffset, length + attack + 0.05);
  }

  /* Struck hardwood marimba/kalimba bar: warm fundamental + damped woody overtone. */
  function woodNote(bus, at, freq, length, level) {
    tone(bus, at, freq, length, level, 'sine', null, 0.004);
    tone(bus, at, freq * 2.005, length * 0.42, level * 0.22, 'sine', null, 0.003);
    tone(bus, at, freq * 3.96, length * 0.16, level * 0.14, 'sine', null, 0.002);
    noiseBurst(bus, at, 'white', freq * 2.6, 0.018, level * 0.22, 6, 'bandpass');
  }

  /* Soft hollow wooden block knock (for building pieces, settling dice, wooden latches). */
  function woodKnock(bus, at, bodyFreq, level, crisp = 0.45) {
    tone(bus, at, bodyFreq, 0.095, level * 0.72, 'triangle', bodyFreq * 0.62, 0.002);
    noiseBurst(bus, at, 'white', bodyFreq * 3.1, 0.036, level * crisp, 5.2, 'bandpass');
    noiseBurst(bus, at, 'pink', bodyFreq * 6.5, 0.02, level * crisp * 0.4, 3.0, 'bandpass');
  }

  /* Warm coastal handbell/maritime chime (distinctive yet soft, never piercing). */
  function islandBell(bus, at, freq, length, level) {
    tone(bus, at, freq, length, level * 0.72, 'sine', null, 0.006);
    tone(bus, at, freq * 2.0, length * 0.65, level * 0.24, 'sine', null, 0.005);
    tone(bus, at, freq * 2.98, length * 0.35, level * 0.11, 'sine', null, 0.004);
    tone(bus, at, freq * 4.2, length * 0.18, level * 0.05, 'sine', null, 0.003);
  }

  /* Crisp parchment/cardstock brush. */
  function cardSlide(bus, at, length, level, pitch = 1) {
    noiseBurst(bus, at, 'pink', 1750 * pitch, length * 0.85, level * 0.9, 1.3, 'bandpass', 2600 * pitch, 0.012);
    noiseBurst(bus, at + length * 0.18, 'white', 3400 * pitch, length * 0.45, level * 0.32, 2.2, 'highpass', null, 0.008);
  }

  /* Single bone/ivory die click against hardwood board. */
  function dieClick(bus, at, intensity, pitchScale = 1) {
    const f = jitter(1550 * pitchScale, 0.22);
    noiseBurst(bus, at, 'white', f, 0.022, intensity * 0.75, 4.8, 'bandpass');
    noiseBurst(bus, at, 'white', f * 2.3, 0.014, intensity * 0.32, 6.0, 'bandpass');
    tone(bus, at, jitter(420 * pitchScale, 0.14), 0.032, intensity * 0.36, 'triangle', 220 * pitchScale, 0.001);
  }

  /* Soft ceramic/coin/shell clink. */
  function shellClink(bus, at, freq, level) {
    tone(bus, at, freq, 0.11, level * 0.42, 'sine', null, 0.001);
    tone(bus, at, freq * 1.49, 0.065, level * 0.25, 'sine', null, 0.001);
    noiseBurst(bus, at, 'white', freq * 1.8, 0.024, level * 0.45, 7.5, 'bandpass');
  }

  /* ---- 3. Full Sound Library (every requested gameplay, UI, and multiplayer cue) -------- */

  const SOUNDS = {
    /* Dice: shake/rattle, bounce, and double landing settle on wooden table */
    roll(bus, t, v) {
      const p = [0.94, 1.0, 1.08, 0.89][v];
      // Initial tumble in cup / hand
      dieClick(bus, t + 0.00, 0.55, p * 0.95);
      dieClick(bus, t + 0.048, 0.72, p * 1.06);
      dieClick(bus, t + 0.088, 0.62, p * 0.92);
      dieClick(bus, t + 0.132, 0.85, p * 1.12);
      // Bounces slowing down on wood
      dieClick(bus, t + 0.205, 0.78, p * 0.98);
      woodKnock(bus, t + 0.205, 190 * p, 0.26, 0.2);
      dieClick(bus, t + 0.285, 0.62, p * 1.05);
      dieClick(bus, t + 0.345, 0.48, p * 0.94);
      // Final settle taps
      dieClick(bus, t + 0.435, 0.54, p * 0.91);
      woodKnock(bus, t + 0.435, 170 * p, 0.32, 0.18);
      dieClick(bus, t + 0.495, 0.28, p * 1.02);
    },
    diceBounce(bus, t, v) {
      const p = [0.93, 1.0, 1.06, 0.97][v];
      dieClick(bus, t, 0.74, p);
      woodKnock(bus, t, 200 * p, 0.32, 0.25);
      dieClick(bus, t + 0.08, 0.42, p * 1.08);
    },
    diceLand(bus, t, v) {
      const p = [0.95, 1.0, 1.07, 0.91][v];
      woodKnock(bus, t, 175 * p, 0.52, 0.3);
      dieClick(bus, t + 0.008, 0.58, p * 0.96);
      dieClick(bus, t + 0.052, 0.26, p * 1.04);
    },

    /* Resources — Collecting (distinct organic timber, grain, clay, ore, sheep) */
    gainTimber(bus, t, v) {
      const p = [0.95, 1.0, 1.07][v];
      woodKnock(bus, t, 290 * p, 0.62, 0.38);
      woodNote(bus, t + 0.03, 392 * p, 0.24, 0.44);
      noiseBurst(bus, t + 0.01, 'pink', 900 * p, 0.06, 0.22, 2.5);
    },
    gainGrain(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      noiseBurst(bus, t, 'pink', 2600 * p, 0.14, 0.36, 1.6, 'bandpass', 3400 * p, 0.018);
      woodNote(bus, t + 0.025, 659 * p, 0.26, 0.38);
      woodNote(bus, t + 0.095, 784 * p, 0.22, 0.24);
    },
    gainClay(bus, t, v) {
      const p = [0.94, 1.0, 1.06][v];
      tone(bus, t, 185 * p, 0.14, 0.52, 'sine', 120 * p, 0.005);
      noiseBurst(bus, t, 'pink', 620 * p, 0.08, 0.42, 3.0);
      woodNote(bus, t + 0.04, 330 * p, 0.22, 0.36);
    },
    gainOre(bus, t, v) {
      const p = [0.96, 1.0, 1.08][v];
      shellClink(bus, t, 980 * p, 0.52);
      noiseBurst(bus, t, 'white', 2100 * p, 0.038, 0.28, 6.0);
      islandBell(bus, t + 0.04, 740 * p, 0.32, 0.30);
    },
    gainSheep(bus, t, v) {
      const p = [0.95, 1.0, 1.06][v];
      // Soft woven linen/wool brush + gentle pastoral pluck
      noiseBurst(bus, t, 'pink', 1350 * p, 0.15, 0.30, 1.2, 'bandpass', 950 * p, 0.025);
      woodNote(bus, t + 0.03, 523 * p, 0.26, 0.36);
    },
    gain(bus, t, v) {
      const base = [587, 659, 698][v];
      woodNote(bus, t, base, 0.22, 0.46);
      woodNote(bus, t + 0.075, base * 1.25, 0.28, 0.46);
    },

    /* Resources — Spending (softer, slightly lower tactile placement) */
    spendTimber(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      woodKnock(bus, t, 230 * p, 0.44, 0.28);
      noiseBurst(bus, t, 'pink', 760 * p, 0.05, 0.20, 2.8);
    },
    spendGrain(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      noiseBurst(bus, t, 'pink', 2100 * p, 0.095, 0.28, 1.5, 'bandpass', 1400 * p, 0.014);
    },
    spendClay(bus, t, v) {
      const p = [0.95, 1.0, 1.04][v];
      tone(bus, t, 155 * p, 0.11, 0.36, 'sine', 95 * p, 0.004);
      noiseBurst(bus, t, 'pink', 480 * p, 0.06, 0.28, 3.2);
    },
    spendOre(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      shellClink(bus, t, 760 * p, 0.34);
    },
    spendSheep(bus, t, v) {
      const p = [0.95, 1.0, 1.05][v];
      noiseBurst(bus, t, 'pink', 1100 * p, 0.11, 0.26, 1.3, 'bandpass', 720 * p, 0.016);
    },

    /* Building pieces */
    buildRoad(bus, t, v) {
      const p = [0.94, 1.0, 1.06, 0.91][v];
      noiseBurst(bus, t, 'pink', 820 * p, 0.045, 0.30, 2.4);
      woodKnock(bus, t + 0.025, 250 * p, 0.72, 0.45);
      woodNote(bus, t + 0.06, 330 * p, 0.12, 0.20);
    },
    buildOutpost(bus, t, v) {
      const p = [0.95, 1.0, 1.06][v];
      woodKnock(bus, t, 195 * p, 0.78, 0.48);
      woodKnock(bus, t + 0.115, 275 * p, 0.62, 0.38);
      woodNote(bus, t + 0.12, 440 * p, 0.22, 0.30);
    },
    buildHaven(bus, t, v) {
      const p = [0.96, 1.0, 1.04][v];
      // Solid stone/timber foundation + higher gable + warm harbor chime
      tone(bus, t, 118 * p, 0.22, 0.58, 'triangle', 76 * p, 0.004);
      noiseBurst(bus, t, 'pink', 480 * p, 0.12, 0.48, 2.6);
      woodKnock(bus, t + 0.10, 240 * p, 0.66, 0.42);
      woodKnock(bus, t + 0.19, 320 * p, 0.52, 0.36);
      islandBell(bus, t + 0.16, 523 * p, 0.55, 0.28);
    },
    build(bus, t, v) { SOUNDS.buildOutpost(bus, t, v); },

    /* Development cards */
    buyCard(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      cardSlide(bus, t, 0.13, 0.55, p);
      cardSlide(bus, t + 0.09, 0.08, 0.35, p * 1.15);
      woodNote(bus, t + 0.11, 587 * p, 0.22, 0.26);
    },
    drawCard(bus, t, v) { SOUNDS.buyCard(bus, t, v); },
    playCard(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      cardSlide(bus, t, 0.10, 0.50, p * 1.1);
      woodNote(bus, t + 0.06, 523 * p, 0.22, 0.34);
      woodNote(bus, t + 0.14, 784 * p, 0.32, 0.34);
    },
    cardScout(bus, t, v) {
      const p = v ? 1.05 : 1.0;
      cardSlide(bus, t, 0.10, 0.46, p);
      noiseBurst(bus, t + 0.05, 'pink', 1100 * p, 0.18, 0.24, 2.2, 'bandpass', 580 * p, 0.03);
      tone(bus, t + 0.10, 294 * p, 0.28, 0.26, 'triangle', 220 * p, 0.015);
    },
    cardBuilder(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.09, 0.42, p);
      woodKnock(bus, t + 0.08, 230 * p, 0.62, 0.4);
      woodKnock(bus, t + 0.19, 290 * p, 0.58, 0.38);
    },
    cardSurge(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.10, 0.42, p);
      [440, 554, 659].forEach((f, i) => woodNote(bus, t + 0.08 + i * 0.075, f * p, 0.26, 0.34));
    },
    cardGuard(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.09, 0.40, p);
      tone(bus, t + 0.06, 165 * p, 0.28, 0.38, 'triangle', 147 * p, 0.01);
      islandBell(bus, t + 0.09, 392 * p, 0.55, 0.36);
    },
    cardMarketday(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.09, 0.42, p);
      shellClink(bus, t + 0.08, 1047 * p, 0.46);
      shellClink(bus, t + 0.16, 1319 * p, 0.42);
      islandBell(bus, t + 0.14, 784 * p, 0.42, 0.26);
    },
    card(bus, t, v) { SOUNDS.buyCard(bus, t, v); },

    /* Trading */
    tradeOfferSend(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.11, 0.42, p);
      woodNote(bus, t + 0.07, 440 * p, 0.20, 0.30);
      woodNote(bus, t + 0.14, 523 * p, 0.24, 0.32);
    },
    tradeOfferRecv(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      islandBell(bus, t, 587 * p, 0.42, 0.34);
      islandBell(bus, t + 0.13, 784 * p, 0.52, 0.32);
    },
    /* Two optional calls that nobody mixes up: low drums and a conch for your turn, three high shells for an offer. */
    cueTurn(bus, t) {
      woodKnock(bus, t, 150, 0.50, 0.15);
      woodKnock(bus, t + 0.13, 150, 0.50, 0.15);
      tone(bus, t + 0.26, 196, 0.44, 0.34, 'triangle', 294, 0.06);
    },
    cueOffer(bus, t) {
      for (const [i, freq] of [1568, 1976, 2349].entries()) shellClink(bus, t + i * 0.075, freq, 0.34);
    },
    tradeAccept(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      woodNote(bus, t, 523 * p, 0.20, 0.38);
      woodNote(bus, t + 0.09, 659 * p, 0.28, 0.40);
      shellClink(bus, t + 0.11, 1175 * p, 0.22);
    },
    tradeReject(bus, t, v) {
      const p = v ? 0.96 : 1.0;
      woodKnock(bus, t, 210 * p, 0.42, 0.22);
      woodKnock(bus, t + 0.105, 165 * p, 0.38, 0.18);
    },
    tradeCancel(bus, t, v) {
      cardSlide(bus, t, 0.09, 0.34, v ? 0.9 : 0.85);
    },
    marketTrade(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      woodKnock(bus, t, 240 * p, 0.44, 0.3);
      shellClink(bus, t + 0.03, 1175 * p, 0.48);
      shellClink(bus, t + 0.11, 1480 * p, 0.42);
      woodNote(bus, t + 0.10, 659 * p, 0.28, 0.32);
    },
    trade(bus, t, v) {
      const p = [0.96, 1.0, 1.05][v];
      shellClink(bus, t, 1047 * p, 0.44);
      woodNote(bus, t + 0.03, 587 * p, 0.24, 0.34);
      shellClink(bus, t + 0.12, 1319 * p, 0.42);
      woodNote(bus, t + 0.14, 784 * p, 0.30, 0.36);
    },

    /* Raider & stealing */
    raider(bus, t, v) {
      const p = [0.95, 1.0, 1.04][v];
      // Deep taut hand drum + coastal low horn
      tone(bus, t, 128 * p, 0.34, 0.72, 'sine', 58 * p, 0.008);
      noiseBurst(bus, t, 'pink', 320 * p, 0.16, 0.40, 2.0);
      tone(bus, t + 0.15, 112 * p, 0.30, 0.56, 'sine', 54 * p, 0.008);
      tone(bus, t + 0.20, 220 * p, 0.48, 0.26, 'triangle', 148 * p, 0.04);
    },
    raiderMove(bus, t, v) {
      const p = [0.95, 1.0, 1.05][v];
      noiseBurst(bus, t, 'pink', 480 * p, 0.14, 0.36, 1.8, 'bandpass', 280 * p, 0.02);
      woodKnock(bus, t + 0.11, 145 * p, 0.68, 0.25);
    },
    steal(bus, t, v) {
      const p = [0.96, 1.0, 1.06][v];
      cardSlide(bus, t, 0.10, 0.52, p * 1.15);
      woodNote(bus, t + 0.09, 349 * p, 0.22, 0.34);
    },
    robbed(bus, t, v) {
      const p = v ? 0.96 : 1.0;
      cardSlide(bus, t, 0.10, 0.50, 0.85 * p);
      tone(bus, t + 0.05, 294 * p, 0.22, 0.34, 'triangle', 220 * p, 0.01);
      tone(bus, t + 0.18, 220 * p, 0.30, 0.32, 'triangle', 175 * p, 0.01);
    },
    discard(bus, t, v) {
      const p = [0.95, 1.0, 1.05][v];
      cardSlide(bus, t, 0.12, 0.46, 0.88 * p);
      cardSlide(bus, t + 0.07, 0.11, 0.36, 0.82 * p);
      woodKnock(bus, t + 0.14, 165 * p, 0.28, 0.15);
    },

    /* Turns — turnStart is intentionally warm & unmistakable as a notification */
    turnStart(bus, t, v) {
      const p = v ? 1.02 : 1.0;
      islandBell(bus, t, 523.25 * p, 0.65, 0.42);
      woodNote(bus, t + 0.02, 523.25 * p, 0.46, 0.28);
      islandBell(bus, t + 0.16, 783.99 * p, 0.80, 0.44);
      woodNote(bus, t + 0.18, 783.99 * p, 0.52, 0.24);
    },
    turnEnd(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      woodKnock(bus, t, 240 * p, 0.34, 0.26);
      woodNote(bus, t + 0.05, 392 * p, 0.20, 0.22);
    },
    turn(bus, t, v) { SOUNDS.turnStart(bus, t, v); },

    /* Achievements / victory points */
    award(bus, t, v) {
      const p = v ? 1.02 : 1.0;
      [523.25, 659.25, 783.99].forEach((f, i) => woodNote(bus, t + i * 0.095, f * p, 0.34, 0.36));
      islandBell(bus, t + 0.24, 1046.5 * p, 0.82, 0.34);
    },
    awardRival(bus, t, v) {
      const p = v ? 1.02 : 1.0;
      woodNote(bus, t, 392 * p, 0.28, 0.26);
      woodNote(bus, t + 0.12, 493.88 * p, 0.34, 0.26);
    },

    /* Game start, win, lose */
    newGame(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      // Softly tumbling pieces onto board + crisp deck shuffle + welcoming fifth
      cardSlide(bus, t, 0.14, 0.38, p);
      woodKnock(bus, t + 0.06, 220 * p, 0.36, 0.3);
      woodKnock(bus, t + 0.12, 290 * p, 0.32, 0.3);
      cardSlide(bus, t + 0.13, 0.14, 0.34, p * 1.1);
      islandBell(bus, t + 0.22, 392 * p, 0.52, 0.32);
      islandBell(bus, t + 0.34, 523.25 * p, 0.72, 0.36);
    },
    win(bus, t) {
      // Warm acoustic tabletop fanfare (marimba + island bells)
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        woodNote(bus, t + i * 0.115, f, 0.42, 0.40);
      });
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        islandBell(bus, t + 0.48 + i * 0.015, f, 1.35, 0.22);
      });
    },
    lose(bus, t) {
      // Gentle, dignified sunset cadence
      [440, 392, 349.23, 293.66].forEach((f, i) => {
        woodNote(bus, t + i * 0.17, f, 0.44, 0.30);
      });
      islandBell(bus, t + 0.52, 293.66, 1.15, 0.26);
    },

    /* Invalid actions / insufficient resources (dull wood thud — never harsh buzzer) */
    error(bus, t, v) {
      const p = [0.96, 1.0, 1.04][v];
      woodKnock(bus, t, 175 * p, 0.46, 0.20);
      tone(bus, t + 0.085, 165 * p, 0.16, 0.28, 'triangle', 132 * p, 0.008);
    },

    /* Multiplayer room cues */
    playerJoin(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      woodKnock(bus, t, 200 * p, 0.30, 0.25); // footstep on wooden pier
      islandBell(bus, t + 0.06, 523.25 * p, 0.46, 0.28);
      islandBell(bus, t + 0.17, 659.25 * p, 0.58, 0.30);
    },
    playerLeave(bus, t, v) {
      const p = v ? 0.97 : 1.0;
      islandBell(bus, t, 523.25 * p, 0.42, 0.24);
      islandBell(bus, t + 0.15, 392 * p, 0.52, 0.22);
    },
    playerReconnect(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      islandBell(bus, t, 440 * p, 0.36, 0.26);
      islandBell(bus, t + 0.11, 587.33 * p, 0.52, 0.30);
    },
    notify(bus, t, v) {
      const p = v ? 1.03 : 1.0;
      islandBell(bus, t, 659.25 * p, 0.44, 0.30);
    },

    /* Subtle tactile Interface sounds */
    click(bus, t, v) {
      const p = [0.92, 1.0, 1.08, 0.96][v];
      noiseBurst(bus, t, 'white', 1750 * p, 0.02, 0.30, 6.5);
      tone(bus, t, 310 * p, 0.036, 0.22, 'triangle', 190 * p, 0.001);
    },
    menuOpen(bus, t, v) {
      const p = v ? 1.04 : 1.0;
      cardSlide(bus, t, 0.09, 0.30, p);
      woodNote(bus, t + 0.02, 440 * p, 0.13, 0.16);
    },
    menuClose(bus, t, v) {
      const p = v ? 0.94 : 0.9;
      cardSlide(bus, t, 0.08, 0.24, p);
      woodNote(bus, t + 0.02, 349 * p, 0.11, 0.14);
    },
    select(bus, t, v) {
      const p = [0.94, 1.0, 1.07, 0.97][v];
      noiseBurst(bus, t, 'white', 2200 * p, 0.022, 0.24, 5.8);
      woodNote(bus, t, 620 * p, 0.08, 0.18);
    },
    toggleOn(bus, t) {
      woodKnock(bus, t, 340, 0.30, 0.35);
      woodNote(bus, t + 0.03, 523, 0.10, 0.16);
    },
    toggleOff(bus, t) {
      woodKnock(bus, t, 260, 0.28, 0.28);
      woodNote(bus, t + 0.03, 392, 0.10, 0.14);
    },
    confirm(bus, t) {
      woodNote(bus, t, 493.88, 0.13, 0.24);
      woodNote(bus, t + 0.06, 659.25, 0.18, 0.26);
    },
    cancel(bus, t) {
      woodNote(bus, t, 392, 0.10, 0.20);
      woodNote(bus, t + 0.055, 311, 0.13, 0.18);
    }
  };

  /* ---- 4. Optional Island Ambience (ocean, wind, seabirds, harbor wood) ----------------- */

  function scheduleSeabird() {
    if (!ambience || !ctx || !buses) return;
    const waitMs = 9000 + Math.random() * 14000;
    ambience.birdTimer = setTimeout(() => {
      if (!ambience || !ctx) return;
      if (ctx.state === 'running' && enabled && !prefs.muted && prefs.categories.ambience && !document.hidden) {
        try { playSeabird(ctx.currentTime + 0.05); } catch (e) { /* silent */ }
      }
      scheduleSeabird();
    }, waitMs);
  }

  function playSeabird(at) {
    const pan = (Math.random() * 1.4 - 0.7);
    const dest = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = dest || buses.amb;
    if (dest) { dest.pan.value = pan; dest.connect(buses.amb); }

    const calls = Math.random() < 0.55 ? 2 : 1;
    const baseFreq = 1900 + Math.random() * 550;
    for (let i = 0; i < calls; i++) {
      const start = at + i * (0.28 + Math.random() * 0.12);
      const dur = 0.26 + Math.random() * 0.16;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * (i ? 0.92 : 1), start);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.18, start + dur * 0.35);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.68, start + dur);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = baseFreq * 0.95;
      filter.Q.value = 3.2;

      const g = envNode(out, start, 0.05, dur, 0.055 + Math.random() * 0.025);
      osc.connect(filter);
      filter.connect(g);
      osc.start(start);
      osc.stop(start + dur + 0.1);
    }
  }

  function scheduleHarborCreak() {
    if (!ambience || !ctx || !buses) return;
    const waitMs = 12000 + Math.random() * 16000;
    ambience.creakTimer = setTimeout(() => {
      if (!ambience || !ctx) return;
      if (ctx.state === 'running' && enabled && !prefs.muted && prefs.categories.ambience && !document.hidden) {
        try { playHarborCreak(ctx.currentTime + 0.05); } catch (e) { /* silent */ }
      }
      scheduleHarborCreak();
    }, waitMs);
  }

  function playHarborCreak(at) {
    const dest = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = dest || buses.amb;
    if (dest) { dest.pan.value = Math.random() * 1.2 - 0.6; dest.connect(buses.amb); }
    const dur = 0.65 + Math.random() * 0.55;
    // Soft wooden pier/ship timber friction + gentle water lap
    const startFreq = 190 + Math.random() * 90;
    noiseBurst(out, at, 'pink', startFreq, dur, 0.11, 9.0, 'bandpass', startFreq * 0.72, 0.12);
    noiseBurst(out, at + 0.08, 'brown', 320, dur * 0.9, 0.10, 1.4, 'lowpass', 180, 0.15);
  }

  function startAmbienceNodes() {
    if (ambience || !ctx || !buses || !buffers) return;
    const sources = [];
    const nodes = [];

    // 1. Ocean surf layer A (deep rolling body)
    const oceanA = ctx.createBufferSource();
    oceanA.buffer = buffers.brown;
    oceanA.loop = true;
    const oceanAFilt = ctx.createBiquadFilter();
    oceanAFilt.type = 'lowpass';
    oceanAFilt.frequency.value = 340;
    const oceanAGain = ctx.createGain();
    oceanAGain.gain.value = 0.42;

    const swellLfoA = ctx.createOscillator();
    swellLfoA.frequency.value = 0.11; // ~9s wave cycle
    const swellDepthA = ctx.createGain();
    swellDepthA.gain.value = 210;
    swellLfoA.connect(swellDepthA);
    swellDepthA.connect(oceanAFilt.frequency);

    const swellAmpA = ctx.createGain();
    swellAmpA.gain.value = 0.16;
    swellLfoA.connect(swellAmpA);
    swellAmpA.connect(oceanAGain.gain);

    oceanA.connect(oceanAFilt);
    oceanAFilt.connect(oceanAGain);
    oceanAGain.connect(buses.amb);

    // 2. Ocean surf wash layer B (softer foam crest, out of phase)
    const oceanB = ctx.createBufferSource();
    oceanB.buffer = buffers.pink;
    oceanB.loop = true;
    const oceanBFilt = ctx.createBiquadFilter();
    oceanBFilt.type = 'bandpass';
    oceanBFilt.frequency.value = 620;
    oceanBFilt.Q.value = 0.65;
    const oceanBGain = ctx.createGain();
    oceanBGain.gain.value = 0.15;

    const swellLfoB = ctx.createOscillator();
    swellLfoB.frequency.value = 0.083; // ~12s cycle for non-repetitive ebb
    const swellDepthB = ctx.createGain();
    swellDepthB.gain.value = 320;
    swellLfoB.connect(swellDepthB);
    swellDepthB.connect(oceanBFilt.frequency);

    const swellAmpB = ctx.createGain();
    swellAmpB.gain.value = 0.09;
    swellLfoB.connect(swellAmpB);
    swellAmpB.connect(oceanBGain.gain);

    oceanB.connect(oceanBFilt);
    oceanBFilt.connect(oceanBGain);
    oceanBGain.connect(buses.amb);

    // 3. Gentle coastal breeze
    const wind = ctx.createBufferSource();
    wind.buffer = buffers.pink;
    wind.loop = true;
    const windFilt = ctx.createBiquadFilter();
    windFilt.type = 'bandpass';
    windFilt.frequency.value = 360;
    windFilt.Q.value = 1.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.12;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.06;
    const windDepth = ctx.createGain();
    windDepth.gain.value = 150;
    windLfo.connect(windDepth);
    windDepth.connect(windFilt.frequency);

    wind.connect(windFilt);
    windFilt.connect(windGain);
    windGain.connect(buses.amb);

    [oceanA, oceanB, wind, swellLfoA, swellLfoB, windLfo].forEach(s => { s.start(); sources.push(s); });
    nodes.push(oceanAFilt, oceanAGain, oceanBFilt, oceanBGain, windFilt, windGain, swellDepthA, swellAmpA, swellDepthB, swellAmpB, windDepth);

    ambience = { sources, nodes, birdTimer: null, creakTimer: null };
    scheduleSeabird();
    scheduleHarborCreak();
  }

  function stopAmbienceNodes() {
    if (!ambience) return;
    clearTimeout(ambience.birdTimer);
    clearTimeout(ambience.creakTimer);
    for (const s of ambience.sources) {
      try { s.stop(); } catch (e) { /* already stopped */ }
      try { s.disconnect(); } catch (e) { /* noop */ }
    }
    for (const n of ambience.nodes) {
      try { n.disconnect(); } catch (e) { /* noop */ }
    }
    ambience = null;
  }

  function syncAmbience() {
    const want = enabled && !prefs.muted && prefs.categories.ambience && prefs.ambience > 0 && prefs.master > 0;
    if (want && ctx && ctx.state === 'running') {
      startAmbienceNodes();
      applyGains(false);
    } else if (!want && ambience) {
      applyGains(false);
      // Allow smooth fade-out before tearing down loop nodes
      setTimeout(() => {
        const stillOff = !(enabled && !prefs.muted && prefs.categories.ambience && prefs.ambience > 0 && prefs.master > 0);
        if (stillOff) stopAmbienceNodes();
      }, 420);
    }
  }

  /* ---- 5. Playback API ------------------------------------------------------------------ */

  function clearPending() {
    while (pendingTimers.length) clearTimeout(pendingTimers.pop());
  }

  function record(name, category, variation) {
    stats.played.push({ name, category, variation, at: Date.now() });
    if (stats.played.length > 80) stats.played.shift();
  }

  function play(name, opts = {}) {
    const meta = C.SOUND_META[name];
    if (!meta || !Object.prototype.hasOwnProperty.call(SOUNDS, name)) return false;
    const gain = C.effectiveGain(prefs, meta.category, enabled);
    if (gain <= 0 && !opts.ignoreGate) {
      stats.skipped++;
      return false;
    }
    const nowMs = Date.now();
    if (!opts.bypassThrottle && !throttle.canPlay(name, nowMs, meta)) {
      stats.skipped++;
      return false;
    }
    const variation = nextVar(name);
    record(name, meta.category, variation);
    last = { name, opts, at: nowMs, heard: false };
    try {
      const c = ensureContext(!!opts.forceUnlock);
      if (!c || !buses || c.state !== 'running') return false;      // or they would all come at once afterwards
      const bus = busFor(meta.category);
      const localGain = c.createGain();
      localGain.gain.value = meta.gain * (opts.gainScale || 1);
      localGain.connect(bus);
      SOUNDS[name](localGain, c.currentTime + 0.012, variation);
      return last.heard = true;
    } catch (e) {
      stats.errors++;
      return false;
    }
  }

  function scheduleSound(name, delayMs, opts) {
    if (!delayMs || delayMs <= 0) return play(name, opts);
    const id = setTimeout(() => {
      const idx = pendingTimers.indexOf(id);
      if (idx >= 0) pendingTimers.splice(idx, 1);
      play(name, opts);
    }, delayMs);
    pendingTimers.push(id);
    return true;
  }

  function playEvents(events, context = {}) {
    if (!Array.isArray(events) || !events.length) {
      if (!(context.action && context.action.type === 'cancelTrade')) return [];
    }
    // Suppress duplicate log-driven events across reconnect snapshots
    const freshLog = Array.isArray(context.freshLog)
      ? context.freshLog.filter(e => !e || tracker.shouldPlayEvent(e.id))
      : [];
    const plan = C.planGameSounds(events, { ...context, freshLog });
    for (const item of plan) scheduleSound(item.sound, item.delayMs);
    return plan;
  }

  /* See planCue() in audioConfig.js. The switch for it is a setting of the game. */
  function playCue(events, context) {
    const cue = C.planCue(events, context);
    return !!cue && scheduleSound(cue.sound, cue.delayMs);
  }

  function playMultiplayer(type, dedupeKey) {
    const map = {
      join: 'playerJoin',
      leave: 'playerLeave',
      reconnect: 'playerReconnect'
    };
    const sound = map[type];
    if (!sound) return false;
    if (!tracker.shouldPlayKey(dedupeKey || type, Date.now())) {
      stats.skipped++;
      return false;
    }
    return play(sound);
  }

  function playUI(name) {
    return play(name);
  }

  function preview(target) {
    unlock();
    if (target === 'ambience') {
      // Audition a short coastal surf & distant gull phrase regardless of continuous toggle
      try {
        const c = ensureContext(true);
        if (!c || !buses || !buffers) return false;
        const g = c.createGain();
        g.gain.value = Math.max(0.28, prefs.ambience * 0.9);
        g.connect(buses.master);
        const now = c.currentTime + 0.02;
        noiseBurst(g, now, 'brown', 380, 1.8, 0.72, 1.1, 'lowpass', 180, 0.35);
        noiseBurst(g, now + 0.15, 'pink', 680, 1.4, 0.24, 0.8, 'bandpass', 420, 0.4);
        record('ambiencePreview', 'ambience', 0);
        // Subtle distant gull
        const osc = c.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2100, now + 0.55);
        osc.frequency.exponentialRampToValueAtTime(2420, now + 0.68);
        osc.frequency.exponentialRampToValueAtTime(1520, now + 0.92);
        const gg = envNode(g, now + 0.55, 0.06, 0.36, 0.08);
        osc.connect(gg);
        osc.start(now + 0.55);
        osc.stop(now + 1.0);
        return true;
      } catch (e) {
        stats.errors++;
        return false;
      }
    }
    const categorySamples = {
      gameplay: 'buildHaven',
      ui: 'select',
      notifications: 'turnStart'
    };
    const sound = categorySamples[target] || target;
    return play(sound, { forceUnlock: true, bypassThrottle: true });
  }

  /* ---- 6. Settings API ------------------------------------------------------------------ */

  function getSettings() {
    return { ...prefs, categories: { ...prefs.categories } };
  }

  function setSettings(patch) {
    if (!patch || typeof patch !== 'object') return getSettings();
    const merged = {
      ...prefs,
      ...patch,
      categories: { ...prefs.categories, ...(patch.categories || {}) }
    };
    prefs = C.save(merged);
    if (patch.muted !== undefined) enabled = !prefs.muted;
    applyGains(false);
    syncAmbience();
    return getSettings();
  }

  function setVolume(channel, value) {
    if (!['master', 'gameplay', 'ui', 'ambience', 'notifications'].includes(channel)) return getSettings();
    return setSettings({ [channel]: C.clamp(value, 0, 1) });
  }

  function setCategoryEnabled(category, on) {
    if (!C.CATEGORIES.includes(category)) return getSettings();
    return setSettings({ categories: { [category]: !!on } });
  }

  function setMuted(muted) {
    const next = !!muted;
    enabled = !next;
    return setSettings({ muted: next });
  }

  function resetSettings() {
    clearPending();
    prefs = C.save(C.cloneDefaults());
    enabled = !prefs.muted;
    applyGains(false);
    syncAmbience();
    return getSettings();
  }

  function beginSession(id, latestLogId = 0) {
    clearPending();
    tracker.enterSession(id, latestLogId);
  }

  bindUnlock();

  IT.Audio = {
    setEnabled(on) {
      enabled = !!on;
      if (prefs.muted === enabled) {
        prefs = C.save({ ...prefs, muted: !enabled });
      }
      if (!enabled) end();          // a phone saves its battery
      applyGains(false);
      syncAmbience();
    },
    isEnabled() { return enabled && !prefs.muted; },
    unlock,
    play,
    playEvents,
    playCue,
    playMultiplayer,
    playUI,
    preview,
    getSettings,
    setSettings,
    setVolume,
    setCategoryEnabled,
    setMuted,
    resetSettings,
    syncAmbience,
    beginSession,
    getDebugInfo() {
      return {
        enabled: enabled && !prefs.muted,
        contextState: ctx ? ctx.state : 'uninitialized',
        ambienceActive: !!ambience,
        buffersReady: !!buffers,
        settings: getSettings(),
        activeVoices: throttle.activeCount(Date.now()),
        playedCount: stats.played.length,
        recentSounds: stats.played.slice(-20),
        skipped: stats.skipped,
        errors: stats.errors
      };
    },
    resetDebug() {
      stats.played.length = 0;
      stats.skipped = 0;
      stats.errors = 0;
      throttle.reset();
      tracker.reset();
    }
  };
})(globalThis.IT = globalThis.IT || {});
