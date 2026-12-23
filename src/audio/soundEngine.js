/**
 * STREET FC: OVERDRIVE — procedural sound engine (single module, zero imports).
 * Everything is synthesized with Web Audio oscillators / noise buffers; no files, no network.
 *
 *   import { createSoundEngine } from './audio/soundEngine.js';
 *   const sfx = createSoundEngine();
 *   sfx.resume();                                  // call from first user gesture
 *   sfx.play('kick', { speed: 0.8, volume: 1, pan: 0, charge: 0.2 });
 *   sfx.startCrowd(); sfx.setCrowd(0.4);           // looping filtered-noise crowd bed
 *   sfx.update(dt, { energy: 0.6, overdrive: 0.2 });// per-frame, cheap, never throws
 *   sfx.setEnabled(true); sfx.setMasterVolume(0.8);
 *   sfx.setMusicEnabled(true); sfx.setAmbienceEnabled(true);
 *   sfx.stopCrowd(); sfx.dispose();
 *
 * Sounds: kick, touch, pass, shot, wall, post, net, whistle, goal, tackle, foul, catch,
 *         ult, uiClick, uiBack, boxOpen, reveal (opts.rarity 0..4), coin, levelUp.
 * opts: { speed 0..1, volume, pan -1..1, charge 0..1 }. Safe to construct/use in node (no-op).
 */

const HAS_WIN = typeof window !== 'undefined';

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(a, b) { return a + Math.random() * (b - a); }

export function createSoundEngine() {
  let ctx = null, master = null, comp = null, noiseBuf = null;
  let enabled = true, masterVolume = 0.8;
  let musicEnabled = true, ambienceEnabled = true;
  let crowdGain = null, crowdSrc = null, crowdLfo = null, crowdLevel = 0;
  let active = 0, disposed = false;

  const MAX_VOICES = 64;

  function ensure() {
    if (ctx || disposed || !HAS_WIN) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = enabled ? masterVolume : 0;
      if (ctx.createDynamicsCompressor) {
        comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -12; comp.knee.value = 18; comp.ratio.value = 6;
        comp.attack.value = 0.003; comp.release.value = 0.2;
        master.connect(comp); comp.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }
    } catch (e) { ctx = null; master = null; }
    return ctx;
  }

  function getNoise() {
    if (!noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 2);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  function track(src) {
    active++;
    src.onended = () => {
      active = Math.max(0, active - 1);
      try { src.disconnect(); } catch (e) { /* already gone */ }
    };
  }

  function dest(vol, pan) {
    const g = ctx.createGain();
    g.gain.value = vol;
    let last = g;
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(pan, -1, 1);
      g.connect(p); last = p;
    }
    last.connect(master);
    return g;
  }

  // Generic oscillator voice. o: {freq, freqEnd, type, dur, vol, pan, attack, hold, delay, detune, vib}
  function tone(o) {
    if (active >= MAX_VOICES) return;
    const t0 = ctx.currentTime + (o.delay || 0);
    const dur = Math.max(0.02, o.dur);
    const peak = Math.max(0.0002, o.vol ?? 0.3);
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, o.freq), t0);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + dur);
    if (o.detune) osc.detune.value = o.detune;
    if (o.vib) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = o.vib.rate || 6;
      const lg = ctx.createGain();
      lg.gain.value = o.vib.depth || 20;
      lfo.connect(lg); lg.connect(osc.frequency);
      lfo.start(t0); lfo.stop(t0 + dur + 0.03);
    }
    const g = dest(peak, o.pan);
    const a = Math.min(o.attack ?? 0.005, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    if (o.hold && o.hold < dur) g.gain.setValueAtTime(peak, t0 + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
    track(osc);
  }

  // Filtered noise burst. o: {dur, vol, pan, attack, delay, filter, freq, freqEnd, q, rate}
  function noiseHit(o) {
    if (active >= MAX_VOICES) return;
    const t0 = ctx.currentTime + (o.delay || 0);
    const dur = Math.max(0.02, o.dur);
    const peak = Math.max(0.0002, o.vol ?? 0.3);
    const src = ctx.createBufferSource();
    src.buffer = getNoise();
    src.loop = true;
    if (o.rate) src.playbackRate.value = o.rate;
    let node = src;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(Math.max(20, o.freq || 1000), t0);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + dur);
      if (o.q) f.Q.value = o.q;
      src.connect(f); node = f;
    }
    const g = dest(peak, o.pan);
    const a = Math.min(o.attack ?? 0.005, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    if (o.hold && o.hold < dur) g.gain.setValueAtTime(peak, t0 + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(g);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.03);
    track(src);
  }

  // ---- sound definitions -------------------------------------------------
  const SOUNDS = {
    kick(o) {
      const s = clamp(o.speed ?? 0.5, 0, 1), v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.93, 1.07);
      const f = (115 + s * 130) * j;
      tone({ type: 'sine', freq: f, freqEnd: 45 + j * 5, dur: 0.16, vol: 0.6 * v, pan: p, attack: 0.004 });
      tone({ type: 'triangle', freq: f * 2.1, freqEnd: 85, dur: 0.07, vol: 0.16 * v, pan: p, attack: 0.002 });
      noiseHit({ filter: 'bandpass', freq: 900 + s * 1200, q: 1.2, dur: 0.05, vol: 0.22 * v * (0.6 + s), pan: p });
    },
    touch(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.92, 1.08);
      tone({ type: 'sine', freq: 190 * j, freqEnd: 115, dur: 0.09, vol: 0.24 * v, pan: p, attack: 0.004 });
      noiseHit({ filter: 'lowpass', freq: 650, dur: 0.035, vol: 0.12 * v, pan: p });
    },
    pass(o) {
      const s = clamp(o.speed ?? 0.5, 0, 1), v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.94, 1.06);
      tone({ type: 'triangle', freq: (200 + s * 70) * j, freqEnd: 150, dur: 0.11, vol: 0.32 * v, pan: p, attack: 0.004 });
      tone({ type: 'sine', freq: (360 + s * 90) * j, freqEnd: 210, dur: 0.06, vol: 0.12 * v, pan: p });
      noiseHit({ filter: 'bandpass', freq: 700, q: 1, dur: 0.04, vol: 0.1 * v, pan: p });
    },
    shot(o) {
      const s = clamp(o.speed ?? 0.7, 0, 1), v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.94, 1.06);
      const f = (85 + s * 95) * j;
      tone({ type: 'sine', freq: f, freqEnd: 38, dur: 0.24, vol: 0.72 * v, pan: p, attack: 0.003 });
      tone({ type: 'square', freq: f * 2, freqEnd: 60, dur: 0.07, vol: 0.14 * v, pan: p, attack: 0.002 });
      noiseHit({ filter: 'bandpass', freq: 1200 + s * 1600, q: 0.9, dur: 0.09, vol: 0.36 * v * (0.55 + s * 0.7), pan: p });
      noiseHit({ filter: 'highpass', freq: 3200, dur: 0.05, vol: 0.14 * v * s, pan: p });
    },
    wall(o) {
      const s = clamp(o.speed ?? 0.5, 0, 1), v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.94, 1.06);
      tone({ type: 'sine', freq: 82 * j, freqEnd: 52, dur: 0.19, vol: 0.46 * v, pan: p, attack: 0.003 });
      tone({ type: 'square', freq: 510 * j, dur: 0.12, vol: 0.07 * v, pan: p, attack: 0.002 });
      tone({ type: 'square', freq: 790 * j, dur: 0.09, vol: 0.05 * v, pan: p, attack: 0.002 });
      noiseHit({ filter: 'bandpass', freq: 2400, q: 2.5, dur: 0.07, vol: 0.15 * v * (0.5 + s), pan: p });
    },
    post(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.96, 1.04);
      tone({ type: 'sine', freq: 880 * j, dur: 0.7, vol: 0.32 * v, pan: p, attack: 0.002 });
      tone({ type: 'sine', freq: 1320 * j, dur: 0.42, vol: 0.17 * v, pan: p, attack: 0.002 });
      tone({ type: 'triangle', freq: 2640 * j, dur: 0.22, vol: 0.09 * v, pan: p, attack: 0.002 });
      noiseHit({ filter: 'highpass', freq: 4000, dur: 0.03, vol: 0.14 * v, pan: p });
    },
    net(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0;
      noiseHit({ filter: 'lowpass', freq: 1700, dur: 0.22, vol: 0.3 * v, pan: p, attack: 0.012 });
      noiseHit({ filter: 'bandpass', freq: 850, q: 0.7, dur: 0.16, vol: 0.22 * v, pan: p, attack: 0.02, delay: 0.04 });
      noiseHit({ filter: 'highpass', freq: 3200, dur: 0.08, vol: 0.08 * v, pan: p, attack: 0.01 });
    },
    whistle(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.97, 1.03);
      const w = { dur: 0.46, vol: 0.19 * v, pan: p, attack: 0.012, hold: 0.36, vib: { rate: 24, depth: 130 } };
      tone({ ...w, type: 'square', freq: 2150 * j });
      tone({ ...w, type: 'sine', freq: 2580 * j, vol: 0.15 * v });
      noiseHit({ filter: 'bandpass', freq: 2600, q: 3, dur: 0.4, vol: 0.06 * v, pan: p, attack: 0.02, hold: 0.3 });
    },
    goal(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0;
      noiseHit({ filter: 'bandpass', freq: 320, freqEnd: 1500, q: 0.6, dur: 1.35, vol: 0.5 * v, pan: p, attack: 0.12, hold: 0.7 });
      noiseHit({ filter: 'highpass', freq: 2200, dur: 1.0, vol: 0.14 * v, pan: p, attack: 0.15, hold: 0.5, delay: 0.05 });
      const h = rnd(0.98, 1.02);
      tone({ type: 'sawtooth', freq: 196 * h, freqEnd: 294 * h, dur: 0.55, vol: 0.2 * v, pan: p, attack: 0.02, hold: 0.32, delay: 0.03 });
      tone({ type: 'square', freq: 294 * h, freqEnd: 440 * h, dur: 0.5, vol: 0.1 * v, pan: p, attack: 0.02, hold: 0.28, delay: 0.03 });
    },
    tackle(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.94, 1.06);
      tone({ type: 'sine', freq: 105 * j, freqEnd: 48, dur: 0.17, vol: 0.5 * v, pan: p, attack: 0.004 });
      noiseHit({ filter: 'lowpass', freq: 900, dur: 0.1, vol: 0.2 * v, pan: p, attack: 0.004 });
      noiseHit({ filter: 'bandpass', freq: 2600, freqEnd: 1100, q: 1.4, dur: 0.2, vol: 0.22 * v, pan: p, attack: 0.02 });
    },
    foul(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0;
      tone({ type: 'square', freq: 2350, dur: 0.2, vol: 0.14 * v, pan: p, attack: 0.008, hold: 0.14, vib: { rate: 26, depth: 120 } });
      tone({ type: 'sine', freq: 66, freqEnd: 40, dur: 0.22, vol: 0.48 * v, pan: p, attack: 0.005 });
    },
    catch(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.93, 1.07);
      noiseHit({ filter: 'bandpass', freq: 1250 * j, q: 0.8, dur: 0.07, vol: 0.42 * v, pan: p, attack: 0.002 });
      tone({ type: 'sine', freq: 165 * j, freqEnd: 88, dur: 0.09, vol: 0.3 * v, pan: p, attack: 0.003 });
      noiseHit({ filter: 'highpass', freq: 3600, dur: 0.03, vol: 0.1 * v, pan: p });
    },
    ult(o) {
      const ch = clamp(o.charge ?? 0.6, 0, 1), v = o.volume ?? 1, p = o.pan ?? 0;
      tone({ type: 'sawtooth', freq: 150, freqEnd: 1050 + ch * 500, dur: 0.62, vol: 0.22 * v, pan: p, attack: 0.02, hold: 0.42 });
      tone({ type: 'sine', freq: 88, freqEnd: 30, dur: 0.95, vol: 0.6 * v, pan: p, attack: 0.01, hold: 0.2, delay: 0.08 });
      noiseHit({ filter: 'highpass', freq: 1200, freqEnd: 6000, dur: 0.55, vol: 0.14 * v, pan: p, attack: 0.1, delay: 0.05 });
      tone({ type: 'triangle', freq: 300, freqEnd: 1800 + ch * 700, dur: 0.5, vol: 0.1 * v, pan: p, attack: 0.03, delay: 0.04 });
    },
    uiClick(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.97, 1.03);
      tone({ type: 'sine', freq: 880 * j, freqEnd: 1280 * j, dur: 0.045, vol: 0.18 * v, pan: p, attack: 0.002 });
    },
    uiBack(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.97, 1.03);
      tone({ type: 'sine', freq: 760 * j, freqEnd: 420 * j, dur: 0.075, vol: 0.16 * v, pan: p, attack: 0.002 });
    },
    boxOpen(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0;
      noiseHit({ filter: 'bandpass', freq: 420, freqEnd: 2300, q: 1.1, dur: 0.36, vol: 0.22 * v, pan: p, attack: 0.09, hold: 0.18 });
      tone({ type: 'sine', freq: 1760, dur: 0.5, vol: 0.09 * v, pan: p, attack: 0.02, delay: 0.16 });
      tone({ type: 'sine', freq: 2640, dur: 0.42, vol: 0.07 * v, pan: p, attack: 0.02, delay: 0.22 });
      tone({ type: 'triangle', freq: 3520, dur: 0.32, vol: 0.05 * v, pan: p, attack: 0.02, delay: 0.28 });
    },
    reveal(o) {
      const r = clamp(Math.round(o.rarity ?? 0), 0, 4), v = o.volume ?? 1, p = o.pan ?? 0;
      const base = [523.25, 587.33, 659.25, 783.99, 1046.5][r] * rnd(0.99, 1.01);
      tone({ type: 'triangle', freq: base, dur: 0.72, vol: 0.24 * v, pan: p, attack: 0.004 });
      tone({ type: 'sine', freq: base * 1.5, dur: 0.6, vol: 0.16 * v, pan: p, attack: 0.004, delay: 0.06 });
      tone({ type: 'sine', freq: base * 2, dur: 0.45, vol: 0.1 * v, pan: p, attack: 0.004, delay: 0.12 });
      if (r >= 3) noiseHit({ filter: 'highpass', freq: 5000, dur: 0.35, vol: 0.06 * v, pan: p, attack: 0.05 });
    },
    coin(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0, j = rnd(0.98, 1.02);
      tone({ type: 'square', freq: 988 * j, dur: 0.075, vol: 0.1 * v, pan: p, attack: 0.002 });
      tone({ type: 'sine', freq: 1319 * j, dur: 0.22, vol: 0.18 * v, pan: p, attack: 0.002, delay: 0.06 });
    },
    levelUp(o) {
      const v = o.volume ?? 1, p = o.pan ?? 0;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone({ type: 'triangle', freq: f * rnd(0.995, 1.005), dur: 0.3, vol: 0.2 * v, pan: p, attack: 0.004, delay: i * 0.075 });
      });
      tone({ type: 'sine', freq: 130.8, dur: 0.5, vol: 0.16 * v, pan: p, attack: 0.02 });
    },
  };

  // ---- public API --------------------------------------------------------
  function resume() {
    const c = ensure();
    if (!c) return;
    if (c.state === 'suspended' && c.resume) {
      try { const r = c.resume(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* ignore */ }
    }
  }

  function play(name, opts = {}) {
    if (disposed || !enabled) return;
    const c = ensure();
    if (!c || c.state === 'suspended') return;
    const fn = SOUNDS[name];
    if (typeof fn !== 'function') return;
    const o = {
      speed: opts.speed, volume: opts.volume ?? 1, pan: opts.pan ?? 0,
      charge: opts.charge, rarity: opts.rarity,
    };
    if (!(o.volume > 0)) return;
    try { fn(o); } catch (e) { /* never break the game loop */ }
  }

  function startCrowd() {
    const c = ensure();
    if (!c || crowdSrc) return;
    const src = c.createBufferSource();
    src.buffer = getNoise();
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 620; f.Q.value = 0.5;
    const g = c.createGain();
    g.gain.value = 0.0001;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.14;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.012;
    src.connect(f); f.connect(g); g.connect(master);
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    src.start(0);
    lfo.start(0);
    crowdSrc = src; crowdGain = g; crowdLfo = lfo;
    setCrowd(crowdLevel);
  }

  function setCrowd(intensity) {
    crowdLevel = clamp(intensity ?? 0, 0, 1);
    if (crowdGain && ctx) {
      const target = ambienceEnabled ? 0.0001 + crowdLevel * 0.1 : 0.0001;
      crowdGain.gain.setTargetAtTime(target, ctx.currentTime, 0.4);
    }
  }

  function stopCrowd() {
    if (!crowdSrc) return;
    try {
      const t = ctx.currentTime;
      crowdGain.gain.setTargetAtTime(0.0001, t, 0.15);
      crowdSrc.stop(t + 0.5);
      crowdLfo.stop(t + 0.5);
    } catch (e) { /* ignore */ }
    const s = crowdSrc;
    s.onended = () => { try { s.disconnect(); } catch (e) { /* ignore */ } };
    crowdSrc = null; crowdGain = null; crowdLfo = null;
  }

  function setEnabled(v) {
    enabled = !!v;
    if (master && ctx) master.gain.setTargetAtTime(enabled ? masterVolume : 0, ctx.currentTime, 0.02);
    else if (master) master.gain.value = enabled ? masterVolume : 0;
  }

  function setMasterVolume(v) {
    masterVolume = clamp(v ?? 0, 0, 1);
    if (master && ctx && enabled) master.gain.setTargetAtTime(masterVolume, ctx.currentTime, 0.02);
  }

  function setMusicEnabled(v) { musicEnabled = !!v; }

  function setAmbienceEnabled(v) {
    ambienceEnabled = !!v;
    if (crowdGain && ctx) {
      const target = ambienceEnabled ? 0.0001 + crowdLevel * 0.1 : 0.0001;
      crowdGain.gain.setTargetAtTime(target, ctx.currentTime, 0.25);
    }
  }

  function update(dt, state) {
    if (disposed || !crowdGain || !ctx || !ambienceEnabled) return;
    const d = dt > 0 && dt < 1 ? dt : 0.016;
    const s = state || {};
    const target = clamp((s.energy ?? 0) * 0.7 + (s.overdrive ?? 0) * 0.3, 0, 1);
    crowdLevel += (target - crowdLevel) * Math.min(1, d * 2);
    crowdGain.gain.setTargetAtTime(0.0001 + crowdLevel * 0.1, ctx.currentTime, 0.3);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopCrowd();
    noiseBuf = null;
    if (ctx) { try { ctx.close(); } catch (e) { /* ignore */ } }
    ctx = null; master = null; comp = null;
  }

  return {
    resume, play, startCrowd, stopCrowd, setCrowd,
    setEnabled, setMasterVolume, setMusicEnabled, setAmbienceEnabled,
    update, dispose,
  };
}
