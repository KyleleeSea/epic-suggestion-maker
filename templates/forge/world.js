// Titan's Forge — shared uniforms, materials, procedural geometry and the global environment
// (lava sea, storm sky, cloud deck, obsidian spires, lava mist).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as S from './glsl.js';
import { Puffs } from './fx.js';

export const VOLCANO = new THREE.Vector3(0, 0, -3300);
export const VOLCANO_H = 330;
export const DECK_Y = 432;
export const CALDERA = new THREE.Vector3(-220, 0, -2085);

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- CPU noise for geometry sculpting
function ih(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 362437);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function n3(x, y, z, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let xf = x - xi, yf = y - yi, zf = z - zi;
  xf = xf * xf * (3 - 2 * xf); yf = yf * yf * (3 - 2 * yf); zf = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(ih(xi, yi, zi, s), ih(xi + 1, yi, zi, s), xf), l(ih(xi, yi + 1, zi, s), ih(xi + 1, yi + 1, zi, s), xf), yf),
    l(l(ih(xi, yi, zi + 1, s), ih(xi + 1, yi, zi + 1, s), xf), l(ih(xi, yi + 1, zi + 1, s), ih(xi + 1, yi + 1, zi + 1, s), xf), yf), zf);
}
export function fbm3(x, y, z, s = 0, oct = 4) {
  let a = 0.5, r = 0;
  for (let i = 0; i < oct; i++) { r += a * n3(x, y, z, s + i * 13); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; }
  return r;
}
export function ridged(x, y, z, s = 0, oct = 4) {
  let a = 0.5, r = 0;
  for (let i = 0; i < oct; i++) { r += a * (1 - Math.abs(n3(x, y, z, s + i * 13) * 2 - 1)); x *= 2.1; y *= 2.1; z *= 2.1; a *= 0.5; }
  return r;
}
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967295); };
}

// ---------------------------------------------------------------- shared uniforms
export function makeGlobals() {
  const ripples = [];
  for (let i = 0; i < 6; i++) ripples.push(new THREE.Vector4(0, 0, -100, 0));
  return {
    uTime: { value: 0 },
    uFlash: { value: 0 }, uFlashPos: { value: new THREE.Vector3(0, 400, -400) }, uFlashCol: { value: new THREE.Color(0.62, 0.78, 1.0) },
    uFogLow: { value: new THREE.Color(0.3, 0.06, 0.015) }, uFogHigh: { value: new THREE.Color(0.03, 0.03, 0.045) },
    uFogDensity: { value: 0.0022 }, uFogBase: { value: 0.00015 },
    uGlowDir: { value: new THREE.Vector3(0, 0.05, -1) }, uGlowCol: { value: new THREE.Color(1.6, 0.42, 0.07) }, uGlow: { value: 1 },
    uAbove: { value: 0 },
    uKeyDir: { value: new THREE.Vector3(-0.5, 0.45, -0.75).normalize() }, uKeyCol: { value: new THREE.Color(0.25, 0.35, 0.6) },
    uSkyCol: { value: new THREE.Color(0.035, 0.04, 0.06) }, uLavaLight: { value: 1 },
    uPointerPos: { value: new THREE.Vector3(0, -999, 0) }, uPointerPow: { value: 0 },
    uRipples: { value: ripples },
    uHotZone: { value: new THREE.Vector4(CALDERA.x, CALDERA.z, 260, 0.75) },
    uPtrLava: { value: new THREE.Vector2(0, 0) }, uPtrLavaPow: { value: 0 },
    uStorm: { value: 1 }, uColdDir: { value: new THREE.Vector3(-0.25, 0.42, -0.87).normalize() }, uErupt: { value: 0 },
  };
}

// ---------------------------------------------------------------- materials
export function rockMaterial(G, opts = {}) {
  const { tint = [0.05, 0.047, 0.05], gloss = 0.55, lavaY = 0, veins = 1, rivers = false, coneH = 1, side = THREE.FrontSide } = opts;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...G,
      uTint: { value: new THREE.Color(...tint) }, uGloss: { value: gloss }, uLavaY: { value: lavaY }, uVeins: { value: veins },
      uRivers: { value: 0.5 }, uConeH: { value: coneH }, uHotTop: { value: 0.4 },
    },
    vertexShader: S.ROCK_VERT, fragmentShader: S.ROCK_FRAG, side,
    defines: rivers ? { RIVERS: 1 } : {},
  });
}

export function slabMaterial(G, opts = {}) {
  const { tint = [0.05, 0.047, 0.05], seed = 1, mode = 0, lavaY = 0 } = opts;
  return new THREE.ShaderMaterial({
    uniforms: {
      ...G,
      tText: { value: null }, tGlow: { value: null },
      uSize: { value: new THREE.Vector3(60, 34, 10) }, uSeed: { value: seed }, uTint: { value: new THREE.Color(...tint) }, uLavaY: { value: lavaY },
      uTextOn: { value: 0 }, uReveal: { value: -1 }, uCool: { value: 0 }, uFlare: { value: 0 }, uMode: { value: mode },
      uPtr: { value: new THREE.Vector2(999, 999) }, uPtrPow: { value: 0 },
      uTexel: { value: new THREE.Vector2(1 / 2048, 1 / 1024) }, uGTexel: { value: new THREE.Vector2(1 / 512, 1 / 256) }, uDrip: { value: 0 },
    },
    vertexShader: S.SLAB_VERT, fragmentShader: S.SLAB_FRAG,
  });
}

export function lavaMaterial(G, hotBias = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { ...G, uHotBias: { value: hotBias } },
    vertexShader: S.LAVA_VERT, fragmentShader: S.LAVA_FRAG,
  });
}

export function fallMaterial(G, seed, power = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { ...G, uSeed: { value: seed }, uPower: { value: power } },
    vertexShader: S.FALL_VERT, fragmentShader: S.FALL_FRAG,
    transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

// Simple pulsing molten surface (hammer face, sigils, crater vents)
export function hotMaterial(G, power = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { ...G, uPower: { value: power } },
    vertexShader: S.LAVA_VERT,
    fragmentShader: /* glsl */`
      ${S.COMMON}
      uniform float uPower; varying vec3 vWorld;
      void main(){
        float n = fbm3(vWorld.xz*0.09 + vWorld.y*0.05 + vec2(0.0, uTime*0.25));
        vec3 col = lavaRamp(uPower*(0.45 + 0.9*n));
        gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- geometry
function warp(geo, fn) {
  const p = geo.attributes.position; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  p.needsUpdate = true;
  geo.deleteAttribute('normal'); geo.deleteAttribute('uv');
  geo.computeBoundingSphere(); geo.computeBoundingBox();
  return geo;
}

export function blockGeo(seed, amp = 0.05, seg = 9) {
  const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
  return warp(g, (v) => {
    const f = 3.1;
    const dx = fbm3(v.x * f + 5, v.y * f, v.z * f, seed, 3) - 0.5;
    const dy = fbm3(v.x * f, v.y * f + 9, v.z * f, seed + 3, 3) - 0.5;
    const dz = fbm3(v.x * f, v.y * f, v.z * f + 13, seed + 7, 3) - 0.5;
    // chip the corners harder than the faces
    const e = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
    const corner = (Math.abs(v.x) > 0.44 ? 1 : 0) + (Math.abs(v.y) > 0.44 ? 1 : 0) + (Math.abs(v.z) > 0.44 ? 1 : 0);
    const k = amp * (corner >= 2 ? 2.2 : 1) * (e > 0.3 ? 1 : 0.5);
    v.x += dx * k; v.y += dy * k; v.z += dz * k;
  });
}

function shard(seed, r, h, lean, segR = 7, segH = 9) {
  const g = new THREE.CylinderGeometry(0.012, r, h, segR, segH, false);
  g.translate(0, h / 2, 0);
  const rnd = rng(seed * 977 + 13);
  const la = rnd() * Math.PI * 2;
  return warp(g, (v) => {
    const t = clamp(v.y / h, 0, 0.9999);
    const prof = Math.pow(1 - t, 0.72) / Math.max(1 - t, 1e-3);     // keep it thick, then pinch near the tip
    const n = fbm3(v.x * 5 / r * 0.2 + seed, t * 3.2, v.z * 5 / r * 0.2, seed, 3);
    const s = (0.55 + n * 0.95) * Math.min(prof, 2.6);
    v.x *= s; v.z *= s;
    const step = Math.floor(t * 5 + n * 2) / 5;                        // faceted strata
    v.x += Math.cos(la) * lean * t * t * h + (step - t) * r * 0.25;
    v.z += Math.sin(la) * lean * t * t * h;
  });
}

export function spireGeo(seed) {
  const rnd = rng(seed * 131 + 7);
  const parts = [shard(seed, 0.2, 1, (rnd() - 0.5) * 0.35, 8, 11)];
  const n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = 0.1 + rnd() * 0.12;
    const s = shard(seed + i * 17 + 3, 0.09 + rnd() * 0.08, 0.3 + rnd() * 0.42, (rnd() - 0.5) * 0.7, 6, 6);
    s.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    parts.push(s);
  }
  const g = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}

// A tapering titan-cut pylon with a pyramidion tip (unit box footprint, y from -0.5 to 0.5).
export function obeliskGeo(seed, taper = 0.7, tip = 0.07) {
  const g = new THREE.BoxGeometry(1, 1, 1, 6, 26, 6);
  return warp(g, (v) => {
    const t = v.y + 0.5;
    const body = 1 - (1 - taper) * Math.min(t / (1 - tip), 1);
    const cap = t > 1 - tip ? Math.max(0.02, 1 - (t - (1 - tip)) / tip) : 1;
    const k = body * cap;
    // weathered notches: whole courses of stone bitten out of the corners
    const course = Math.floor(t * 13);
    const bite = n3(course * 1.7, seed * 3.1, Math.sign(v.x) * 2 + Math.sign(v.z), seed) > 0.66 && Math.abs(v.x) > 0.4 && Math.abs(v.z) > 0.4 ? 0.86 : 1;
    v.x *= k * bite; v.z *= k * bite;
    const f = 2.2;
    v.x += (fbm3(v.x * f + 5, t * 9, v.z * f, seed, 3) - 0.5) * 0.06;
    v.z += (fbm3(v.x * f, t * 9 + 9, v.z * f + 13, seed + 7, 3) - 0.5) * 0.06;
    v.y += (n3(v.x * 3, t * 20, v.z * 3, seed + 2) - 0.5) * 0.006;
  });
}

export function boulderGeo(seed, detail = 2) {
  const g = new THREE.IcosahedronGeometry(0.5, detail);
  return warp(g, (v) => {
    const n = fbm3(v.x * 2.2 + seed, v.y * 2.2, v.z * 2.2, seed, 3);
    const r = ridged(v.x * 1.4, v.y * 1.4 + seed, v.z * 1.4, seed + 5, 3);
    v.multiplyScalar(0.62 + n * 0.5 + r * 0.32);
    v.y *= 0.8;
  });
}

// A cone of revolution with ridged gullies. rTop = 0 gives a peak; open at the top otherwise.
export function coneGeo({ rBase, rTop, height, segA = 96, segH = 36, seed = 1, shape = 1.8, rough = 0.2, jag = 0, base = -14 }) {
  const pos = []; const idx = [];
  for (let j = 0; j <= segH; j++) {
    const t = j / segH;
    for (let i = 0; i <= segA; i++) {
      const a = (i / segA) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      let r = rTop + (rBase - rTop) * Math.pow(1 - t, shape);
      const gull = ridged(ca * 2.4 + seed, sa * 2.4, t * 0.7, seed, 4) - 0.5;
      const fine = fbm3(ca * 9 + 3, sa * 9, t * 6, seed + 9, 3) - 0.5;
      r *= 1 + (gull * 1.0 + fine * 0.5) * rough * (0.35 + 0.65 * (1 - t));
      r += (fine * 0.6 + gull * 0.4) * rough * 60 * t * (rTop > 0 ? 1 : (1 - t));
      let y = base + (height - base) * t;
      if (jag && j === segH) y += (ridged(ca * 5 + seed, sa * 5, 1.7, seed + 21, 3) - 0.45) * jag;
      if (jag && j === segH - 1) y += (ridged(ca * 5 + seed, sa * 5, 1.7, seed + 21, 3) - 0.45) * jag * 0.5;
      pos.push(sa * r, y, ca * r);
    }
  }
  const row = segA + 1;
  for (let j = 0; j < segH; j++) for (let i = 0; i < segA; i++) {
    const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// A jagged crater wall: a ring of rock with a ridged crest.
export function ringGeo({ radius, width, height, segA = 120, seed = 1 }) {
  const prof = [-1, -0.62, -0.25, 0, 0.3, 0.66, 1];
  const pos = []; const idx = [];
  for (let i = 0; i <= segA; i++) {
    const a = (i / segA) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const crest = 0.35 + ridged(ca * 3.1 + seed, sa * 3.1, 0.4, seed, 4) * 0.9;
    const spike = Math.pow(n3(ca * 11 + 2, sa * 11, 3.3, seed + 4), 2.2) * 0.9;
    const H = height * (crest + spike);
    const wob = (fbm3(ca * 2 + 7, sa * 2, 1.1, seed + 2, 3) - 0.5) * width * 0.8;
    for (let k = 0; k < prof.length; k++) {
      const t = prof[k];
      const jit = (n3(ca * 14 + k * 3.1, sa * 14, k * 1.7, seed + 11) - 0.5);
      const r = radius + wob + t * width * 0.5 * (1 + jit * 0.35);
      const y = -12 + (H + 12) * Math.pow(1 - Math.abs(t), 0.8) * (1 + jit * 0.45 * (1 - Math.abs(t)));
      pos.push(sa * r, y, ca * r);
    }
  }
  const row = prof.length;
  for (let i = 0; i < segA; i++) for (let k = 0; k < row - 1; k++) {
    const a = i * row + k, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function makeGeoLibrary() {
  const lib = {
    block: [blockGeo(1, 0.05), blockGeo(2, 0.07), blockGeo(3, 0.035, 7)],
    spire: [spireGeo(1), spireGeo(2), spireGeo(3), spireGeo(4)],
    boulder: [boulderGeo(1), boulderGeo(2), boulderGeo(3, 1)],
    obelisk: [obeliskGeo(1, 0.72, 0.06), obeliskGeo(2, 0.66, 0.08)],
    hex: new THREE.CylinderGeometry(1, 1, 1, 6, 1, false),
    link: new THREE.TorusGeometry(1, 0.27, 6, 12),
    slab: new THREE.BoxGeometry(1, 1, 1, 40, 40, 3),
    plane: new THREE.PlaneGeometry(1, 1),
  };
  lib.hex.deleteAttribute('normal'); lib.hex.deleteAttribute('uv');
  lib.link.scale(1, 1.5, 1);
  lib.link.deleteAttribute('normal'); lib.link.deleteAttribute('uv');
  lib.dispose = () => {
    [...lib.block, ...lib.spire, ...lib.boulder, ...lib.obelisk, lib.hex, lib.link, lib.slab, lib.plane].forEach((g) => g.dispose());
  };
  return lib;
}

// ---------------------------------------------------------------- environment
export function buildEnvironment(scene, G, lib, tier, avoid) {
  const disposables = [];
  // sky
  const skyGeo = new THREE.BoxGeometry(2, 2, 2);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: G, vertexShader: S.SKY_VERT, fragmentShader: S.SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.frustumCulled = false; sky.renderOrder = 10;
  scene.add(sky);
  disposables.push(skyGeo, skyMat);

  // lava sea
  const lavaGeo = new THREE.PlaneGeometry(16000, 16000, 1, 1);
  lavaGeo.rotateX(-Math.PI / 2);
  const lavaMat = lavaMaterial(G, 0);
  const lava = new THREE.Mesh(lavaGeo, lavaMat);
  lava.frustumCulled = false;
  scene.add(lava);
  disposables.push(lavaGeo, lavaMat);

  // cloud deck (only drawn from above)
  const deckMat = new THREE.ShaderMaterial({ uniforms: G, vertexShader: S.LAVA_VERT, fragmentShader: S.DECK_FRAG });
  const deck = new THREE.Mesh(lavaGeo, deckMat);
  deck.position.y = DECK_Y; deck.frustumCulled = false; deck.visible = false;
  scene.add(deck);
  disposables.push(deckMat);

  // obsidian spires scattered through the realm, kept clear of the flight corridors
  const spireMat = rockMaterial(G, { tint: [0.045, 0.042, 0.048], gloss: 0.7, veins: 1 });
  disposables.push(spireMat);
  const rnd = rng(90210);
  const count = tier.low ? 150 : 250;
  const per = lib.spire.map(() => []);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  let placed = 0, guard = 0;
  while (placed < count && guard++ < 6000) {
    const x = (rnd() * 2 - 1) * 1500, z = 500 - rnd() * 4300;
    const big = rnd();
    const h = 60 + big * big * 300 + (rnd() < 0.06 ? 240 : 0);
    const rad = h * (0.5 + rnd() * 0.5);
    if (avoid(x, z, rad * 0.22 + 20)) continue;
    e.set((rnd() - 0.5) * 0.16, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.16);
    q.setFromEuler(e); sc.set(rad, h, rad * (0.7 + rnd() * 0.6)); ps.set(x, -6, z);
    m.compose(ps, q, sc);
    per[Math.floor(rnd() * per.length)].push(m.clone());
    placed++;
  }
  per.forEach((list, i) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(lib.spire[i], spireMat, list.length);
    list.forEach((mm, k) => im.setMatrixAt(k, mm));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    scene.add(im);
  });

  // low boulders breaking the lava surface
  const bMat = rockMaterial(G, { tint: [0.04, 0.036, 0.038], gloss: 0.4, veins: 1.4 });
  disposables.push(bMat);
  const bl = [];
  for (let i = 0; i < (tier.low ? 90 : 170); i++) {
    const x = (rnd() * 2 - 1) * 1100, z = 420 - rnd() * 3900;
    const s = 14 + rnd() * rnd() * 70;
    if (avoid(x, z, s * 0.5 + 8)) continue;
    e.set(rnd() * 0.4, rnd() * 6.28, rnd() * 0.4); q.setFromEuler(e);
    sc.set(s * (0.8 + rnd() * 0.8), s * (0.35 + rnd() * 0.5), s * (0.8 + rnd() * 0.8)); ps.set(x, -1, z);
    bl.push(m.compose(ps, q, sc).clone());
  }
  const boulders = new THREE.InstancedMesh(lib.boulder[0], bMat, bl.length);
  bl.forEach((mm, k) => boulders.setMatrixAt(k, mm));
  boulders.computeBoundingSphere();
  scene.add(boulders);

  // lava mist drifting over the surface
  const mist = [];
  const mcount = tier.low ? 46 : 90;
  for (let i = 0; i < mcount; i++) {
    mist.push({ x: (rnd() * 2 - 1) * 520, y: 10 + rnd() * 34, z: 430 - rnd() * 2700, size: 130 + rnd() * 220, alpha: 0.35 + rnd() * 0.65 });
  }
  const mistFx = new Puffs(G, mist, { color: [0.3, 0.06, 0.012], dark: [0.03, 0.012, 0.01], opacity: 0.17, lit: 1 });
  scene.add(mistFx.mesh);

  return {
    sky, lava, deck, mistFx,
    update(cam) {
      sky.position.copy(cam.position);
      lava.position.set(cam.position.x, 0, cam.position.z);
      deck.position.set(cam.position.x, DECK_Y, cam.position.z);
      deck.visible = cam.position.y > DECK_Y + 2;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      mistFx.dispose();
      scene.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    },
  };
}
