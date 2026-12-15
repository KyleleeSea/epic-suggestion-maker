// Titan's Forge — mount / controller. Conducts the camera journey, the forging of each slab,
// lightning, pointer heat, quality scaling and the procedural score.
import * as THREE from 'three';
import { makeGlobals, makeGeoLibrary, buildEnvironment, VOLCANO, VOLCANO_H, DECK_Y, clamp, lerp, smooth } from './world.js';
import { buildSets } from './sets.js';
import { Embers, Sparks, Lightning } from './fx.js';
import { Post } from './post.js';
import { TextSurface, loadFont, fontReady, releaseFont } from './text.js';
import { ForgeAudio } from './audio.js';
import { buildUI } from './ui.js';
import { NOISE } from './glsl.js';
import meta from './meta.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

// Per-set atmosphere. Colours are linear HDR.
const MOODS = [
  { fogLow: [0.13, 0.024, 0.008], fogHigh: [0.022, 0.02, 0.03], fogD: 0.0011, fogB: 0.00012, key: [0.26, 0.36, 0.6], sky: [0.028, 0.04, 0.068], lava: 1.0, glow: 1.15, storm: 1, haze: 0.8, rays: 0.42, ray: [1, 0.5, 0.2], exp: 1.0, embers: 0.6, erupt: 0, rivers: 0.4, bolt: 5, lift: 0.19, bloom: 0.34 },
  { fogLow: [0.055, 0.046, 0.058], fogHigh: [0.018, 0.026, 0.044], fogD: 0.0013, fogB: 0.00014, key: [0.3, 0.42, 0.72], sky: [0.04, 0.056, 0.09], lava: 0.85, glow: 1.25, storm: 1, haze: 1.0, rays: 0.42, ray: [1, 0.5, 0.2], exp: 1.0, embers: 0.5, erupt: 0, rivers: 0.4, bolt: 4.5, lift: 0.07, bloom: 0.34 },
  { fogLow: [0.09, 0.024, 0.016], fogHigh: [0.022, 0.027, 0.042], fogD: 0.001, fogB: 0.00012, key: [0.36, 0.5, 0.85], sky: [0.04, 0.05, 0.075], lava: 0.85, glow: 0.6, storm: 1, haze: 0.5, rays: 0.22, ray: [0.8, 0.6, 0.6], exp: 1.02, embers: 0.45, erupt: 0, rivers: 0.5, bolt: 3, lift: 0.2, bloom: 0.34 },
  { fogLow: [0.15, 0.016, 0.01], fogHigh: [0.01, 0.032, 0.04], fogD: 0.0012, fogB: 0.00014, key: [0.1, 0.3, 0.34], sky: [0.016, 0.046, 0.052], lava: 1.9, glow: 0.3, storm: 1, haze: 1.0, rays: 0.15, ray: [1, 0.45, 0.15], exp: 0.98, embers: 0.9, erupt: 0, rivers: 0.6, bolt: 5, lift: 0.22, bloom: 0.34 },
  { fogLow: [0.1, 0.15, 0.24], fogHigh: [0.006, 0.01, 0.028], fogD: 0.0, fogB: 0.00045, key: [0.55, 0.72, 1.1], sky: [0.05, 0.065, 0.1], lava: 0.0, glow: 0.0, storm: 1, haze: 0.0, rays: 0.5, ray: [0.5, 0.68, 1], exp: 1.05, embers: 0.3, erupt: 0, rivers: 0.6, bolt: 2.8, lift: 0.0, bloom: 0.34 },
  { fogLow: [0.24, 0.055, 0.01], fogHigh: [0.07, 0.018, 0.008], fogD: 0.002, fogB: 0.0004, key: [0.5, 0.2, 0.08], sky: [0.05, 0.03, 0.025], lava: 1.8, glow: 0.8, storm: 1, haze: 1.0, rays: 0.4, ray: [1, 0.6, 0.25], exp: 0.94, embers: 0.9, erupt: 0.12, rivers: 0.8, bolt: 9, lift: 0.0, bloom: 0.34 },
  { fogLow: [0.17, 0.026, 0.006], fogHigh: [0.03, 0.013, 0.014], fogD: 0.0007, fogB: 0.0001, key: [0.5, 0.17, 0.06], sky: [0.03, 0.036, 0.055], lava: 1.1, glow: 1.5, storm: 1, haze: 0.6, rays: 0.45, ray: [1, 0.45, 0.15], exp: 1.0, embers: 0.8, erupt: 1, rivers: 1.3, bolt: 2.4, lift: 0.0, bloom: 0.36 },
];
const MOOD_KEYS = ['lift', 'fogD', 'fogB', 'lava', 'glow', 'storm', 'haze', 'rays', 'exp', 'embers', 'erupt', 'rivers', 'bolt', 'bloom'];
const MOOD_COLS = ['fogLow', 'fogHigh', 'key', 'sky', 'ray'];

export async function mount(container, options = {}) {
  const marks = { start: performance.now() };
  const slidesMeta = meta.slides;
  const COUNT = slidesMeta.length;
  const mode = options.mode === 'studio' ? 'studio' : 'view';
  const studio = mode === 'studio';
  const onSlideChange = typeof options.onSlideChange === 'function' ? options.onSlideChange : () => {};
  let texts = slidesMeta.map((m, i) => String(options.slides?.[i] ?? m.default));
  let from = String(options.from || '');
  const startSlide = clamp(options.startSlide | 0, 0, COUNT - 1);
  const useGate = !studio && startSlide === 0;

  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
  const rmF = reduce ? 0.25 : 1;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches || false;
  const small = coarse || Math.min(window.screen?.width || 9999, window.screen?.height || 9999) < 700;
  const tier = { low: small, px: 1000, maxPixels: small ? 1.7e6 : 3.9e6 };

  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  const canvas = document.createElement('canvas');
  canvas.className = 'ttf-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = true;
  renderer.setClearColor(0x070405, 1);
  renderer.info.autoReset = true;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const audio = new ForgeAudio();
  const ui = buildUI(container, {
    count: COUNT, studio,
    onMute: () => { muted = !muted; audio.setMuted(muted); ui.setMuted(muted); if (!muted) ensureAudio(); },
  });
  let muted = false;

  const fontPromise = loadFont(1500);

  // ------------------------------------------------------------ world
  const G = makeGlobals();
  G.uFlashCol.value.setRGB(1.6, 2.0, 2.6);
  const lib = makeGeoLibrary();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.8, 14000);
  const setsApi = buildSets(scene, G, lib, tier);
  const sets = setsApi.sets;
  const env = buildEnvironment(scene, G, lib, tier, setsApi.avoid);
  const embers = new Embers(G, small ? 9000 : 26000, 1000);
  scene.add(embers.points);
  const sparks = new Sparks(small ? 800 : 1800);
  scene.add(sparks.mesh);
  const lightning = new Lightning(scene, 3);
  const post = new Post(renderer, tier);

  // threshold sigil (begin moment)
  const sigilU = { uTime: G.uTime, uCharge: { value: 0 }, uAlpha: { value: 0 } };
  const sigilMat = new THREE.ShaderMaterial({
    uniforms: sigilU, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      ${NOISE}
      uniform float uTime; uniform float uCharge; uniform float uAlpha; varying vec2 vUv;
      float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p-a, ba = b-a; float h = clamp(dot(pa,ba)/dot(ba,ba), 0.0, 1.0); return length(pa - ba*h); }
      void main(){
        vec2 p = vUv*2.0 - 1.0; float r = length(p); float a = atan(p.x, p.y);
        float c = uCharge;
        float g = 0.0;
        g += smoothstep(0.012, 0.0, abs(r - 0.80)) * 0.9;
        g += smoothstep(0.006, 0.0, abs(r - 0.70)) * 0.6;
        float tk = abs(fract((a/6.2832 + uTime*0.012)*48.0) - 0.5);
        g += smoothstep(0.12, 0.05, tk) * smoothstep(0.03, 0.02, abs(r - 0.75)) * 0.7;
        float tk2 = abs(fract((a/6.2832 - uTime*0.02)*12.0) - 0.5);
        g += smoothstep(0.06, 0.02, tk2) * smoothstep(0.035, 0.02, abs(r - 0.615)) * 0.8;
        g += smoothstep(0.006, 0.0, abs(r - 0.56)) * 0.5;
        // rune: a peak struck by a bolt
        float d = min(seg(p, vec2(-0.3,-0.2), vec2(0.0,0.3)), seg(p, vec2(0.0,0.3), vec2(0.3,-0.2)));
        d = min(d, seg(p, vec2(-0.3,-0.2), vec2(0.3,-0.2)));
        d = min(d, seg(p, vec2(0.0,0.3), vec2(0.0,-0.02)));
        d = min(d, seg(p, vec2(-0.12,-0.34), vec2(0.12,-0.34)));
        g += smoothstep(0.022, 0.006, d) * (0.9 + c*2.0);
        float a01 = fract(a/6.2832 + 1.0);
        float arc = step(a01, c) * smoothstep(0.03, 0.012, abs(r - 0.90));
        g += arc * 2.5;
        g += smoothstep(0.004, 0.0, abs(r - 0.90)) * 0.35;
        float core = exp(-r*r*5.0) * (0.10 + c*1.4) + exp(-r*r*40.0) * c * 3.0;
        float pulse = 0.8 + 0.2*sin(uTime*1.7);
        vec3 col = lavaRamp(0.72 + c*0.7) * (g*pulse*0.55 + core);
        col *= uAlpha * smoothstep(1.0, 0.92, r);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const sigil = new THREE.Mesh(lib.plane, sigilMat);
  sigil.visible = false; sigil.renderOrder = 8; sigil.frustumCulled = false;
  scene.add(sigil);

  // ------------------------------------------------------------ text surfaces (pool of two)
  const surfaces = [new TextSurface(small ? 1280 : 2048, maxAniso), new TextSurface(small ? 1280 : 2048, maxAniso)];
  const slotSet = [-1, -1];
  const slab = sets.map(() => ({ reveal: -1, cool: 0, coolTo: 0, flare: 0 }));
  let fontOk = false;

  function drawSlot(slot) {
    const i = slotSet[slot]; if (i < 0) return;
    const s = sets[i], surf = surfaces[slot];
    surf.render(texts[i], s.fit.w / s.fit.h, { signature: i === COUNT - 1 ? from : '', heavy: i === 2 });
    s.u.tText.value = surf.tex; s.u.tGlow.value = surf.glow;
    s.u.uTexel.value.copy(surf.texel); s.u.uGTexel.value.copy(surf.gtexel);
    s.u.uTextOn.value = 1;
  }
  function claimSlot(i, keep) {
    let slot = slotSet.indexOf(i);
    if (slot < 0) {
      slot = slotSet.indexOf(-1);
      if (slot < 0) slot = slotSet[0] === keep ? 1 : 0;
      const old = slotSet[slot];
      if (old >= 0) { sets[old].u.uTextOn.value = 0; slab[old].reveal = -1; }
      slotSet[slot] = i;
    }
    drawSlot(slot);
    return slot;
  }

  // ------------------------------------------------------------ sizing
  let W = 2, H = 2, quality = 1, aspect = 1;
  function resize(force) {
    const r = container.getBoundingClientRect();
    const w = Math.max(2, Math.round(r.width)), h = Math.max(2, Math.round(r.height));
    if (!force && w === W && h === H) return;
    const aspectChanged = Math.abs(w / h - aspect) > 1e-3 || force === 'layout';
    W = w; H = h; aspect = w / h;
    let pr = Math.min(window.devicePixelRatio || 1, 2) * quality;
    if (w * h * pr * pr > tier.maxPixels) pr = Math.sqrt(tier.maxPixels / (w * h));
    pr = Math.max(pr, 0.5);
    const pw = Math.max(2, Math.round(w * pr)), ph = Math.max(2, Math.round(h * pr));
    renderer.setSize(pw, ph, false);
    post.setSize(pw, ph);
    camera.aspect = aspect;
    if (aspectChanged) {
      setsApi.layout(aspect);
      slotSet.forEach((_, slot) => drawSlot(slot));
      placeSigil();
      if (idlePose) refreshPose();
    }
    const fit = sets[0].fit;
    tier.px = ph / (2 * fit.tanV);
    embers.u.uPx.value = tier.px;
    setsApi.fountain.u.uPx.value = tier.px;
  }

  // ------------------------------------------------------------ camera rig
  const rig = {
    cur: useGate ? -1 : startSlide, travel: null, gate: useGate,
    pos: new V3(), quat: new THREE.Quaternion(), base: new V3(), settle: 1, shake: 0, roll: 0,
    par: new THREE.Vector2(), fovKick: 0, speed: 0,
  };
  const tmpM = new THREE.Matrix4(), tQ = new THREE.Quaternion(), tQ2 = new THREE.Quaternion(), tV = new V3(), tV2 = new V3(), tV3 = new V3();
  const lookQuat = (eye, target, out) => out.setFromRotationMatrix(tmpM.lookAt(eye, target, UP));

  function poseOf(i) {
    const s = sets[i], f = s.fit;
    const cyw = Math.cos(f.yaw), syw = Math.sin(f.yaw), cp = Math.cos(f.pitch), sp = Math.sin(f.pitch);
    const v = new V3(syw * cp, sp, cyw * cp), r = new V3(cyw, 0, -syw), u = new V3().crossVectors(v, r);
    const aimL = new V3().addScaledVector(r, f.cx).addScaledVector(u, f.cy);
    const posL = aimL.clone().addScaledVector(v, f.d);
    const pos = s.root.localToWorld(posL), aim = s.root.localToWorld(aimL);
    return { pos, aim, quat: lookQuat(pos, aim, new THREE.Quaternion()), center: s.root.localToWorld(new V3(0, 0, 0)), d: f.d };
  }
  function gatePose() {
    const s = sets[0];
    const pos = s.root.localToWorld(new V3(0, -s.centerY + 12, 340));
    const aim = s.root.localToWorld(new V3(0, 16, 0));
    return { pos, aim, quat: lookQuat(pos, aim, new THREE.Quaternion()), center: aim };
  }
  let idlePose = null, dbgPose = null;
  function refreshPose() { idlePose = rig.gate ? gatePose() : poseOf(Math.max(0, rig.cur)); }
  function placeSigil() {
    const gp = gatePose();
    const dir = gp.aim.clone().sub(gp.pos).normalize();
    sigil.position.copy(gp.pos).addScaledVector(dir, 96);
    sigil.quaternion.copy(gp.quat);
    const sz = Math.min(34, 96 * 2 * sets[0].fit.tanH * 0.62, 96 * 2 * sets[0].fit.tanV * 0.5);
    sigil.scale.set(sz, sz, 1);
  }

  const toWorld = (s, arr) => arr.map((p) => s.root.localToWorld(new V3(p[0], p[1], p[2])));

  let liveSet = -1;        // the set whose engraving is lit
  let lastNav = performance.now();

  function goTo(index, opts = {}) {
    index = clamp(index | 0, 0, COUNT - 1);
    if (rig.gate && !opts.fromGate) { begin(index); return; }
    if (index === rig.cur) {
      if (!rig.travel) slab[index].flare = Math.max(slab[index].flare, 0.5);
      return;
    }
    const src = rig.cur;
    const settled = !rig.travel || (rig.travel.t / rig.travel.T) > 0.85;
    const dest = sets[index];
    const pose = poseOf(index);
    const pts = [rig.pos.clone()];
    if (src >= 0 && settled && !opts.fromGate) pts.push(...toWorld(sets[src], sets[src].exit(sets[src].fit)));
    pts.push(...toWorld(dest, dest.entry(dest.fit)));
    pts.push(pose.pos);
    // drop near-duplicate points (keeps the spline well-behaved)
    for (let k = pts.length - 2; k > 0; k--) if (pts[k].distanceTo(pts[k + 1]) < 20 || pts[k].distanceTo(pts[k - 1]) < 20) pts.splice(k, 1);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    curve.arcLengthDivisions = 400;
    const len = curve.getLength();
    const T = opts.fromGate ? 3.5 : clamp(2.15 + len / 720, 2.5, 3.5);
    const fwd = tV.set(0, 0, -1).applyQuaternion(rig.quat);
    const aimA = rig.pos.clone().addScaledVector(fwd, 90);
    rig.travel = { t: 0, T, curve, q0: rig.quat.clone(), aimA, aimB: pose.center.clone(), qEnd: pose.quat, strikeAt: T * 0.8, prepared: false, struck: false, lastYaw: null, dest: index };
    rig.gate = false;
    rig.cur = index;
    // text: the leaving slab cools, the arriving slab waits for the strike
    if (src >= 0) { slab[src].coolTo = 1; }
    liveSet = -1;
    claimSlot(index, src);
    slab[index].reveal = -1; slab[index].cool = 0; slab[index].coolTo = 0; slab[index].flare = 0;
    sets[index].u.uCool.value = 0;
    dest.approach?.();
    moodFrom = moodNow(); moodTo = index;
    refreshPose();
    ui.setSlide(index); ui.setIdle(false); ui.live(true);
    lastNav = performance.now();
    audio.whoosh(T * 0.85);
    onSlideChange(index);
  }

  // ------------------------------------------------------------ moods
  let moodFrom = null, moodTo = Math.max(0, rig.cur);
  const mood = {};
  MOOD_KEYS.forEach((k) => { mood[k] = MOODS[moodTo][k]; });
  MOOD_COLS.forEach((k) => { mood[k] = MOODS[moodTo][k].slice(); });
  const keyDirs = sets.map((s) => new V3(-0.5, 0.45, -0.75).normalize().applyAxisAngle(UP, s.def.yaw));
  G.uColdDir.value.set(-0.42, 0.25, -0.87).normalize().applyAxisAngle(UP, sets[4].def.yaw);
  keyDirs[4].copy(G.uColdDir.value);
  const keyDir = keyDirs[moodTo].clone();
  function moodNow() {
    const snap = { keyDir: keyDir.clone() };
    MOOD_KEYS.forEach((k) => { snap[k] = mood[k]; });
    MOOD_COLS.forEach((k) => { snap[k] = mood[k].slice(); });
    return snap;
  }
  function updateMood(m) {
    const B = MOODS[moodTo], A = moodFrom;
    if (!A) return;
    MOOD_KEYS.forEach((k) => { mood[k] = lerp(A[k], B[k], m); });
    MOOD_COLS.forEach((k) => { for (let c = 0; c < 3; c++) mood[k][c] = lerp(A[k][c], B[k][c], m); });
    keyDir.copy(A.keyDir).lerp(keyDirs[moodTo], m).normalize();
  }
  const sunDir = new V3(0, 0.1, -1), sunTarget = new V3();
  function sunFor(i, out) {
    const s = sets[i];
    if (s.sun === 'cold') return out.copy(G.uColdDir.value);
    if (s.sun === 'fall') return out.copy(s.sunPos).sub(camera.position).normalize();
    if (s.sun === 'volcano') return out.set(VOLCANO.x, VOLCANO_H + 40, VOLCANO.z).sub(camera.position).normalize();
    return out.copy(G.uGlowDir.value);
  }

  // ------------------------------------------------------------ events
  let shock = 0, flashOv = 0, eruptKick = 0, rippleIdx = 0, time = 0;
  function ripple(x, z, strength) {
    G.uRipples.value[rippleIdx].set(x, z, time, strength);
    rippleIdx = (rippleIdx + 1) % 6;
  }
  const fxEnv = { sparks, lightning, audio, ripple, get time() { return time; } };

  function letterSparks(i, count, speed, cold = 0) {
    const slot = slotSet.indexOf(i); if (slot < 0) return;
    const pts = surfaces[slot].points; const n = pts.length / 2; if (!n) return;
    const s = sets[i], f = s.fit;
    const nrm = tV3.set(0, 0, 1).transformDirection(s.slab.matrixWorld);
    for (let k = 0; k < count; k++) {
      const j = Math.floor(Math.random() * n) * 2;
      tV.set((pts[j] - 0.5) * f.w, (pts[j + 1] - 0.5) * f.h, f.depth / 2 + 0.3).applyMatrix4(s.slab.matrixWorld);
      const sp = speed * (0.3 + Math.random());
      sparks.emit(tV.x, tV.y, tV.z,
        nrm.x * sp + (Math.random() - 0.5) * sp * 0.9, nrm.y * sp + (Math.random() - 0.2) * sp * 0.9, nrm.z * sp + (Math.random() - 0.5) * sp * 0.9,
        0.5 + Math.random() * 1.1, cold, 0.16 + Math.random() * 0.16);
    }
  }

  function strike(i, power = 1, quiet = false) {
    const s = sets[i], f = s.fit;
    s.root.updateMatrixWorld(true);
    const top = s.root.localToWorld(new V3((Math.random() - 0.5) * f.w * 0.5, f.h / 2 + 2, 0));
    const fromP = top.clone().add(new V3((Math.random() - 0.5) * 260, i === 4 ? 320 : (i === 5 ? 300 : Math.max(120, 440 - top.y)), -60 - Math.random() * 200).applyAxisAngle(UP, s.def.yaw));
    lightning.strike(fromP, top, { width: 1.15, power: 1.25 * power, life: reduce ? 0.3 : 0.6, forks: 4 });
    rig.shake = Math.min(1.2, rig.shake + 0.95 * power);
    shock = 1; flashOv = 0.22 * power * (reduce ? 0.3 : 1);
    const lavaY = s.def.lavaY || 0;
    const c = s.root.localToWorld(new V3(0, 0, 0));
    if (c.y - lavaY < 200) ripple(c.x, c.z, 1.7 * power);
    sparks.floorY = lavaY;
    sparks.burst(top, small ? 60 : 130, 70 * power, { life: 1.6, cold: i === 4 ? 0.8 : 0.25, up: 0.4, size: 0.3 });
    slab[i].reveal = 0; slab[i].cool = 0; slab[i].coolTo = 0;
    liveSet = i;
    s.strike(fxEnv);
    if (!quiet) { audio.setSlide(i); audio.hit(1); audio.clang(i === 2 ? 1.5 : 0.8); audio.thunder(0.05, 0.9); }
  }

  let lastFinale = 0;
  function finale() {
    const now = performance.now();
    if (now - lastFinale < 900) return;
    lastFinale = now; lastNav = now;
    const i = COUNT - 1;
    eruptKick = 1.4;
    rig.shake = Math.min(1.3, rig.shake + 1.0);
    shock = 1; flashOv = reduce ? 0.06 : 0.2;
    slab[i].flare = 1.2;
    letterSparks(i, small ? 160 : 380, 55);
    const vt = new V3(VOLCANO.x, VOLCANO_H, VOLCANO.z);
    for (let k = 0; k < 3; k++) {
      const a = vt.clone().add(new V3((Math.random() - 0.5) * 500, 260 + Math.random() * 260, (Math.random() - 0.5) * 300));
      const b = vt.clone().add(new V3((Math.random() - 0.5) * 240, 10 + Math.random() * 60, (Math.random() - 0.5) * 200));
      lightning.strike(a, b, { width: 3.6, power: 1.0, life: 0.5 + Math.random() * 0.35, forks: 3 });
    }
    const c = sets[i].root.position;
    ripple(c.x, c.z, 2.0);
    audio.boom(1); audio.clang(0.7);
  }

  function ambientStrike() {
    const fwd = tV.set(0, 0, -1).applyQuaternion(rig.quat); fwd.y = 0; fwd.normalize();
    const az = (Math.random() - 0.5) * 1.8, dist = 520 + Math.random() * 950;
    fwd.applyAxisAngle(UP, az);
    const gx = rig.pos.x + fwd.x * dist, gz = rig.pos.z + fwd.z * dist;
    const above = G.uAbove.value > 0.5;
    const a = new V3(gx + (Math.random() - 0.5) * 320, above ? rig.pos.y + 120 + Math.random() * 200 : 445, gz + (Math.random() - 0.5) * 320);
    const b = new V3(gx, above ? DECK_Y + 4 : Math.random() * 50, gz);
    if (rig.cur === 6 && Math.random() < 0.6) {
      a.set(VOLCANO.x + (Math.random() - 0.5) * 520, VOLCANO_H + 220 + Math.random() * 300, VOLCANO.z + (Math.random() - 0.5) * 300);
      b.set(VOLCANO.x + (Math.random() - 0.5) * 260, VOLCANO_H + Math.random() * 90, VOLCANO.z + (Math.random() - 0.5) * 200);
    }
    const d = a.distanceTo(rig.pos);
    lightning.strike(a, b, { width: 2.0 + d * 0.0016, power: 0.5 + Math.random() * 0.45, life: 0.3 + Math.random() * 0.3, forks: 2 + Math.floor(Math.random() * 3) });
    audio.thunder(Math.min(1.6, d / 900), 0.4 + Math.random() * 0.25);
  }

  // ------------------------------------------------------------ begin moment
  let charging = 0, beginTarget = 0;
  function ensureAudio() {
    if (studio) return;
    if (!audio.started) { audio.start(); audio.setMuted(muted); audio.setSlide(Math.max(0, rig.cur)); ui.audioReady(); }
    else audio.start();
  }
  function begin(target = 0) {
    if (!rig.gate || charging > 0) return;
    ensureAudio();
    charging = 0.0001; beginTarget = target;
    audio.charge(0.78);
    ui.setGate(false);
  }
  function detonate() {
    charging = 0;
    const c = sigil.position.clone();
    lightning.strike(c.clone().add(new V3(60, 430, -120)), c, { width: 0.9, power: 1.4, life: reduce ? 0.3 : 0.65, forks: 5 });
    sparks.floorY = 0;
    sparks.burst(c, small ? 180 : 420, 110, { life: 2.2, up: 0.2, size: 0.3 });
    rig.shake = 1.1; shock = 1; flashOv = reduce ? 0.08 : 0.32;
    ripple(c.x, c.z, 2.0);
    sigil.visible = false; sigilU.uCharge.value = 0;
    embers.u.uSuck.value.w = 0;
    audio.boom(0.9); audio.clang(0.6);
    goTo(beginTarget, { fromGate: true });
  }

  // ------------------------------------------------------------ pointer
  const ptr = { x: 0, y: 0, active: 0, lastMove: -1e9, down: false, sx: 0, sy: 0, st: 0, id: -1, type: 'mouse', moved: 0 };
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();
  const ndc = new THREE.Vector2();
  const hitP = new V3(), lastRip = new V3(1e9, 0, 0);
  let lastRipT = 0, emitAcc = 0, ptrSmooth = new THREE.Vector2();

  function setPointer(e) {
    const r = container.getBoundingClientRect();
    ptr.x = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
    ptr.y = clamp(-(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1), -1, 1);
    ptr.lastMove = performance.now();
  }
  function nav(dir) {
    const now = performance.now();
    if (rig.gate) { if (dir > 0) begin(0); return; }
    if (now - lastNavInput < 240) return;
    lastNavInput = now; lastNav = now;
    ui.setIdle(false);
    if (charging > 0) return;
    const target = rig.cur + dir;
    if (target >= COUNT) { finale(); return; }
    if (target < 0) { slab[0].flare = Math.max(slab[0].flare, 0.5); return; }
    goTo(target);
  }
  let lastNavInput = 0, wheelAcc = 0, wheelLock = 0;

  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button > 0) return;
    setPointer(e);
    ptr.down = true; ptr.sx = e.clientX; ptr.sy = e.clientY; ptr.st = performance.now(); ptr.id = e.pointerId; ptr.type = e.pointerType || 'mouse'; ptr.moved = 0;
    if (!studio) ensureAudio();
    if (rig.gate && !studio) begin(0);
  };
  const onPointerMove = (e) => {
    setPointer(e);
    if (ptr.down && e.pointerId === ptr.id) ptr.moved = Math.max(ptr.moved, Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy));
  };
  const onPointerUp = (e) => {
    if (!ptr.down || e.pointerId !== ptr.id) return;
    ptr.down = false;
    if (studio) return;
    const dx = e.clientX - ptr.sx, dy = e.clientY - ptr.sy, dtm = performance.now() - ptr.st;
    const dist = Math.hypot(dx, dy);
    if (dist < 14 && dtm < 600) { if (!rig.gate && charging <= 0) nav(1); return; }
    if (ptr.type !== 'mouse' && dist > 46 && dtm < 800) {
      const next = Math.abs(dx) > Math.abs(dy) ? dx < 0 : dy < 0;
      nav(next ? 1 : -1);
    }
  };
  const onPointerCancel = () => { ptr.down = false; };
  const onWheel = (e) => {
    if (studio) return;
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLock) { wheelAcc = 0; return; }
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    wheelAcc += d * (e.deltaMode === 1 ? 32 : 1);
    if (Math.abs(wheelAcc) > 36) {
      ensureAudio();
      nav(wheelAcc > 0 ? 1 : -1);
      wheelAcc = 0; wheelLock = now + 950;
    }
  };
  const onKey = (e) => {
    if (studio || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    let dir = 0;
    if ([' ', 'Enter', 'ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) dir = 1;
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) dir = -1;
    if (!dir) return;
    e.preventDefault();
    if (e.repeat) return;
    if (!studio) ensureAudio();
    nav(dir);
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  container.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKey);

  // ------------------------------------------------------------ frame
  let raf = 0, last = performance.now(), running = true, lost = false, destroyed = false;
  let ambT = 2.5, slowAcc = 0, slowFrames = 0, warm = 0, goodRuns = 0, upProbes = 3;
  const corners = [new V3(), new V3(), new V3(), new V3()];

  function updateRig(dt) {
    const tr = rig.travel;
    const activeK = clamp(1 - (performance.now() - ptr.lastMove - 2500) / 2500, 0, 1);
    rig.par.x += (ptr.x * activeK - rig.par.x) * (1 - Math.exp(-dt * 2.0));
    rig.par.y += (ptr.y * activeK - rig.par.y) * (1 - Math.exp(-dt * 2.0));
    if (tr) {
      tr.t += dt;
      const k = Math.min(tr.t / tr.T, 1);
      const u = k * k * k * (k * (6 * k - 15) + 10);
      tr.curve.getPointAt(u, rig.pos);
      const s1 = smooth(0.04, 0.7, k);
      tV.lerpVectors(tr.aimA, tr.aimB, s1);
      lookQuat(rig.pos, tV, tQ);
      const fwd = tV2.set(0, 0, -1).applyQuaternion(tQ);
      const yaw = Math.atan2(fwd.x, -fwd.z);
      if (tr.lastYaw !== null && dt > 0) {
        let dy = yaw - tr.lastYaw; if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2;
        const target = clamp(-(dy / dt) * 0.2, -0.3, 0.3) * (1 - smooth(0.66, 0.98, k)) * rmF;
        rig.roll += (target - rig.roll) * (1 - Math.exp(-dt * 2.6));
      }
      tr.lastYaw = yaw;
      tQ.multiply(tQ2.setFromAxisAngle(tV2.set(0, 0, 1), rig.roll));
      rig.quat.copy(tr.q0).slerp(tQ, smooth(0, 0.2, k));
      rig.quat.slerp(tr.qEnd, smooth(0.72, 1.0, k));
      const sp = Math.sin(Math.PI * k);
      rig.fovKick = Math.pow(sp, 1.5) * 13 * (reduce ? 0.3 : 1);
      rig.speed = sp * sp * (reduce ? 0 : 1);
      updateMood(smooth(0.12, 0.86, k));
      const dest = sets[tr.dest];
      if (!tr.prepared && tr.t >= tr.strikeAt - dest.strikeLead) { tr.prepared = true; dest.prepare(fxEnv); }
      if (!tr.struck && tr.t >= tr.strikeAt) { tr.struck = true; strike(tr.dest); }
      if (k >= 1) { rig.travel = null; rig.base.copy(rig.pos); rig.settle = 0; rig.hold = 0; rig.roll = 0; moodFrom = null; refreshPose(); }
    } else {
      const p = dbgPose || idlePose;
      rig.base.lerp(p.pos, 1 - Math.exp(-dt * 5));
      rig.settle = Math.min(1, rig.settle + dt / 3);
      const a = rig.settle * rig.settle * (3 - 2 * rig.settle);
      // the hold is never locked off: a slow creep toward the stone and a lazy lateral drift
      rig.hold = (rig.hold || 0) + dt;
      const dd = p.d || 0, push = dd * 0.075 * (1 - Math.exp(-rig.hold / 11)) * rmF;
      const ox = (Math.sin(time * 0.13) * 1.6 + Math.sin(time * 0.05 + 2.0) * dd * 0.022 * rmF + rig.par.x * (4.4 + dd * 0.02)) * a;
      const oy = (Math.sin(time * 0.17 + 1.0) * 0.9 + rig.par.y * (2.6 + dd * 0.012)) * a;
      const oz = (Math.sin(time * 0.09) * 1.5 - 1.2) * a - push;
      tV.set(ox, oy, oz).applyQuaternion(p.quat);
      rig.pos.copy(rig.base).add(tV);
      lookQuat(rig.pos, p.aim, tQ);
      rig.quat.slerp(tQ, 1 - Math.exp(-dt * 7));
      rig.fovKick *= Math.exp(-dt * 4); rig.speed *= Math.exp(-dt * 5);
    }
    // shake
    rig.shake *= Math.exp(-dt * 2.4);
    const amp = rig.shake * rig.shake * rmF;
    camera.position.copy(rig.pos);
    camera.quaternion.copy(rig.quat);
    if (amp > 0.0005) {
      const t = time * 31;
      camera.position.x += (Math.sin(t * 1.3) + Math.sin(t * 2.7 + 1)) * amp * 0.9;
      camera.position.y += (Math.sin(t * 1.7 + 2) + Math.sin(t * 3.1)) * amp * 0.9;
      camera.quaternion.multiply(tQ2.setFromEuler(new THREE.Euler(Math.sin(t * 2.1) * amp * 0.012, Math.sin(t * 1.9 + 1) * amp * 0.012, Math.sin(t * 2.5 + 2) * amp * 0.016)));
    }
    const fov = sets[0].fit.fovV + rig.fovKick + (charging > 0 ? -charging * 3 : 0);
    if (Math.abs(camera.fov - fov) > 1e-3 || camera.aspect !== aspect) { camera.fov = fov; camera.aspect = aspect; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(true);
  }

  function updatePointer(dt) {
    const now = performance.now();
    const idle = now - ptr.lastMove;
    const live = idle < 3500 || ptr.down;
    // when left alone, the heat source wanders by itself so the world keeps breathing
    const wx = Math.sin(time * 0.31) * 0.55, wy = Math.sin(time * 0.43 + 1.2) * 0.35;
    const tx = live ? ptr.x : wx, ty = live ? ptr.y : wy;
    ptrSmooth.x += (tx - ptrSmooth.x) * (1 - Math.exp(-dt * (live ? 12 : 1.2)));
    ptrSmooth.y += (ty - ptrSmooth.y) * (1 - Math.exp(-dt * (live ? 12 : 1.2)));
    const powT = rig.gate ? (live ? 0.6 : 0.2) : (live ? 1 : 0.4);
    ptr.active += (powT - ptr.active) * (1 - Math.exp(-dt * 3));
    ndc.copy(ptrSmooth);
    ray.setFromCamera(ndc, camera);
    const ci = rig.cur;
    let onSlab = false;
    sets.forEach((s, i) => { if (i !== ci) s.u.uPtrPow.value = 0; });
    if (ci >= 0) {
      const s = sets[ci];
      const nrm = tV.set(0, 0, 1).transformDirection(s.slab.matrixWorld);
      const cen = tV2.set(0, 0, s.fit.depth / 2).applyMatrix4(s.slab.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(nrm, cen);
      if (ray.ray.intersectPlane(plane, hitP)) {
        onSlab = true;
        G.uPointerPos.value.copy(hitP).addScaledVector(nrm, 7);
        const lp = tV3.copy(hitP); s.slab.worldToLocal(lp);
        s.u.uPtr.value.set(lp.x, lp.y);
        s.u.uPtrPow.value = ptr.active * (rig.travel ? 0.4 : 1);
      }
    }
    if (!onSlab) G.uPointerPos.value.copy(ray.ray.origin).addScaledVector(ray.ray.direction, 90);
    G.uPointerPow.value = ptr.active * (rig.gate ? 0.5 : 1);
    embers.u.uPtrO.value.copy(ray.ray.origin);
    embers.u.uPtrD.value.copy(ray.ray.direction);
    embers.u.uPtrPow.value = ptr.active;
    // lava under the pointer
    const lavaY = ci === 5 ? 150 : 0;
    plane.set(UP, -lavaY);
    let pow = 0;
    if (ray.ray.direction.y < -0.02 && ray.ray.intersectPlane(plane, hitP) && hitP.distanceTo(camera.position) < 900) {
      G.uPtrLava.value.set(hitP.x, hitP.z);
      pow = ptr.active;
      if (live && hitP.distanceTo(lastRip) > 28 && now - lastRipT > 170) { ripple(hitP.x, hitP.z, 0.55); lastRip.copy(hitP); lastRipT = now; }
    }
    G.uPtrLavaPow.value += (pow - G.uPtrLavaPow.value) * (1 - Math.exp(-dt * 4));
  }

  function updateSlabs(dt) {
    for (let i = 0; i < COUNT; i++) {
      const st = slab[i], u = sets[i].u;
      if (st.reveal >= 0) st.reveal = Math.min(st.reveal + dt * 0.95, 30);
      st.cool += (st.coolTo - st.cool) * (1 - Math.exp(-dt * 2.6));
      st.flare *= Math.exp(-dt * 1.7);
      u.uReveal.value = st.reveal; u.uCool.value = st.cool; u.uFlare.value = st.flare;
    }
    // sparks spitting out of the molten letters
    const i = liveSet;
    if (i >= 0 && slab[i].reveal >= 0) {
      const rv = slab[i].reveal;
      let rate = 4 + ptr.active * 6;
      if (rv < 1.5) rate += (small ? 220 : 520) * (1 - rv / 1.5);
      emitAcc += rate * dt;
      const n = Math.min(60, Math.floor(emitAcc)); emitAcc -= n;
      if (n > 0) letterSparks(i, n, rv < 1.5 ? 46 : 20, i === 4 && Math.random() < 0.3 ? 0.7 : 0);
    }
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    if (document.hidden || lost) return;
    const rawDt = dt;
    dt = Math.min(dt, 0.05);
    time += dt;
    G.uTime.value = time;

    // begin charge
    if (charging > 0) {
      charging = Math.min(1, charging + dt / 0.78);
      sigilU.uCharge.value = charging;
      embers.u.uSuck.value.set(sigil.position.x, sigil.position.y, sigil.position.z, charging * charging);
      rig.shake = Math.max(rig.shake, charging * 0.35);
      if (charging >= 1) detonate();
    }
    if (rig.gate) {
      sigil.visible = true;
      sigilU.uAlpha.value = Math.min(1, sigilU.uAlpha.value + dt * 0.8);
    }

    updateRig(dt);

    // atmosphere
    G.uFogLow.value.fromArray(mood.fogLow); G.uFogHigh.value.fromArray(mood.fogHigh);
    G.uFogDensity.value = mood.fogD; G.uFogBase.value = mood.fogB;
    G.uKeyCol.value.fromArray(mood.key); G.uSkyCol.value.fromArray(mood.sky); G.uKeyDir.value.copy(keyDir);
    G.uLavaLight.value = mood.lava; G.uGlow.value = mood.glow; G.uStorm.value = mood.storm;
    eruptKick *= Math.exp(-dt * 0.55);
    const erupt = mood.erupt + eruptKick;
    G.uErupt.value = erupt;
    setsApi.materials.volcano.uniforms.uRivers.value = mood.rivers + eruptKick * 0.8;
    setsApi.materials.volcano.uniforms.uHotTop.value = 0.4 + erupt * 0.9;
    setsApi.fountain.u.uPower.value = clamp(erupt, 0, 2.4);
    setsApi.fountain.points.visible = erupt > 0.3;
    setsApi.plume.u.uPower.value = 0.35 + erupt * 0.75;
    setsApi.plume.u.uOpacity.value = 0.1 + clamp(erupt, 0, 1) * 0.82;
    setsApi.plume.mesh.visible = rig.cur !== 5 || !!rig.travel;
    const cy = camera.position.y;
    G.uAbove.value = smooth(DECK_Y - 34, DECK_Y + 22, cy);
    G.uGlowDir.value.set(VOLCANO.x, 190, VOLCANO.z).sub(camera.position).normalize();
    if (mood.lift > 0.001) { G.uGlowDir.value.y += Math.tan(mood.lift); G.uGlowDir.value.normalize(); }
    embers.u.uDensity.value = mood.embers;
    sets[4].cumulus.mesh.visible = cy > 300;
    { const far = camera.position.distanceTo(sets[3].root.position) > 700; sets[3].chains.forEach((c) => { c.visible = !far; }); }

    updatePointer(dt);
    for (let i = 0; i < COUNT; i++) sets[i].update(dt, time, { active: liveSet === i });
    updateSlabs(dt);

    // lightning
    ambT -= dt;
    if (ambT <= 0 && !rig.gate) { ambT = mood.bolt * (0.45 + Math.random() * 1.1); ambientStrike(); }
    else if (ambT <= 0) { ambT = 5 + Math.random() * 5; ambientStrike(); }
    lightning.update(dt);
    G.uFlash.value = lightning.flash * (reduce ? 0.4 : 1);
    G.uFlashPos.value.copy(lightning.flashPos);
    sparks.update(dt);
    env.update(camera);

    // post
    const pu = post.u;
    shock *= Math.exp(-dt * 3.2); flashOv *= Math.exp(-dt * 9);
    pu.uTime.value = time;
    pu.uBloom.value = mood.bloom;
    pu.uHaze.value = mood.haze * (reduce ? 0.4 : 1) * (1 - G.uAbove.value);
    pu.uRays.value = mood.rays;
    pu.uRayCol.value.fromArray(mood.ray);
    pu.uExposure.value = mood.exp * (rig.gate ? 0.92 : 1);
    pu.uCA.value = 0.0022 + shock * 0.011 * rmF + rig.speed * 0.004;
    pu.uSpeed.value = rig.speed * 0.9;
    pu.uAnam.value = 0.015 + Math.min(1.2, lightning.flash) * 0.8 * (reduce ? 0.4 : 1);
    pu.uFlashOv.value = flashOv;
    const cross = Math.exp(-Math.pow((cy - (DECK_Y - 8)) / 34, 2));
    pu.uWhite.value = cross * 0.93;
    pu.uWhiteCol.value.setRGB(0.045 + G.uFlash.value * 0.25, 0.05 + G.uFlash.value * 0.3, 0.07 + G.uFlash.value * 0.4);
    // god-ray source
    const tr = rig.travel;
    if (tr && moodFrom) {
      const m = smooth(0.12, 0.86, tr.t / tr.T);
      sunFor(tr.dest, tV); sunDir.lerp(tV, clamp(m * 0.2 + dt * 2, 0, 1)).normalize();
    } else sunDir.lerp(sunFor(Math.max(0, rig.cur), tV), 1 - Math.exp(-dt * 3)).normalize();
    sunTarget.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
    const fwdDot = tV.set(0, 0, -1).applyQuaternion(camera.quaternion).dot(sunDir);
    const edge = 1 - smooth(1.0, 1.9, Math.max(Math.abs(sunTarget.x), Math.abs(sunTarget.y)));
    pu.uSun.value.set(sunTarget.x * 0.5 + 0.5, sunTarget.y * 0.5 + 0.5, fwdDot > 0.05 ? edge : 0);
    // keep haze off the engraving
    if (rig.cur >= 0) {
      const s = sets[rig.cur], f = s.fit;
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      corners[0].set(-f.w / 2, -f.h / 2, 5); corners[1].set(f.w / 2, -f.h / 2, 5); corners[2].set(-f.w / 2, f.h / 2, 5); corners[3].set(f.w / 2, f.h / 2, 5);
      for (const c of corners) {
        c.applyMatrix4(s.slab.matrixWorld).project(camera);
        if (c.z > 1) { x0 = 2; break; }
        x0 = Math.min(x0, c.x * 0.5 + 0.5); x1 = Math.max(x1, c.x * 0.5 + 0.5); y0 = Math.min(y0, c.y * 0.5 + 0.5); y1 = Math.max(y1, c.y * 0.5 + 0.5);
      }
      if (x0 > 1.5) pu.uHazeRect.value.set(2, 2, 2, 2); else pu.uHazeRect.value.set(x0, y0, x1, y1);
    } else pu.uHazeRect.value.set(2, 2, 2, 2);

    post.render(scene, camera);

    // idle affordance
    if (!studio) {
      const idleFor = performance.now() - lastNav;
      ui.setIdle(!rig.gate && !rig.travel && rig.cur < COUNT - 1 && idleFor > 6500);
      ui.setGate(rig.gate && charging <= 0 && time > 1.2);
    }

    // adaptive resolution: only ever steps down, and ignores hitches / hidden tabs
    warm += rawDt;
    if (warm > 4 && rawDt < 0.25) {
      slowAcc += rawDt; slowFrames++;
      if (slowFrames >= 90) {
        const avg = slowAcc / slowFrames;
        if (avg > 0.024 && quality > 0.56) { quality = Math.max(0.55, quality * 0.84); resize(true); warm = 2; goodRuns = 0; }
        else if (avg < 0.0185 && quality < 1 && upProbes > 0) {
          // a slow spell (start-up, a busy machine) should not cost resolution for the whole session
          if (++goodRuns >= 8) { quality = Math.min(1, quality / 0.84); upProbes--; resize(true); warm = 2; goodRuns = 0; }
        } else goodRuns = 0;
        slowAcc = 0; slowFrames = 0;
      }
    }
  }

  // ------------------------------------------------------------ lifecycle
  const ro = new ResizeObserver(() => { if (!destroyed) resize(false); });
  ro.observe(container);
  const onVis = () => { audio.setHidden(document.hidden); last = performance.now(); };
  document.addEventListener('visibilitychange', onVis);
  const onLost = (e) => { e.preventDefault(); lost = true; };
  const onRestored = () => { lost = false; last = performance.now(); resize('layout'); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  resize('layout');
  marks.built = performance.now();
  fontOk = await fontPromise;
  marks.font = performance.now();
  if (destroyed) return null;
  if (!fontOk) {
    // Cinzel may arrive late: redraw the stone when it does
    document.fonts?.ready?.then(() => { if (!destroyed && !fontOk && fontReady()) { fontOk = true; slotSet.forEach((_, slot) => drawSlot(slot)); } });
  }

  // initial state
  if (useGate) {
    claimSlot(0, -1);
    refreshPose();
    rig.pos.copy(idlePose.pos); rig.base.copy(idlePose.pos); rig.quat.copy(idlePose.quat);
    placeSigil();
    sigil.visible = true;
  } else {
    claimSlot(startSlide, -1);
    refreshPose();
    rig.pos.copy(idlePose.pos); rig.base.copy(idlePose.pos); rig.quat.copy(idlePose.quat);
    sets[5].settle?.();
    liveSet = startSlide;
    slab[startSlide].reveal = studio ? 30 : 0;
    if (!studio) { slab[startSlide].reveal = -1; setTimeout(() => { if (!destroyed && liveSet === startSlide && slab[startSlide].reveal < 0) strike(startSlide, 0.8, true); }, 450); }
    ui.setSlide(startSlide); ui.live(true);
    sparks.floorY = sets[startSlide].def.lavaY || 0;
  }
  camera.position.copy(rig.pos); camera.quaternion.copy(rig.quat);
  camera.fov = sets[0].fit.fovV; camera.aspect = aspect; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  env.update(camera);

  try {
    await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 2500))]);
  } catch { /* fall through: shaders compile on first use */ }
  if (destroyed) return null;
  marks.compiled = performance.now();
  last = performance.now();
  frame(last);
  marks.frame = performance.now();
  // one presented frame, but never hang on rAF (background tabs do not fire it)
  await new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 300); });
  if (destroyed) return null;
  if (!useGate) setTimeout(() => { if (!destroyed) onSlideChange(startSlide); }, 0);

  const controller = {
    goTo(index) { if (destroyed) return; if (rig.gate) { begin(clamp(index | 0, 0, COUNT - 1)); return; } goTo(index); },
    setSlides(next, nextFrom = '') {
      if (destroyed) return;
      const old = texts, oldFrom = from;
      texts = slidesMeta.map((m, i) => { const v = next?.[i]; return (typeof v === 'string' && v.length) ? v : m.default; });
      from = String(nextFrom || '');
      slotSet.forEach((i, slot) => {
        if (i < 0) return;
        if (texts[i] !== old[i] || (i === COUNT - 1 && from !== oldFrom)) {
          drawSlot(slot);
          if (i === liveSet) slab[i].flare = Math.max(slab[i].flare, 0.45);
        }
      });
    },
    destroy() {
      if (destroyed) return;
      destroyed = true; running = false;
      releaseFont();
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      container.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      audio.destroy();
      surfaces.forEach((s) => s.dispose());
      embers.dispose(); sparks.dispose(); lightning.dispose();
      env.dispose(); setsApi.dispose(); lib.dispose();
      sigilMat.dispose(); post.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch { /* ignore */ }
      while (container.firstChild) container.removeChild(container.firstChild);
    },
    // internals exposed for debugging in the console
    _dbg: { marks, cam(x, y, z, tx, ty, tz) { if (x === undefined) { dbgPose = null; return; } const pos = new V3(x, y, z), aim = new V3(tx, ty, tz); dbgPose = { pos, aim, quat: lookQuat(pos, aim, new THREE.Quaternion()), center: aim }; rig.base.copy(pos); rig.settle = 0; },
      rig, sets, G, post, camera, mood, strike, finale, get quality() { return quality; }, get time() { return time; }, renderer, lightning, sparks },
  };
  return controller;
}
