// Procedural score: sub drone, detuned pad chords that change per slide, glassy
// shimmer partials, plus whoosh / riser / impact / sparkle accents. Web Audio only.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// index 0 = begin gate, 1.. = slides
const CHORDS = [
  { sub: 26, pad: [38, 45, 50], shim: [74, 81] },                 // gate: bare D drone
  { sub: 26, pad: [50, 57, 64, 65], shim: [77, 84, 88] },          // nebula: Dm add9
  { sub: 22, pad: [46, 53, 57, 62], shim: [74, 81, 86] },          // galaxy: Bb maj7
  { sub: 29, pad: [41, 48, 57, 64], shim: [76, 81, 84] },          // giant: F maj7
  { sub: 25, pad: [37, 43, 52, 58], shim: [70, 79, 85] },          // black hole: C# dim, uneasy
  { sub: 26, pad: [50, 57, 62, 66], shim: [78, 81, 86, 90] },      // supernova: D major, triumphant
  { sub: 31, pad: [43, 50, 59, 62], shim: [74, 83, 86] },          // comet: G add9
  { sub: 26, pad: [50, 57, 66, 69], shim: [78, 85, 88, 93] },      // sunrise: D maj, high and open
];

export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  let ctx;
  try { ctx = new AC(); } catch { return null; }

  const master = ctx.createGain();
  master.gain.value = 0;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -8; limiter.knee.value = 6; limiter.ratio.value = 12;
  limiter.attack.value = 0.004; limiter.release.value = 0.28;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = 9000; tone.Q.value = 0.3;
  master.connect(tone); tone.connect(limiter); limiter.connect(ctx.destination);

  // generated reverb impulse
  const len = Math.floor(ctx.sampleRate * 4.2);
  const ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const n = Math.random() * 2 - 1;
      lp += (n - lp) * (0.55 - 0.45 * t);
      d[i] = lp * Math.pow(1 - t, 2.6) * (i < 400 ? i / 400 : 1);
    }
  }
  const reverb = ctx.createConvolver();
  reverb.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.9;
  reverb.connect(wet); wet.connect(master);
  const dry = ctx.createGain(); dry.gain.value = 1; dry.connect(master);

  // shared noise buffer
  const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  { const d = nb.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = b * 0.97 + w * 0.03; d[i] = w * 0.35 + b * 4.0; } }

  const nodes = [];
  const keep = (n) => { nodes.push(n); return n; };

  // --- bed
  const bed = ctx.createGain(); bed.gain.value = 0; bed.connect(dry);
  const bedWet = ctx.createGain(); bedWet.gain.value = 0.5; bed.connect(bedWet); bedWet.connect(reverb);

  const subOsc = keep(ctx.createOscillator()); subOsc.type = 'sine'; subOsc.frequency.value = mtof(26);
  const subOsc2 = keep(ctx.createOscillator()); subOsc2.type = 'sine'; subOsc2.frequency.value = mtof(38) * 1.003;
  const subGain = ctx.createGain(); subGain.gain.value = 0.13;
  const sub2Gain = ctx.createGain(); sub2Gain.gain.value = 0.08;
  subOsc.connect(subGain); subOsc2.connect(sub2Gain); subGain.connect(bed); sub2Gain.connect(bed);
  const subLfo = keep(ctx.createOscillator()); subLfo.frequency.value = 0.07;
  const subLfoG = ctx.createGain(); subLfoG.gain.value = 0.05; subLfo.connect(subLfoG); subLfoG.connect(subGain.gain);

  const padFilter = ctx.createBiquadFilter(); padFilter.type = 'lowpass'; padFilter.frequency.value = 520; padFilter.Q.value = 0.7;
  const padGain = ctx.createGain(); padGain.gain.value = 0.085;
  padFilter.connect(padGain); padGain.connect(bed);
  const padLfo = keep(ctx.createOscillator()); padLfo.frequency.value = 0.045;
  const padLfoG = ctx.createGain(); padLfoG.gain.value = 190; padLfo.connect(padLfoG); padLfoG.connect(padFilter.frequency);
  const padVoices = [];
  for (let i = 0; i < 4; i++) {
    const a = keep(ctx.createOscillator()), b = keep(ctx.createOscillator());
    a.type = 'sawtooth'; b.type = 'triangle';
    a.detune.value = -7 - i * 2; b.detune.value = 8 + i * 1.5;
    const g = ctx.createGain(); g.gain.value = 0.25;
    a.connect(g); b.connect(g); g.connect(padFilter);
    padVoices.push({ a, b, g });
  }

  const shimGain = ctx.createGain(); shimGain.gain.value = 0.022; shimGain.connect(reverb);
  const shimVoices = [];
  for (let i = 0; i < 4; i++) {
    const o = keep(ctx.createOscillator()); o.type = 'sine';
    const g = ctx.createGain(); g.gain.value = 0;
    const l = keep(ctx.createOscillator()); l.frequency.value = 0.05 + i * 0.037;
    const lg = ctx.createGain(); lg.gain.value = 0.5;
    const base = ctx.createConstantSource ? keep(ctx.createConstantSource()) : null;
    if (base) { base.offset.value = 0.5; base.connect(g.gain); }
    l.connect(lg); lg.connect(g.gain);
    o.connect(g); g.connect(shimGain);
    shimVoices.push({ o, g });
  }

  const wind = keep(ctx.createBufferSource()); wind.buffer = nb; wind.loop = true;
  const windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 320; windF.Q.value = 0.6;
  const windG = ctx.createGain(); windG.gain.value = 0.02;
  wind.connect(windF); windF.connect(windG); windG.connect(bed);
  const windLfo = keep(ctx.createOscillator()); windLfo.frequency.value = 0.031;
  const windLfoG = ctx.createGain(); windLfoG.gain.value = 160; windLfo.connect(windLfoG); windLfoG.connect(windF.frequency);

  // charge hum (begin gate)
  const hum = keep(ctx.createOscillator()); hum.type = 'sawtooth'; hum.frequency.value = 55;
  const humF = ctx.createBiquadFilter(); humF.type = 'lowpass'; humF.frequency.value = 200;
  const humG = ctx.createGain(); humG.gain.value = 0;
  hum.connect(humF); humF.connect(humG); humG.connect(dry); humG.connect(reverb);

  let started = false, muted = false, destroyed = false, chord = -1;

  function setChord(i, glide = 1.2) {
    const c = CHORDS[Math.max(0, Math.min(CHORDS.length - 1, i))];
    const t = ctx.currentTime;
    chord = i;
    subOsc.frequency.setTargetAtTime(mtof(c.sub), t, glide * 0.5);
    subOsc2.frequency.setTargetAtTime(mtof(c.sub + 12) * 1.003, t, glide * 0.5);
    padVoices.forEach((v, k) => {
      const n = c.pad[k % c.pad.length] + (k >= c.pad.length ? 12 : 0);
      v.a.frequency.setTargetAtTime(mtof(n), t, glide * 0.35);
      v.b.frequency.setTargetAtTime(mtof(n), t, glide * 0.35);
    });
    shimVoices.forEach((v, k) => {
      const n = c.shim[k % c.shim.length] + (k >= c.shim.length ? 12 : 0);
      v.o.frequency.setTargetAtTime(mtof(n), t, glide * 0.6);
    });
    const bright = i === 0 ? 260 : i === 4 ? 380 : i === 5 || i === 7 ? 820 : 560;
    padFilter.frequency.setTargetAtTime(bright, t, 1.5);
    padGain.gain.setTargetAtTime(i === 0 ? 0.04 : 0.085, t, 1.0);
    shimGain.gain.setTargetAtTime(i === 0 ? 0.008 : i === 4 ? 0.012 : 0.024, t, 1.5);
  }

  function env(g, t, a, peak, d) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  const api = {
    get started() { return started; },
    get muted() { return muted; },
    start(slideIndex) {
      if (destroyed) return;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (started) return;
      started = true;
      nodes.forEach((n) => { try { n.start(); } catch { /* already started */ } });
      master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.05);
      bed.gain.setTargetAtTime(1, ctx.currentTime, 1.4);
      setChord(slideIndex + 1, 0.05);
    },
    setSlide(i) { if (started && chord !== i + 1) setChord(i + 1); },
    setMuted(m) {
      muted = m;
      if (started) master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.08);
    },
    charge(v) {
      if (!started) return;
      const t = ctx.currentTime;
      hum.frequency.setTargetAtTime(48 + v * v * 150, t, 0.04);
      humF.frequency.setTargetAtTime(180 + v * 1700, t, 0.05);
      humG.gain.setTargetAtTime(v > 0.01 ? 0.03 + v * 0.1 : 0, t, 0.05);
    },
    whoosh(dur = 2.4) {
      if (!started) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.9;
      f.frequency.setValueAtTime(140, t);
      f.frequency.exponentialRampToValueAtTime(2100, t + dur * 0.5);
      f.frequency.exponentialRampToValueAtTime(240, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + dur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(dry); g.connect(reverb);
      s.start(t); s.stop(t + dur + 0.1);
      // rising tone into the reveal
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(330, t + dur * 0.55);
      o.frequency.exponentialRampToValueAtTime(110, t + dur);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.05, t + dur * 0.5);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.95);
      o.connect(og); og.connect(reverb); og.connect(dry);
      o.start(t); o.stop(t + dur + 0.1);
    },
    burst() {      // text detonating outward
      if (!started) return;
      const t = ctx.currentTime;
      const s = ctx.createBufferSource(); s.buffer = nb;
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
      const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 5200;
      const g = ctx.createGain(); env(g, t, 0.02, 0.07, 0.7);
      s.connect(f); f.connect(f2); f2.connect(g); g.connect(reverb); g.connect(dry);
      s.start(t); s.stop(t + 1);
    },
    impact(big = 1) {
      if (!started) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(96, t);
      o.frequency.exponentialRampToValueAtTime(30, t + 0.9);
      const g = ctx.createGain(); env(g, t, 0.012, 0.5 * big, 1.9);
      o.connect(g); g.connect(dry);
      o.start(t); o.stop(t + 2.2);
      const s = ctx.createBufferSource(); s.buffer = nb;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass';
      f.frequency.setValueAtTime(1800 * big, t); f.frequency.exponentialRampToValueAtTime(120, t + 1.1);
      const ng = ctx.createGain(); env(ng, t, 0.01, 0.2 * big, 1.3);
      s.connect(f); f.connect(ng); ng.connect(dry); ng.connect(reverb);
      s.start(t); s.stop(t + 1.6);
      // soft chord bloom on top
      const c = CHORDS[Math.max(0, chord)] || CHORDS[1];
      c.shim.forEach((n, i) => {
        const so = ctx.createOscillator(); so.type = 'sine'; so.frequency.value = mtof(n - 12);
        const sg = ctx.createGain(); env(sg, t + i * 0.035, 0.05, 0.035 * big, 2.6);
        so.connect(sg); sg.connect(reverb);
        so.start(t); so.stop(t + 3.2);
      });
    },
    sparkle(count = 7) {
      if (!started) return;
      const t = ctx.currentTime;
      const c = CHORDS[Math.max(0, chord)] || CHORDS[1];
      for (let i = 0; i < count; i++) {
        const n = c.shim[(Math.random() * c.shim.length) | 0] + (Math.random() < 0.4 ? 12 : 0);
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = Math.min(mtof(n), 2800);
        const g = ctx.createGain(); const st = t + i * 0.085 + Math.random() * 0.05;
        env(g, st, 0.008, 0.02, 0.9);
        o.connect(g); g.connect(reverb);
        o.start(st); o.stop(st + 1.1);
      }
    },
    // diagnostics (test hook): context state and current output peak after the limiter
    state() {
      if (!api._an) { api._an = ctx.createAnalyser(); api._an.fftSize = 2048; limiter.connect(api._an); api._buf = new Float32Array(2048); }
      api._an.getFloatTimeDomainData(api._buf);
      let peak = 0; for (let i = 0; i < api._buf.length; i++) peak = Math.max(peak, Math.abs(api._buf[i]));
      return { ctx: ctx.state, started, peak: +peak.toFixed(4), master: +master.gain.value.toFixed(3) };
    },
    suspend() { if (started && ctx.state === 'running') ctx.suspend().catch(() => {}); },
    resume() { if (started && ctx.state === 'suspended') ctx.resume().catch(() => {}); },
    destroy() {
      destroyed = true;
      try { master.gain.value = 0; } catch { /* noop */ }
      nodes.forEach((n) => { try { n.stop(); } catch { /* never started */ } });
      ctx.close().catch(() => {});
    },
  };
  return api;
}
