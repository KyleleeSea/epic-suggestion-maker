// Procedural score (Web Audio only): rain bed, sub pulse, evolving saw pad, an arpeggio that gains
// layers slide by slide, plus risers, whooshes and impacts for the camera moves and text slams.

const BPM = 100;
const BEAT = 60 / BPM;
const STEP = BEAT / 4;
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

const CHORDS = [
  { pad: [38, 45, 50, 53, 57], arp: [62, 65, 69, 74, 77] }, // Dm
  { pad: [34, 41, 46, 50, 53], arp: [58, 62, 65, 70, 74] }, // Bb
  { pad: [31, 43, 46, 50, 55], arp: [55, 58, 62, 67, 70] }, // Gm
  { pad: [29, 41, 48, 53, 57], arp: [60, 65, 69, 72, 77] }, // F
  { pad: [36, 43, 48, 52, 55], arp: [60, 64, 67, 72, 76] }, // C
  { pad: [33, 45, 49, 52, 57], arp: [57, 61, 64, 69, 73] }, // A
  { pad: [38, 45, 50, 54, 57], arp: [62, 66, 69, 74, 78] }, // D major
];
const LEVELS = [0, 1, 2, 3, 1, 3, 4];
const PATTERN = [0, 2, 1, 3, 2, 4, 3, 1, 0, 3, 2, 4, 1, 3, 2, 4];

export function createAudio() {
  let ac = null;
  let master;
  let bus;
  let reverb;
  let delay;
  let padFilter;
  let padGain;
  let padOscs = [];
  let subOsc;
  let subGain;
  let rainGain;
  let rumbleGain;
  let humGain;
  let noiseBuf;
  let timer = 0;
  let nextTime = 0;
  let step = 0;
  let beat0 = 0;
  let slide = -1;
  let muted = false;
  let tunnel = 0;

  function noiseSource(loop = true) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = loop;
    return s;
  }

  function env(g, t, a, peak, d, floor = 0.0001) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(floor, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, floor), t + a);
    g.gain.exponentialRampToValueAtTime(floor, t + a + d);
  }

  function start() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    const t = ac.currentTime;
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.0001;
    master.gain.setTargetAtTime(muted ? 0 : 0.85, t, 0.4);
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 12;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    const tone = ac.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 9500;
    bus = ac.createGain();
    bus.connect(tone);
    tone.connect(comp);
    comp.connect(master);
    master.connect(ac.destination);

    // noise buffer
    noiseBuf = ac.createBuffer(2, ac.sampleRate * 3, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = noiseBuf.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // reverb impulse
    const ir = ac.createBuffer(2, ac.sampleRate * 3.2, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const k = i / d.length;
        lp += (Math.random() * 2 - 1 - lp) * (0.5 - k * 0.38);
        d[i] = lp * Math.pow(1 - k, 2.6) * (i < 400 ? i / 400 : 1);
      }
    }
    reverb = ac.createConvolver();
    reverb.buffer = ir;
    const revGain = ac.createGain();
    revGain.gain.value = 0.55;
    reverb.connect(revGain);
    revGain.connect(bus);
    // tempo delay
    delay = ac.createDelay(1.5);
    delay.delayTime.value = BEAT * 0.75;
    const fb = ac.createGain();
    fb.gain.value = 0.36;
    const dlp = ac.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 2400;
    delay.connect(dlp);
    dlp.connect(fb);
    fb.connect(delay);
    dlp.connect(bus);
    dlp.connect(reverb);

    // rain
    const rain = noiseSource();
    const rhp = ac.createBiquadFilter();
    rhp.type = 'highpass';
    rhp.frequency.value = 1400;
    const rlp = ac.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 6800;
    rainGain = ac.createGain();
    rainGain.gain.value = 0.06;
    rain.connect(rhp);
    rhp.connect(rlp);
    rlp.connect(rainGain);
    rainGain.connect(bus);
    rain.start();
    // low rumble (city / tunnel)
    const rum = noiseSource();
    rum.playbackRate.value = 0.5;
    const rumlp = ac.createBiquadFilter();
    rumlp.type = 'lowpass';
    rumlp.frequency.value = 130;
    rumbleGain = ac.createGain();
    rumbleGain.gain.value = 0.10;
    rum.connect(rumlp);
    rumlp.connect(rumbleGain);
    rumbleGain.connect(bus);
    rum.start(0, 1.3);
    // tunnel hum
    humGain = ac.createGain();
    humGain.gain.value = 0;
    for (const f of [110, 164.6, 221.5]) {
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(humGain);
      o.start();
    }
    humGain.connect(reverb);

    // pad
    padFilter = ac.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;
    padFilter.Q.value = 0.9;
    padGain = ac.createGain();
    padGain.gain.value = 0.0001;
    padFilter.connect(padGain);
    padGain.connect(bus);
    padGain.connect(reverb);
    const lfo = ac.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ac.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(padFilter.frequency);
    lfo.start();
    for (let v = 0; v < 5; v++) {
      for (const det of [-9, 8]) {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det + (Math.random() - 0.5) * 4;
        o.frequency.value = hz(CHORDS[0].pad[v]);
        const g = ac.createGain();
        g.gain.value = v === 0 ? 0.16 : 0.1;
        o.connect(g);
        g.connect(padFilter);
        o.start();
        padOscs.push({ o, v });
      }
    }
    // sub
    subOsc = ac.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = hz(CHORDS[0].pad[0]);
    subGain = ac.createGain();
    subGain.gain.value = 0.0001;
    subOsc.connect(subGain);
    subGain.connect(bus);
    subOsc.start();

    beat0 = t + 0.1;
    nextTime = beat0;
    step = 0;
    timer = setInterval(schedule, 40);
    setSlide(Math.max(slide, 0), true);
  }

  function arpNote(t, midi, gain, cutoff, pan) {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = hz(midi);
    const o2 = ac.createOscillator();
    o2.type = 'square';
    o2.frequency.value = hz(midi) * 1.005;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(cutoff * 2.4, t);
    f.frequency.exponentialRampToValueAtTime(cutoff * 0.5, t + 0.16);
    const g = ac.createGain();
    env(g, t, 0.004, gain, 0.2);
    const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
    o.connect(f);
    o2.connect(f);
    f.connect(g);
    if (p) {
      p.pan.value = pan;
      g.connect(p);
      p.connect(bus);
      p.connect(delay);
    } else {
      g.connect(bus);
      g.connect(delay);
    }
    o.start(t);
    o2.start(t);
    o.stop(t + 0.3);
    o2.stop(t + 0.3);
  }

  function kick(t, gain = 0.5) {
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    const g = ac.createGain();
    env(g, t, 0.003, gain, 0.26);
    o.connect(g);
    g.connect(bus);
    o.start(t);
    o.stop(t + 0.35);
  }

  function hat(t, gain = 0.035) {
    const s = noiseSource(false);
    const f = ac.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 6500;
    const g = ac.createGain();
    env(g, t, 0.002, gain, 0.045);
    s.connect(f);
    f.connect(g);
    g.connect(bus);
    s.start(t, Math.random() * 2, 0.08);
  }

  function schedule() {
    if (!ac || ac.state !== 'running') return;
    if (nextTime < ac.currentTime - 0.3) {
      // tab was asleep: resync to the grid
      const missed = Math.ceil((ac.currentTime - nextTime) / STEP);
      nextTime += missed * STEP;
      step += missed;
    }
    while (nextTime < ac.currentTime + 0.14) {
      const s = step % 16;
      const ch = CHORDS[Math.max(slide, 0)];
      const level = LEVELS[Math.max(slide, 0)];
      const t = nextTime;
      if (s % 4 === 0) {
        // sub heartbeat
        const strong = s === 0 || s === 8;
        subGain.gain.cancelScheduledValues(t);
        subGain.gain.setValueAtTime(0.02, t);
        subGain.gain.linearRampToValueAtTime(strong ? 0.26 : 0.15, t + 0.025);
        subGain.gain.exponentialRampToValueAtTime(0.02, t + BEAT * 0.92);
        if (level >= 4) kick(t, 0.42);
      }
      const cutoff = tunnel > 0.5 ? 650 : 900 + level * 380;
      if (level === 1 && s % 2 === 0) arpNote(t, ch.arp[(s / 2) % 5], 0.05, cutoff, Math.sin(step) * 0.4);
      if (level >= 2) {
        const idx = PATTERN[s];
        arpNote(t, ch.arp[idx], 0.045, cutoff, Math.sin(step * 1.7) * 0.5);
        if (level >= 3 && s % 4 === 2) arpNote(t, ch.arp[idx] + 12, 0.03, cutoff * 1.3, -Math.sin(step) * 0.6);
      }
      if (level >= 4) {
        if (s % 4 === 2) hat(t, 0.04);
        if (s % 2 === 1) hat(t, 0.015);
        if (s % 2 === 0) arpNote(t, ch.pad[0] + 12, 0.06, 500, 0);
      }
      nextTime += STEP;
      step++;
    }
  }

  function setSlide(i, force) {
    if (i === slide && !force) return;
    slide = i;
    if (!ac) return;
    const t = ac.currentTime;
    const ch = CHORDS[Math.max(i, 0)];
    for (const { o, v } of padOscs) o.frequency.setTargetAtTime(hz(ch.pad[v]), t, 0.35);
    subOsc.frequency.setTargetAtTime(hz(ch.pad[0]), t, 0.1);
    padFilter.frequency.setTargetAtTime(380 + Math.max(i, 0) * 150, t, 1.2);
    padGain.gain.setTargetAtTime(0.085 + Math.max(i, 0) * 0.006, t, 0.9);
    tunnel = i === 4 ? 1 : 0;
    rainGain.gain.setTargetAtTime(tunnel ? 0.006 : 0.06, t, 0.6);
    rumbleGain.gain.setTargetAtTime(tunnel ? 0.30 : 0.10, t, 0.6);
    humGain.gain.setTargetAtTime(tunnel ? 0.012 : 0, t, 0.8);
  }

  function whoosh(dur = 2.2, amount = 1) {
    if (!ac) return;
    const t = ac.currentTime;
    const s = noiseSource(false);
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(240, t);
    f.frequency.exponentialRampToValueAtTime(2100, t + dur * 0.45);
    f.frequency.exponentialRampToValueAtTime(380, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * amount, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
    s.connect(f);
    f.connect(g);
    if (p) {
      p.pan.setValueAtTime(-0.6, t);
      p.pan.linearRampToValueAtTime(0.6, t + dur);
      g.connect(p);
      p.connect(bus);
      p.connect(reverb);
    } else g.connect(bus);
    s.start(t, Math.random(), dur + 0.1);
    // riser
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(55, t);
    o.frequency.exponentialRampToValueAtTime(220, t + dur * 0.9);
    const of = ac.createBiquadFilter();
    of.type = 'lowpass';
    of.frequency.setValueAtTime(200, t);
    of.frequency.exponentialRampToValueAtTime(2600, t + dur * 0.9);
    const og = ac.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.05 * amount, t + dur * 0.85);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur * 0.95);
    o.connect(of);
    of.connect(og);
    og.connect(bus);
    og.connect(reverb);
    o.start(t);
    o.stop(t + dur);
  }

  function impact(strength = 1) {
    if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(36, t + 0.5);
    const g = ac.createGain();
    env(g, t, 0.004, 0.7 * strength, 1.3);
    o.connect(g);
    g.connect(bus);
    o.start(t);
    o.stop(t + 1.5);
    const s = noiseSource(false);
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.6);
    const ng = ac.createGain();
    env(ng, t, 0.003, 0.34 * strength, 0.7);
    s.connect(f);
    f.connect(ng);
    ng.connect(bus);
    ng.connect(reverb);
    s.start(t, Math.random(), 0.9);
    // metallic shimmer on the chord
    const ch = CHORDS[Math.max(slide, 0)];
    for (const [m, det] of [[ch.arp[0] + 12, 0], [ch.arp[2] + 12, 7], [ch.arp[4], -6]]) {
      const so = ac.createOscillator();
      so.type = 'triangle';
      so.frequency.value = hz(m);
      so.detune.value = det;
      const sg = ac.createGain();
      env(sg, t, 0.01, 0.035 * strength, 1.8);
      so.connect(sg);
      sg.connect(reverb);
      sg.connect(delay);
      so.start(t);
      so.stop(t + 2);
    }
    // duck the pad for punch
    padGain.gain.cancelScheduledValues(t);
    padGain.gain.setTargetAtTime(0.03, t, 0.01);
    padGain.gain.setTargetAtTime(0.085 + Math.max(slide, 0) * 0.006, t + 0.18, 0.4);
  }

  function thunk(delayS = 0, gain = 0.5) {
    if (!ac) return;
    const t = ac.currentTime + delayS;
    kick(t, gain);
    const s = noiseSource(false);
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 2;
    const g = ac.createGain();
    env(g, t, 0.002, gain * 0.25, 0.09);
    s.connect(f);
    f.connect(g);
    g.connect(bus);
    g.connect(reverb);
    s.start(t, Math.random(), 0.15);
  }

  function powerOn() {
    if (!ac) return;
    let d = 0;
    for (let i = 0; i < 7; i++) {
      thunk(d, 0.3 + i * 0.045);
      d += 0.26 * Math.pow(0.84, i);
    }
    whoosh(2.4, 0.9);
  }

  function boom(delayS = 0, gain = 0.3) {
    if (!ac) return;
    const t = ac.currentTime + delayS;
    const s = noiseSource(false);
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 0.8);
    const g = ac.createGain();
    env(g, t, 0.006, gain, 1.1);
    s.connect(f);
    f.connect(g);
    g.connect(bus);
    g.connect(reverb);
    s.start(t, Math.random(), 1.3);
    // crackle
    const c = noiseSource(false);
    const cf = ac.createBiquadFilter();
    cf.type = 'highpass';
    cf.frequency.value = 3800;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.0001, t + 0.15);
    cg.gain.exponentialRampToValueAtTime(gain * 0.12, t + 0.3);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    c.connect(cf);
    cf.connect(cg);
    cg.connect(bus);
    c.start(t + 0.15, Math.random(), 1.2);
  }

  function thunder() {
    if (!ac) return;
    const t = ac.currentTime + 0.25;
    const s = noiseSource(false);
    s.playbackRate.value = 0.35;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 160;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.34, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    s.connect(f);
    f.connect(g);
    g.connect(bus);
    g.connect(reverb);
    s.start(t, Math.random(), 2.8);
  }

  return {
    start,
    setSlide,
    whoosh,
    impact,
    powerOn,
    boom,
    thunder,
    tick() {
      if (ac) thunk(0, 0.16);
    },
    get started() {
      return !!ac;
    },
    get muted() {
      return muted;
    },
    setMuted(m) {
      muted = m;
      if (ac) master.gain.setTargetAtTime(m ? 0 : 0.85, ac.currentTime, 0.06);
    },
    beatPhase() {
      if (!ac || ac.state !== 'running') return null;
      return (ac.currentTime - beat0) / BEAT;
    },
    setPaused(p) {
      if (!ac) return;
      if (p) ac.suspend();
      else ac.resume();
    },
    close() {
      clearInterval(timer);
      if (ac) {
        try {
          ac.close();
        } catch (e) { /* already closed */ }
        ac = null;
      }
    },
  };
}

export { BEAT };
