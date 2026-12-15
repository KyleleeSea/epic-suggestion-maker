// Titan's Forge — procedural score. Everything is synthesised: sub rumble, lava bed, a formant
// "choir" pad that changes chord per slide, war drums, anvil clangs, thunder, whooshes.
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

// One chord per slide (MIDI notes). D minor gloom → F major lift for the suggestion → D major triumph.
const CHORDS = [
  [38, 45, 50, 53],
  [38, 45, 48, 53],
  [34, 41, 46, 50],
  [31, 38, 43, 46],
  [38, 45, 50, 57],
  [41, 48, 53, 57],
  [38, 45, 50, 54],
];
const DRUM_GAP = [3.6, 3.0, 2.4, 2.4, 4.8, 2.0, 1.6];

export class ForgeAudio {
  constructor() { this.ctx = null; this.muted = false; this.started = false; this.slide = 0; this.timer = 0; }

  start() {
    if (this.started) { this.ctx?.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { return; }
    this.ctx = ctx; this.started = true;
    const t = ctx.currentTime;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.9, t + 1.6);
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -16; lim.knee.value = 10; lim.ratio.value = 14; lim.attack.value = 0.004; lim.release.value = 0.28;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 7200; tone.Q.value = 0.3;
    this.master.connect(tone); tone.connect(lim); lim.connect(ctx.destination);
    this.bus = ctx.createGain(); this.bus.connect(this.master);
    // reverb: synthetic cavern impulse
    const len = Math.floor(ctx.sampleRate * 3.6);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        const n = Math.random() * 2 - 1;
        lp += (n - lp) * (0.5 - 0.42 * k);
        d[i] = lp * Math.pow(1 - k, 2.4) * (i < 600 ? i / 600 : 1);
      }
    }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.55;
    this.verb.connect(wet); wet.connect(this.master);
    // noise sources
    const nlen = ctx.sampleRate * 4;
    this.white = ctx.createBuffer(1, nlen, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, nlen, ctx.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < nlen; i++) { const n = Math.random() * 2 - 1; w[i] = n; last = (last + 0.02 * n) / 1.02; b[i] = last * 3.2; }
    // sub rumble
    const rum = this._noise(this.brown, true);
    const rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 82;
    this.rumG = ctx.createGain(); this.rumG.gain.value = 0.55;
    rum.connect(rlp); rlp.connect(this.rumG); this.rumG.connect(this.bus);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lg = ctx.createGain(); lg.gain.value = 0.2; lfo.connect(lg); lg.connect(this.rumG.gain); lfo.start();
    // lava bed (seething mid noise) and wind
    const lav = this._noise(this.brown, true);
    const lbp = ctx.createBiquadFilter(); lbp.type = 'bandpass'; lbp.frequency.value = 340; lbp.Q.value = 0.7;
    this.lavaG = ctx.createGain(); this.lavaG.gain.value = 0.16;
    lav.connect(lbp); lbp.connect(this.lavaG); this.lavaG.connect(this.bus);
    const wind = this._noise(this.white, true);
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 520; this.windF.Q.value = 1.6;
    this.windG = ctx.createGain(); this.windG.gain.value = 0.012;
    wind.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.bus);
    const wl = ctx.createOscillator(); wl.frequency.value = 0.11; const wlg = ctx.createGain(); wlg.gain.value = 190;
    wl.connect(wlg); wlg.connect(this.windF.frequency); wl.start();
    // choir pad: detuned saws through vowel formants
    this.padG = ctx.createGain(); this.padG.gain.value = 0;
    this.padG.gain.linearRampToValueAtTime(0.05, t + 5);
    const formants = [[620, 7, 1.0], [1050, 9, 0.55], [2500, 10, 0.18], [340, 5, 0.6]];
    const padIn = ctx.createGain();
    formants.forEach(([f, q, g]) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gg = ctx.createGain(); gg.gain.value = g;
      padIn.connect(bp); bp.connect(gg); gg.connect(this.padG);
    });
    const dry = ctx.createGain(); dry.gain.value = 0.35; this.padG.connect(dry); dry.connect(this.bus);
    this.padG.connect(this.verb);
    this.voices = [];
    CHORDS[0].forEach((note, vi) => {
      const g = ctx.createGain(); g.gain.value = vi === 0 ? 0.5 : 0.34;
      const oscs = [-9, 0, 8].map((det) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(note); o.detune.value = det + (Math.random() - 0.5) * 4;
        o.connect(g); o.start(); return o;
      });
      // slow vibrato per voice
      const vib = ctx.createOscillator(); vib.frequency.value = 4.2 + vi * 0.37; const vg = ctx.createGain(); vg.gain.value = 5;
      vib.connect(vg); oscs.forEach((o) => vg.connect(o.detune)); vib.start();
      g.connect(padIn);
      this.voices.push(oscs);
    });
    // sub drone on the root
    this.sub = ctx.createOscillator(); this.sub.type = 'sine'; this.sub.frequency.value = midi(26);
    this.subG = ctx.createGain(); this.subG.gain.value = 0.0;
    this.subG.gain.linearRampToValueAtTime(0.22, t + 4);
    this.sub.connect(this.subG); this.subG.connect(this.bus); this.sub.start();
    this.nextDrum = t + 2.5;
    this.timer = setInterval(() => this._schedule(), 120);
  }

  _noise(buf, loop) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop;
    s.loopStart = 0; s.start(0, Math.random() * 3);
    return s;
  }

  _schedule() {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    if (this.nextDrum < t - 1) this.nextDrum = t + 0.2;
    while (this.nextDrum < t + 0.3) {
      const gap = DRUM_GAP[this.slide] ?? 3;
      this._drum(this.nextDrum, 0.3);
      if (this.slide >= 2 && this.slide !== 4) this._drum(this.nextDrum + gap * 0.25, 0.16);
      if (this.slide >= 5) this._drum(this.nextDrum + gap * 0.625, 0.2);
      this.nextDrum += gap;
    }
  }

  _drum(at, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(96, at); o.frequency.exponentialRampToValueAtTime(40, at + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(gain, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
    o.connect(g); g.connect(this.bus); g.connect(this.verb);
    o.start(at); o.stop(at + 1.2);
    const n = ctx.createBufferSource(); n.buffer = this.brown;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, at); ng.gain.exponentialRampToValueAtTime(gain * 1.3, at + 0.008); ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
    n.connect(f); f.connect(ng); ng.connect(this.bus); ng.connect(this.verb);
    n.start(at, Math.random() * 3, 0.3);
  }

  hit(strength = 1) { if (this._ok()) { this._drum(this.ctx.currentTime + 0.005, 0.75 * strength); this.nextDrum = this.ctx.currentTime + (DRUM_GAP[this.slide] ?? 3); } }

  clang(strength = 1) {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.004;
    const out = ctx.createGain(); out.gain.value = 0.2 * strength;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
    out.connect(lp); lp.connect(this.bus); lp.connect(this.verb);
    const f0 = 232 * (0.97 + Math.random() * 0.06);
    [[1, 1, 2.6], [2.32, 0.7, 2.0], [3.87, 0.5, 1.4], [5.13, 0.38, 1.0], [6.91, 0.25, 0.7], [9.2, 0.16, 0.45]].forEach(([r, a, d]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f0 * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
    });
    // metallic bite (FM)
    const car = ctx.createOscillator(), mod = ctx.createOscillator(), mg = ctx.createGain(), cg = ctx.createGain();
    car.frequency.value = f0 * 2.76; mod.frequency.value = f0 * 4.07;
    mg.gain.setValueAtTime(1400, t); mg.gain.exponentialRampToValueAtTime(1, t + 0.25);
    cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.5, t + 0.003); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    mod.connect(mg); mg.connect(car.frequency); car.connect(cg); cg.connect(out);
    car.start(t); mod.start(t); car.stop(t + 0.4); mod.stop(t + 0.4);
  }

  thunder(delay = 0, strength = 1) {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + delay + 0.01;
    const n = ctx.createBufferSource(); n.buffer = this.brown; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(1500 * (0.6 + 0.4 * strength), t); f.frequency.exponentialRampToValueAtTime(90, t + 3.2);
    const g = ctx.createGain();
    const dur = 3.8, steps = 40, curve = new Float32Array(steps);
    for (let i = 0; i < steps; i++) {
      const k = i / (steps - 1);
      curve[i] = 0.42 * strength * Math.pow(1 - k, 1.7) * (0.55 + 0.45 * Math.random()) * (i === 0 ? 0.2 : 1);
    }
    curve[steps - 1] = 0;
    g.gain.setValueCurveAtTime(curve, t, dur);
    n.connect(f); f.connect(g); g.connect(this.bus); g.connect(this.verb);
    n.start(t, Math.random() * 3); n.stop(t + dur + 0.1);
  }

  whoosh(dur = 2.6) {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const n = ctx.createBufferSource(); n.buffer = this.white; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.1;
    f.frequency.setValueAtTime(160, t); f.frequency.exponentialRampToValueAtTime(1300, t + dur * 0.55); f.frequency.exponentialRampToValueAtTime(220, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.085, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f); f.connect(g); g.connect(this.bus); g.connect(this.verb);
    n.start(t, Math.random() * 3); n.stop(t + dur + 0.1);
    // doppler sub swell
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(38, t); o.frequency.linearRampToValueAtTime(64, t + dur * 0.6); o.frequency.linearRampToValueAtTime(34, t + dur);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.2, t + dur * 0.55); og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(og); og.connect(this.bus); o.start(t); o.stop(t + dur + 0.1);
  }

  charge(dur = 0.8) {
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(36, t); o.frequency.exponentialRampToValueAtTime(150, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(1800, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    o.connect(f); f.connect(g); g.connect(this.bus); g.connect(this.verb);
    o.start(t); o.stop(t + dur + 0.15);
  }

  boom(strength = 1) {
    if (!this._ok()) return;
    this._drum(this.ctx.currentTime + 0.005, 0.95 * strength);
    this.thunder(0.02, 1.1 * strength);
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(58, t); o.frequency.exponentialRampToValueAtTime(24, t + 1.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6 * strength, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g); g.connect(this.bus); o.start(t); o.stop(t + 2.3);
  }

  setSlide(i) {
    this.slide = i;
    if (!this._ok()) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const chord = CHORDS[i] || CHORDS[0];
    this.voices.forEach((oscs, vi) => oscs.forEach((o) => o.frequency.setTargetAtTime(midi(chord[vi]), t, 0.5)));
    this.sub.frequency.setTargetAtTime(midi(chord[0] - 12), t, 0.6);
    const summit = i === 4;
    this.padG.gain.setTargetAtTime(i >= 5 ? 0.075 : 0.05, t, 1.2);
    this.lavaG.gain.setTargetAtTime(summit ? 0.02 : (i === 3 || i === 5 ? 0.24 : 0.16), t, 0.8);
    this.rumG.gain.setTargetAtTime(summit ? 0.25 : 0.55, t, 0.8);
    this.windG.gain.setTargetAtTime(summit ? 0.06 : 0.012, t, 0.8);
  }

  _ok() { return this.ctx && this.ctx.state === 'running' && !this.muted; }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.12);
  }

  setHidden(h) {
    if (!this.ctx) return;
    if (h) this.ctx.suspend?.(); else this.ctx.resume?.();
  }

  destroy() {
    clearInterval(this.timer);
    try { this.ctx?.close(); } catch { /* already closed */ }
    this.ctx = null;
  }
}
