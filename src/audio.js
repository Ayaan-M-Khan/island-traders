/* audio.js: every sound is synthesised with WebAudio, so there are no files to load.
 *
 * Sound is decoration: nothing here may ever throw, whether WebAudio is missing, blocked by the
 * browser or simply broken.
 *
 * Browsers, and iPhones above all, let a page make sound only after a touch, a click or a key. So
 * every one of those goes through wake(). It makes the AudioContext, and looks after it later on: a
 * phone call, the lock screen or another app stops it. Some versions of Safari leave it dead after
 * that, or say that it runs while its clock stands still. Then there is a new one. A sound that is
 * due while nothing can be heard is dropped, so that they do not all come at once afterwards.
 */
(function (IT) {
  'use strict';

  const LOUDEST = 0.62;                 // the master gain at volume 10
  const STEP = 3;                       // decibels between one volume and the next
  const LATE = 700;                     // milliseconds after which a sound no longer fits what is seen
  let enabled = true, volume = 7;
  let ctx = null, master = null, noise = null;
  let last = null, checking = false;    // the last sound that was asked for: { name, at }

  /* Ears hear in proportion, so equal steps of the slider are equal factors rather than equal amounts. */
  const gain = () => LOUDEST * 10 ** ((volume - 10) * STEP / 20);

  /* Several sounds at once can be more than a speaker takes. What is above 0.7 is bent softly, and never
   * gets beyond 1. Everything else passes through unchanged. */
  function limiter() {
    const shaper = ctx.createWaveShaper(), most = 4, points = 4097;
    const bend = x => (x < 0.7 ? x : 0.7 + 0.3 * Math.tanh((x - 0.7) / 0.3));
    shaper.curve = Float32Array.from({ length: points }, (_, i) => {
      const x = (i / (points - 1) * 2 - 1) * most;
      return Math.sign(x) * bend(Math.abs(x));
    });
    const before = ctx.createGain();    // the curve is read from -1 to 1
    before.gain.value = 1 / most;
    before.connect(shaper);
    shaper.connect(ctx.destination);
    return before;
  }

  function begin() {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    end();
    if (!Ctor) return;
    // Mix with the music that somebody listens to, and keep quiet when the phone is muted.
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    const mine = ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = gain();
    master.connect(limiter());
    ctx.onstatechange = () => { if (ctx === mine) catchUp(); };
  }
  function end() {
    if (ctx && ctx.state !== 'closed') quietly(ctx.close());
    ctx = noise = null;
  }
  const quietly = promise => { if (promise && promise.catch) promise.catch(() => {}); };
  const resume = () => { if (ctx && ctx.state !== 'running') quietly(ctx.resume()); };

  /* A touch, a click or a key. The timer is short enough to count as part of it. */
  function wake() {
    if (!enabled) return;
    try {
      if (!ctx) return begin();
      resume();
      if (checking) return;
      const mine = ctx, clock = ctx.currentTime;
      checking = true;
      setTimeout(() => {
        checking = false;
        if (ctx !== mine || (ctx.state === 'running' && ctx.currentTime !== clock)) return;
        try { begin(); } catch (e) { ctx = null; }
      }, 400);
    } catch (e) { ctx = null; }
  }

  /* The sound that woke us could not be heard yet. */
  function catchUp() {
    if (ctx.state === 'running' && last && !last.heard && Date.now() - last.at < LATE) play(last.name);
  }

  function play(name) {
    if (!enabled || !Object.prototype.hasOwnProperty.call(SOUNDS, name)) return;
    last = { name, at: Date.now(), heard: false };
    try {
      if (!ctx || ctx.state !== 'running') return;
      SOUNDS[name](ctx.currentTime + 0.01);
      last.heard = true;
    } catch (e) { /* stay silent */ }
  }

  /* Connect source -> envelope -> speakers: a fast attack, then an exponential fade. */
  function strike(source, input, at, length, level) {
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(level, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, at + length);
    input.connect(env);
    env.connect(master);
    source.start(at);
    source.stop(at + length + 0.02);
  }

  /* One pitched note. `to` makes the pitch slide there over the note. */
  function tone(at, freq, length, level, type, to) {
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length);
    strike(osc, osc, at, length, level);
  }

  /* A struck wooden bar: the note plus a short, quieter overtone two octaves up. */
  function marimba(at, freq, length, level) {
    tone(at, freq, length, level);
    tone(at, freq * 3.93, length * 0.25, level * 0.22);
  }

  /* A burst of filtered noise: clicks, knocks, rattles and shells. */
  function tap(at, freq, length, level, q) {
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.25), ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q || 5;
    src.connect(filter);
    strike(src, filter, at, length, level);
  }

  /* Each entry schedules its notes from time t (seconds on the audio clock). */
  const SOUNDS = {
    roll(t) { // two dice clattering, slowing down
      [0, 0.05, 0.09, 0.15, 0.21, 0.3].forEach((d, i) =>
        tap(t + d, 1300 + Math.random() * 1400, 0.05, 1.2 - i * 0.12, 4));
    },
    gain(t) { marimba(t, 659, 0.22, 0.6); marimba(t + 0.08, 880, 0.28, 0.6); },
    build(t) { // two knocks of wood
      tap(t, 520, 0.08, 1.4, 6); tone(t, 180, 0.12, 0.7, 'triangle', 110);
      tap(t + 0.12, 700, 0.08, 1.1, 6); tone(t + 0.12, 240, 0.12, 0.5, 'triangle', 150);
    },
    trade(t) { // shells changing hands
      tap(t, 3200, 0.07, 1, 12); marimba(t + 0.02, 587, 0.2, 0.5);
      tap(t + 0.11, 3900, 0.07, 0.8, 12); marimba(t + 0.13, 784, 0.25, 0.5);
    },
    card(t) { tap(t, 2400, 0.12, 0.7, 1.2); marimba(t + 0.08, 988, 0.22, 0.4); },
    raider(t) { // low drum and a falling horn
      tone(t, 130, 0.3, 0.9, 'sine', 60);
      tone(t + 0.16, 220, 0.4, 0.35, 'triangle', 155);
    },
    turn(t) { marimba(t, 523, 0.5, 0.5); marimba(t + 0.14, 784, 0.6, 0.4); },
    error(t) { tone(t, 220, 0.11, 0.45, 'triangle'); tone(t + 0.1, 175, 0.16, 0.45, 'triangle'); },
    win(t) { // short fanfare: a rising arpeggio, then the chord
      [523, 659, 784].forEach((f, i) => marimba(t + i * 0.12, f, 0.3, 0.6));
      [523, 659, 784, 1047].forEach(f => marimba(t + 0.42, f, 0.9, 0.35));
    },
    click(t) { tap(t, 1800, 0.03, 0.6, 8); }
  };

  for (const what of ['touchend', 'click', 'keydown']) addEventListener(what, wake, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });

  IT.Audio = {
    setEnabled(on) {
      enabled = !!on;
      if (!enabled) end(); else if (navigator.userActivation && navigator.userActivation.isActive) wake();
    },
    isEnabled: () => enabled,
    /* 1 to 10 */
    setVolume(n) { volume = n; if (ctx) master.gain.value = gain(); },
    getVolume: () => volume,
    play
  };
})(globalThis.IT = globalThis.IT || {});
