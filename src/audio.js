/* audio.js: every sound is synthesised with WebAudio, so there are no files to load.
 *
 * Sound is decoration: nothing here may ever throw, whether WebAudio is missing, blocked
 * by the browser or simply broken. The AudioContext is made on the first play() that
 * follows a click or key press, which is what autoplay rules ask for.
 */
(function (IT) {
  'use strict';

  const LOUDEST = 0.45;                 // the master gain at volume 10
  let enabled = true, volume = 7;
  let ctx = null, master = null, noise = null;

  function context() {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctor) return null;
    if (!ctx) {
      // Where the browser can tell us there has been no gesture yet, wait for one.
      const activation = globalThis.navigator && globalThis.navigator.userActivation;
      if (activation && !activation.hasBeenActive) return null;
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = gain();
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      const resumed = ctx.resume();
      if (resumed && resumed.catch) resumed.catch(() => {});
    }
    return ctx;
  }

  /* Ears hear in proportion, so equal steps of the slider are equal factors rather than equal amounts. */
  const gain = () => LOUDEST * (volume / 10) ** 2;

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

  IT.Audio = {
    setEnabled(on) { enabled = !!on; },
    isEnabled() { return enabled; },
    /* 1 to 10 */
    setVolume(n) { volume = n; if (master) master.gain.value = gain(); },
    play(name) {
      if (!enabled || !Object.prototype.hasOwnProperty.call(SOUNDS, name)) return;
      try {
        if (context()) SOUNDS[name](ctx.currentTime + 0.01);
      } catch (e) { /* stay silent */ }
    }
  };
})(globalThis.IT = globalThis.IT || {});
