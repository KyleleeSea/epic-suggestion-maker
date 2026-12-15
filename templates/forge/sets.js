// Titan's Forge — the seven set-pieces. Each owns one stone slab (the text surface) and the
// colossal architecture around it. Dressing is laid out from the camera fit, so every set
// re-composes itself for any container aspect (phone portrait to ultrawide).
import * as THREE from 'three';
import {
  VOLCANO, VOLCANO_H, CALDERA, clamp, lerp, smooth, rng, n3,
  rockMaterial, slabMaterial, lavaMaterial, fallMaterial, hotMaterial, coneGeo, ringGeo,
} from './world.js';
import { Puffs, Fountain } from './fx.js';

const rad = (d) => d * Math.PI / 180;

export function slabDims(aspect) {
  const a = clamp(aspect * 0.95, 0.62, 1.85);
  const h = Math.sqrt(2300 / a);
  return { w: h * a, h, depth: 10 };
}

// Camera fit for one set. On landscape containers the slab is a monument inside an establishing
// shot (cam.fill of the frame width, placed by cam.shift, seen from a small orbit cam.yaw/pitch);
// on portrait it grows to fill the width and the shot straightens up.
export function computeFit(aspect, cam = {}) {
  const dims = slabDims(aspect);
  const land = smooth(0.75, 1.35, aspect);
  const fovV = lerp(50, cam.fov ?? 38, smooth(0.7, 1.3, aspect));
  const fillW = lerp(0.86, cam.fill ?? 0.44, land);
  const fillH = 0.62;
  const sL = cam.shift || [0, 0], sP = cam.shiftP || [0, -0.06];
  const shift = [lerp(sP[0], sL[0], land), lerp(sP[1], sL[1], land)];
  const yaw = (cam.yaw || 0) * lerp(0.3, 1, land), pitch = (cam.pitch || 0) * lerp(0.45, 1, land);
  const tanV = Math.tan(rad(fovV / 2)), tanH = tanV * aspect;
  const dist = Math.max(dims.h / 2 / (tanV * fillH), dims.w / 2 / (tanH * fillW));
  const d = dist + dims.depth / 2;
  const cx = -shift[0] * 2 * dist * tanH, cy = -shift[1] * 2 * dist * tanV;
  const ty = Math.tan(yaw), tp = Math.tan(pitch);
  const fit = {
    ...dims, aspect, land, fovV, tanV, tanH, d, cx, cy, yaw, pitch,
    fracW: dims.w / 2 / (dist * tanH), fracH: dims.h / 2 / (dist * tanV),
    // local x / y that lands on a given fraction of the half-screen at local depth z
    X: (frac, z = 0) => cx + frac * (d - z) * tanH + ty * z,
    Y: (frac, z = 0) => cy + frac * (d - z) * tanV + tp * z,
    // local x / y at depth z that hides exactly behind the point x / y of the slab plane
    BX: (x, z) => cx + (x - cx) * (d - z) / d + ty * z,
    BY: (y, z) => cy + (y - cy) * (d - z) / d + tp * z,
  };
  return fit;
}

const DEFS = [
  { name: 'gate', x: 0, z: 0, yaw: 0, baseY: 30, mode: 0, tint: [0.05, 0.046, 0.05], cam: { fill: 0.4, shift: [0, -0.1], pitch: -0.09 } },
  { name: 'canyon', x: -520, z: -860, yaw: -0.21, baseY: 18, mode: 3, tint: [0.05, 0.05, 0.056], cam: { fill: 0.38, shift: [0, -0.07], pitch: 0.075 } },
  { name: 'anvil', x: 200, z: -1320, yaw: -0.3, baseY: 24, mode: 1, tint: [0.04, 0.043, 0.052], cam: { fill: 0.3, shift: [0.03, -0.12], yaw: 0.17, pitch: 0.07, shiftP: [0, -0.1] } },
  { name: 'caldera', x: -220, z: -1980, yaw: 0.25, fixedY: 128, mode: 0, tint: [0.05, 0.047, 0.05], cam: { fill: 0.4, shift: [0.05, 0.09], yaw: -0.15, pitch: 0.17, shiftP: [0, 0] } },
  { name: 'summit', x: 560, z: -2560, yaw: -0.2, baseY: 528, mode: 0, tint: [0.05, 0.055, 0.068], cam: { fill: 0.36, shift: [-0.17, -0.07], yaw: 0.15, pitch: 0.1 } },
  { name: 'heart', x: 0, z: -3340, yaw: 0, baseY: 156, mode: 2, tint: [0.05, 0.044, 0.042], lavaY: 150, cam: { fill: 0.4, shift: [0.13, -0.14], yaw: -0.1, shiftP: [0, -0.1] } },
  { name: 'finale', x: 190, z: -2085, yaw: 0.155, baseY: 46, mode: 0, tint: [0.05, 0.046, 0.05], cam: { fill: 0.36, shift: [-0.2, -0.15], pitch: -0.03, shiftP: [0, -0.085] } },
];

export function buildSets(scene, G, lib, tier) {
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };
  const M = {
    basalt: track(rockMaterial(G, { tint: [0.05, 0.046, 0.05], gloss: 0.6, veins: 1 })),
    dark: track(rockMaterial(G, { tint: [0.034, 0.032, 0.036], gloss: 0.75, veins: 0.6 })),
    iron: track(rockMaterial(G, { tint: [0.036, 0.04, 0.05], gloss: 1.0, veins: 0 })),
    column: track(rockMaterial(G, { tint: [0.06, 0.052, 0.05], gloss: 0.5, veins: 1.2 })),
    summit: track(rockMaterial(G, { tint: [0.06, 0.066, 0.08], gloss: 0.7, veins: 0 })),
    crater: track(rockMaterial(G, { tint: [0.06, 0.046, 0.04], gloss: 0.5, veins: 1.6, lavaY: 150, side: THREE.BackSide })),
    craterRock: track(rockMaterial(G, { tint: [0.05, 0.042, 0.04], gloss: 0.6, veins: 1.6, lavaY: 150 })),
    volcano: track(rockMaterial(G, { tint: [0.045, 0.04, 0.04], gloss: 0.4, veins: 0.6, rivers: true, coneH: VOLCANO_H })),
    hot: track(hotMaterial(G, 1)),
  };

  const mesh = (geo, mat, parent) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; };
  const block = (parent, mat = M.basalt, v = 0) => mesh(lib.block[v % 3], mat, parent);
  const put = (m, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => { m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, rz); };

  const sets = DEFS.map((def, i) => {
    const root = new THREE.Group();
    root.position.set(def.x, 0, def.z); root.rotation.y = def.yaw;
    scene.add(root);
    const hang = new THREE.Group(); root.add(hang);
    const mat = track(slabMaterial(G, { tint: def.tint, seed: i * 3.71 + 1.3, mode: def.mode, lavaY: def.lavaY || 0 }));
    const slab = mesh(lib.slab, mat, hang);
    slab.frustumCulled = false;
    return {
      i, def, root, hang, slab, u: mat.uniforms, fit: null, centerY: 0,
      entry: () => [], exit: () => [], layout: () => {}, update: () => {}, prepare: () => {}, strike: () => {}, finale: null,
      strikeLead: 0, sun: 'glow',
    };
  });

  // =========================================================== 0 — THE MONOLITH GATE
  {
    const s = sets[0], r = s.root;
    const plinth = [block(r, M.basalt, 0), block(r, M.basalt, 1), block(r, M.dark, 2)];
    const pyl = [mesh(lib.obelisk[0], M.dark, r), mesh(lib.obelisk[1], M.dark, r)];
    const caps = [block(r, M.basalt, 2), block(r, M.basalt, 0)];
    const lintel = block(r, M.dark, 1), lintel2 = block(r, M.basalt, 2);
    const far = [mesh(lib.obelisk[1], M.dark, r), mesh(lib.obelisk[0], M.dark, r), mesh(lib.obelisk[0], M.dark, r), mesh(lib.obelisk[1], M.dark, r)];
    const teeth = [];
    for (let k = 0; k < 10; k++) teeth.push(mesh(lib.spire[k % 4], M.basalt, r));
    s.entry = () => [[0, -16, 300]];
    s.exit = (f) => [[0, f.h * 0.5 + 16, -60]];
    s.layout = (f) => {
      const ly = -s.centerY, pt = -f.h / 2;
      put(plinth[0], 0, pt - 5, -3, f.w * 1.1, 10.5, 24);
      put(plinth[1], 0, pt - 15, -1, f.w * 1.42, 12, 40);
      put(plinth[2], 0, (pt - 20 + ly) / 2 - 3, 2, f.w * 1.95, (pt - 20) - ly + 14, 64);
      // the gate towers behind the slab: the stone stands against a slot of burning sky
      const zf = -150, hw = (f.d - zf) * f.tanH, hv = (f.d - zf) * f.tanV;
      const inner = Math.max(f.X(0.56, zf), f.BX(f.w / 2, zf) + 0.1 * hw) - f.cx;
      const pw = Math.max(40, 0.24 * hw);
      const topY = Math.max(f.Y(0.42, zf), f.BY(f.h / 2, zf) + 0.14 * hv);
      const lh = Math.max(18, 0.13 * hv);
      const ph = topY + lh * 3.4 - ly;
      pyl.forEach((p, k) => {
        const sgn = k ? 1 : -1;
        put(p, sgn * (inner + pw / 2), ly + ph / 2 - 8, zf, pw, ph, pw * 1.1, 0, sgn * 0.12, sgn * -0.006);
        put(caps[k], sgn * (inner + pw * 0.42), topY - 4, zf - 6, pw + 8, 8, pw * 0.7);
      });
      put(lintel, 0, topY + lh / 2, zf - 8, (inner + pw) * 2 + 36, lh, pw * 0.55);
      put(lintel2, 0, topY + lh + 4, zf - 8, (inner + pw) * 2 + 16, 8, pw * 0.5);
      // an avenue of colossal obelisks marching toward the forge
      // (fixed world spots: they must stay clear of the canyon and the anvil)
      put(far[0], -300, ly + 200, -520, 80, 420, 80, 0, 0.2, 0.012);
      put(far[1], 300, ly + 220, -560, 86, 460, 86, 0, -0.3, -0.012);
      put(far[2], -150, ly + 250, -1050, 100, 520, 100, 0, 0.5, 0);
      put(far[3], 460, ly + 235, -940, 96, 490, 96, 0, 0.1, 0);
      const rn = rng(11);
      teeth.forEach((t, k) => {
        const sgn = k % 2 ? 1 : -1;
        const dx = f.w * 0.62 + 14 + rn() * f.w * 1.1, dz = -100 + rn() * 130;
        const hh = 26 + rn() * 46;
        put(t, sgn * dx, ly - 3, dz, hh * 0.9, hh, hh * 0.8, 0, rn() * 6, sgn * 0.12);
      });
    };
  }

  // =========================================================== 1 — THE BASALT CANYON
  {
    const s = sets[1], r = s.root;
    const MAXC = tier.low ? 560 : 760;
    const cols = new THREE.InstancedMesh(lib.hex, M.column, MAXC);
    cols.frustumCulled = false;
    r.add(cols);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    s.entry = () => [[0, 46, 560], [0, 14, 270]];
    s.exit = () => [[0, 265, 70]];
    s.layout = (f) => {
      const ly = -s.centerY;
      let n = 0;
      const add = (x, z, top, rr) => {
        if (n >= MAXC) return;
        const H = top - ly + 14;
        e.set(0, Math.floor((n * 7.13) % 6) * Math.PI / 3 + (n % 5) * 0.03, 0); q.setFromEuler(e);
        ps.set(x, ly - 14 + H / 2, z); sc.set(rr, H, rr);
        cols.setMatrixAt(n++, m.compose(ps, q, sc));
      };
      const hw = f.w / 2 + 3.5;
      const R = 9.2, step = 15.6;
      const slabBot = -f.h / 2, slabTop = f.h / 2;
      const zEnd = tier.low ? 440 : 540;
      const zBack = tier.low ? -330 : -520;
      const gap = lerp(16, 34, f.land);
      // side walls: stepped organ pipes rising away from the lava channel; the canyon runs on
      // past the slab and opens onto the burning horizon
      for (let side = -1; side <= 1; side += 2) {
        for (let row = 0; row < 4; row++) {
          for (let z = zBack + (row % 2) * step * 0.5; z < zEnd; z += step * (row === 3 ? 1.5 : 1)) {
            const k = n3(z * 0.045 + row * 3.3, side * 2.1, row * 1.7, 5);
            const k2 = n3(z * 0.21, side * 5.0 + row, 0.5, 9);
            const near = smooth(170, 20, z) * smooth(-90, 0, z);
            const far = smooth(zBack + 160, zBack, z);
            let top = ly + 26 + row * 46 + k * 70 + k2 * 18 + near * (40 + row * 26);
            if (row === 0) top = Math.min(top, ly + 30 + k * 40 + near * 30);
            top = ly + (top - ly) * (1 - far * 0.6) * (1 - 0.35 * smooth(-60, zBack, z));
            const pinch = -smooth(-40, zBack, z) * 26;
            const x = side * (hw + gap - pinch + R * 0.9 + row * R * 1.62 + (k2 - 0.5) * 2.4);
            add(x, z, top, R + (row === 3 ? 3 : 0));
          }
        }
      }
      // buttress of low columns behind the slab
      for (let row = 0; row < 2; row++) {
        const z = -9 - R - row * R * 1.6;
        for (let x = -hw + (row % 2) * step * 0.5; x <= hw; x += step) {
          const k = n3(x * 0.05, row * 2.2, 4.4, 14);
          add(x, z, slabBot + 6 - row * 9 + k * 10, R);
        }
      }
      // pedestal steps under the slab
      for (let row = 0; row < 4; row++) {
        const z = 2 + row * R * 1.55;
        for (let x = -hw + R * 0.6 + (row % 2) * step * 0.5; x <= hw - R * 0.4; x += step) {
          const k = n3(x * 0.3, row * 1.3, 8.8, 21);
          const top = row === 0 ? slabBot + 0.5 : slabBot - row * 7 - k * 7;
          add(x, z, Math.max(top, ly + 3), R);
        }
      }
      // broken stumps in the channel
      const rn = rng(77);
      for (let k = 0; k < 34; k++) {
        const z = (k < 22 ? 70 + rn() * (zEnd - 110) : -60 + rn() * (zBack + 90)), x = (rn() * 2 - 1) * (hw + gap - 12);
        if (Math.abs(x) < 9 && rn() < 0.7) continue;
        add(x, z, ly + 1.5 + rn() * 9 * (Math.abs(x) / hw), R * (0.7 + rn() * 0.4));
      }
      cols.count = n;
      cols.instanceMatrix.needsUpdate = true;
    };
  }

  // =========================================================== 2 — THE ANVIL
  {
    const s = sets[2], r = s.root;
    const body = block(r, M.iron, 0), face = block(r, M.iron, 2), waist = block(r, M.iron, 1), foot = block(r, M.dark, 0), island = mesh(lib.boulder[1], M.basalt, r);
    const hornGeo = track(new THREE.ConeGeometry(0.5, 1, 9, 6));
    hornGeo.deleteAttribute('normal'); hornGeo.deleteAttribute('uv');
    const horn = mesh(hornGeo, M.iron, r), heel = block(r, M.iron, 1);
    // the hammer swings in the plane of the screen: haft reaching in from the left, head over the face
    const arm = new THREE.Group(); arm.rotation.y = Math.PI / 2; r.add(arm);
    const pivot = new THREE.Group(); arm.add(pivot);
    const head = block(pivot, M.iron, 1), headBand1 = block(pivot, M.dark, 2), headBand2 = block(pivot, M.dark, 2);
    const hGeo = track(new THREE.CylinderGeometry(1, 1, 1, 8, 1));
    hGeo.rotateX(Math.PI / 2); hGeo.deleteAttribute('normal'); hGeo.deleteAttribute('uv');
    const handle = mesh(hGeo, M.dark, pivot);
    const hotMat = track(hotMaterial(G, 0.4));
    const hotFace = mesh(lib.block[2], hotMat, pivot);
    const spikes = [];
    for (let k = 0; k < 8; k++) spikes.push(mesh(lib.spire[(k + 1) % 4], M.dark, r));
    const L = 190;
    let ang = -0.07, vel = 0, phase = 'idle', hold = 0;
    let topY = 0, bw = 0;
    s.strikeLead = 0.34;
    s.entry = () => [[-120, 70, 340]];
    s.exit = () => [[-175, 46, 30]];
    s.layout = (f) => {
      const ly = -s.centerY;
      bw = f.w + 14;
      topY = f.h / 2 + 6;
      const botY = -topY, bh = topY - botY;
      const wh = clamp((botY - ly) * 0.5, 6, 30);
      put(body, 0, 0, -27, bw, bh, 58);
      put(face, 0, topY - 3.5, -27, bw + 9, 8, 66);
      put(waist, 0, botY - wh / 2, -27, bw * 0.6, wh, 44);
      put(foot, 0, (botY - wh + ly) / 2 - 3, -27, bw * 1.12, Math.max(8, botY - wh - ly + 6), 72);
      put(island, 0, ly + 1, -27, bw * 2.2, 18, 180);
      const hl = bw * 0.5, hr = bh * 0.4;
      put(horn, bw / 2 + hl / 2 - 3, topY - hr * 0.56, -27, hr, hl, 44, 0, 0, -Math.PI / 2);
      put(heel, -(bw / 2 + bw * 0.08), topY - bh * 0.19, -27, bw * 0.2, bh * 0.38, 54);
      const headH = 27;
      arm.position.set(0, 0, -27);
      pivot.position.set(0, topY + headH / 2 + 0.6, -L);
      put(head, 0, 0, L, 44, headH, bw * 0.52);
      put(headBand1, 0, 0, L - bw * 0.19, 48, headH + 4, 6);
      put(headBand2, 0, 0, L + bw * 0.19, 48, headH + 4, 6);
      put(handle, 0, 1, L * 0.42, 5.5, 5.5, L * 1.36);
      put(hotFace, 0, -headH / 2 + 0.4, L, 40, 2.2, bw * 0.48);
      const rn = rng(31);
      spikes.forEach((sp, k) => {
        const sgn = k % 2 ? 1 : -1, hh = 60 + rn() * 110;
        put(sp, sgn * (bw * 0.9 + 40 + rn() * 120), ly - 4, -80 - rn() * 160, hh * 0.8, hh, hh * 0.7, 0, rn() * 6, sgn * 0.1);
      });
    };
    s.prepare = () => { phase = 'fall'; ang = -0.5; vel = 0; };
    s.approach = () => { phase = 'idle'; ang = -0.5; };
    s.strike = (env) => {
      phase = 'hold'; hold = 0.22; ang = 0; vel = 0;
      hotMat.uniforms.uPower.value = 2.2;
      const o = new THREE.Vector3();
      for (let k = 0; k < 7; k++) {
        o.set((k / 6 - 0.5) * bw * 0.5, topY + 0.5, -4).applyMatrix4(r.matrixWorld);
        env.sparks.burst(o, tier.low ? 26 : 46, 95, { life: 1.9, up: 0.5, size: 0.34 });
      }
    };
    s.update = (dt, t, st) => {
      if (phase === 'fall') { vel += dt * 9.5; ang = Math.min(0, ang + vel * dt + dt * 0.6); }
      else if (phase === 'hold') { hold -= dt; if (hold <= 0) phase = 'idle'; }
      else { const target = st.active ? -0.1 + Math.sin(t * 0.6) * 0.012 : -0.5; ang += (target - ang) * (1 - Math.exp(-dt * 0.9)); }
      pivot.rotation.x = ang;
      const hp = hotMat.uniforms.uPower;
      hp.value += ((st.active ? 0.5 : 0.25) - hp.value) * (1 - Math.exp(-dt * 0.8));
    };
  }

  // =========================================================== 3 — THE CHAINED SLAB OVER THE CALDERA
  {
    const s = sets[3], r = s.root;
    const wall = mesh(track(ringGeo({ radius: 310, width: 120, height: 95, seed: 4 })), M.basalt, scene);
    wall.position.copy(CALDERA);
    const PIV = 330;
    s.hang.position.y = PIV;
    s.slab.position.y = -PIV;
    const yoke = block(s.hang, M.iron, 1), yoke2 = block(s.hang, M.iron, 0);
    const MAXL = 420;
    const links = new THREE.InstancedMesh(lib.link, M.iron, MAXL);
    links.frustumCulled = false; s.hang.add(links);
    const bg = new THREE.InstancedMesh(lib.link, M.dark, 260);
    bg.frustumCulled = false; r.add(bg);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
    const chain = (im, n, from, to, size, max) => {
      dir.copy(to).sub(from); const len = dir.length(); dir.normalize();
      q.setFromUnitVectors(up, dir);
      const stepL = size * 2.05, count = Math.floor(len / stepL);
      for (let k = 0; k < count && n < max; k++) {
        q2.setFromAxisAngle(up, (k % 2) * Math.PI / 2 + 0.3);
        ps.copy(from).addScaledVector(dir, (k + 0.5) * stepL);
        sc.set(size, size, size);
        im.setMatrixAt(n++, m.compose(ps, q.clone().multiply(q2), sc));
      }
      return n;
    };
    s.entry = () => [[0, 95, 390]];
    s.exit = (f) => [[0, -(f.h / 2 + 40), -70]];
    s.layout = (f) => {
      const ly = -s.centerY;
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      put(yoke, 0, -PIV + f.h / 2 + 3.2, 0, f.w * 1.06, 7.5, 17);
      put(yoke2, 0, -PIV - f.h / 2 - 2.6, 0, f.w * 1.04, 6, 15);
      let n = 0;
      const cx = f.w * 0.5 - 3;
      for (let sx = -1; sx <= 1; sx += 2) for (let sz = -1; sz <= 1; sz += 2) {
        a.set(sx * cx, -PIV + f.h / 2 + 7, sz * 4.5); b.set(sx * (cx + 26), 60, sz * 26);
        n = chain(links, n, a, b, 2.5, MAXL);
      }
      // broken chains dangling from the lower yoke
      for (let sx = -1; sx <= 1; sx += 2) {
        a.set(sx * cx, -PIV - f.h / 2 - 5, 0); b.set(sx * (cx + 3), -PIV - f.h / 2 - 5 - (sx < 0 ? 44 : 27), 2);
        n = chain(links, n, a, b, 2.5, MAXL);
      }
      links.count = n; links.instanceMatrix.needsUpdate = true;
      // titanic anchor chains raking across the caldera behind
      let k = 0;
      const anchors = [[-250, -150, -330, -60, 420, -150], [210, -200, -310, 70, 440, -150], [-70, -400, -420, -190, 460, -200]];
      anchors.forEach((c) => { a.set(c[0], ly + 20, c[2]); b.set(c[3], c[4] + ly, c[5]); k = chain(bg, k, a, b, 8.5, 260); });
      bg.count = k; bg.instanceMatrix.needsUpdate = true;
    };
    s.chains = [links, bg];
    let swing = 0;
    s.strike = () => { swing = 1; };
    s.update = (dt, t) => {
      swing *= Math.exp(-dt * 0.5);
      s.hang.rotation.z = Math.sin(t * 0.52) * 0.0055 + Math.sin(t * 2.3) * 0.004 * swing;
      s.hang.rotation.x = Math.sin(t * 0.39 + 1.3) * 0.004 + Math.sin(t * 1.9) * 0.006 * swing;
    };
  }

  // =========================================================== 4 — THE SUMMIT ABOVE THE STORM
  {
    const s = sets[4], r = s.root;
    const peak = mesh(track(coneGeo({ rBase: 470, rTop: 30, height: 524, segA: 72, segH: 44, seed: 7, shape: 1.22, rough: 0.3, jag: 16, base: -14 })), M.summit, r);
    const capGeo = track(new THREE.CircleGeometry(44, 20)); capGeo.rotateX(-Math.PI / 2); capGeo.deleteAttribute('normal'); capGeo.deleteAttribute('uv');
    const cap = mesh(capGeo, M.summit, r);
    const crown = [];
    for (let k = 0; k < 9; k++) crown.push(mesh(k % 3 === 2 ? lib.boulder[k % 3] : lib.spire[k % 4], M.summit, r));
    const ledge = [block(r, M.summit, 0), block(r, M.summit, 1)];
    // sister peaks piercing the cloud deck
    const peaks = [];
    const pk = [[-760, -1640, 560, 190], [520, -760, 640, 240], [-120, -1050, 600, 220], [-1150, 250, 520, 170], [980, -300, 560, 200], [230, -430, 506, 110], [-1300, -1000, 700, 320], [1500, -1300, 740, 340], [-260, -260, 486, 80], [700, -1500, 700, 300], [-760, -1500, 690, 300]];
    pk.forEach((p, k) => { const pm = mesh(lib.spire[k % 4], M.summit, r); peaks.push(pm); });
    // cumulus towers boiling up through the deck
    const cl = []; const rc = rng(2024);
    for (let k = 0; k < (tier.low ? 40 : 80); k++) {
      const a = rc() * Math.PI * 2, d = 620 + rc() * rc() * 2400;
      const sz = 150 + rc() * 330;
      cl.push({ x: Math.cos(a) * d, y: 432 + sz * (0.08 + rc() * 0.2), z: Math.sin(a) * d - 300, size: sz, alpha: 0.7 + rc() * 0.3 });
    }
    cl.sort((p1, p2) => Math.hypot(p2.x, p2.z + 300) - Math.hypot(p1.x, p1.z + 300));
    const cumulus = new Puffs(G, cl, { color: [0.42, 0.53, 0.76], dark: [0.016, 0.024, 0.045], opacity: 0.6, lit: 1, top: 1 });
    cumulus.mesh.position.set(s.def.x, 0, s.def.z);
    scene.add(cumulus.mesh);
    track(cumulus);
    s.cumulus = cumulus;
    s.sun = 'cold';
    s.entry = () => [[-60, -250, 540], [0, -22, 240]];
    s.exit = () => [[0, 100, 95]];
    s.layout = (f) => {
      const ly = -s.centerY, pt = -f.h / 2;
      put(peak, 0, ly, -10, 1, 1, 1);
      put(cap, 0, ly + 519, -10, 1, 1, 1);
      put(ledge[0], 0, pt - 4, -2, f.w * 1.16, 9, 26, 0, 0.02, 0.01);
      put(ledge[1], 0, pt - 13, -5, f.w * 1.5, 12, 40, 0.03, -0.04, -0.015);
      const rn = rng(404);
      crown.forEach((c, k) => {
        const sgn = k % 2 ? 1 : -1;
        if (k % 3 === 2) {
          const sz = 16 + rn() * 16;
          put(c, sgn * (f.X(0.72 + rn() * 0.35, 18) - f.cx), f.Y(-0.9, 18) - sz * 0.1, 14 + rn() * 14, sz * 1.6, sz, sz * 1.3, rn(), rn() * 6, rn());
        } else {
          const hh = 34 + rn() * 60;
          put(c, sgn * (f.w * 0.5 + 6 + rn() * 26), pt - 22 - rn() * 10, -34 + rn() * 44, hh * 0.6, hh, hh * 0.55, 0, rn() * 6, sgn * (0.1 + rn() * 0.2));
        }
      });
      pk.forEach((p, k) => put(peaks[k], p[0], ly - 10, p[1], p[3] * 2.4, p[2] + 10, p[3] * 2.2, 0, k * 1.7, 0));
    };
  }

  // =========================================================== 5 — THE HEART OF THE FORGE
  let fountain, plume, heartFx;
  {
    const s = sets[5], r = s.root;
    // the mountain itself (world-anchored landmark)
    const vol = mesh(track(coneGeo({ rBase: 640, rTop: 268, height: VOLCANO_H, segA: 120, segH: 34, seed: 3, shape: 1.55, rough: 0.26, jag: 46 })), M.volcano, scene);
    vol.position.copy(VOLCANO);
    const inner = mesh(track(coneGeo({ rBase: 226, rTop: 246, height: VOLCANO_H, segA: 120, segH: 22, seed: 3, shape: 1.0, rough: 0.16, jag: 46, base: 120 })), M.crater, scene);
    inner.position.copy(VOLCANO);
    const rim = mesh(track(ringGeo({ radius: 256, width: 70, height: 34, segA: 140, seed: 12 })), M.craterRock, scene);
    rim.position.set(VOLCANO.x, VOLCANO_H - 8, VOLCANO.z);
    const lakeGeo = track(new THREE.CircleGeometry(262, 48)); lakeGeo.rotateX(-Math.PI / 2);
    const lakeMat = track(lavaMaterial(G, 0.4));
    const lake = mesh(lakeGeo, lakeMat, scene);
    lake.position.set(VOLCANO.x, 150, VOLCANO.z);
    // lava falls pouring down the amphitheatre
    const falls = [];
    const fa = [0, -0.62, 0.66, -1.22, 1.28, -1.9, 1.95, 2.7, -2.75];
    const fw = [58, 26, 30, 40, 22, 30, 36, 30, 24];
    fa.forEach((a, k) => {
      const fm = track(fallMaterial(G, k * 3.3 + 1, 1));
      const g = mesh(lib.plane, fm, scene);
      const R = 224 - (k === 0 ? 4 : 0);
      g.position.set(VOLCANO.x + Math.sin(a) * R, 150 + 96, VOLCANO.z - Math.cos(a) * R);
      g.rotation.y = -a; g.scale.set(fw[k], 200, 1);
      g.renderOrder = 2;
      falls.push(g);
    });
    // steam where the falls meet the lake, and a ring of fangs around the slab
    const steam = [];
    fa.forEach((a, k) => { for (let j = 0; j < 4; j++) steam.push({ x: Math.sin(a) * 214 + (j - 1.5) * fw[k] * 0.3, y: 158 + j * 5, z: -Math.cos(a) * 214, size: 46 + j * 10, rise: 70 + j * 16, alpha: 0.8 }); });
    heartFx = new Puffs(G, steam, { color: [1.3, 0.36, 0.06], dark: [0.12, 0.03, 0.015], opacity: 0.42, loop: 7, lit: 1 });
    heartFx.mesh.position.set(VOLCANO.x, 0, VOLCANO.z);
    scene.add(heartFx.mesh);
    const fangs = [];
    for (let k = 0; k < 12; k++) fangs.push(mesh(lib.spire[k % 4], M.craterRock, r));
    const base = [block(r, M.craterRock, 0), block(r, M.craterRock, 1)];
    s.sun = 'fall';
    s.sunPos = new THREE.Vector3(VOLCANO.x, 285, VOLCANO.z - 220);
    s.entry = () => [[0, 400, 200]];
    s.exit = () => [[0, 430, 130]];
    let rise = 1, rising = false;
    s.layout = (f) => {
      const ly = 150 - s.centerY, pt = -f.h / 2;
      put(base[0], 0, pt - 4, -1, f.w * 1.12, 8, 22);
      put(base[1], 0, (pt - 8 + ly) / 2 - 3, 0, f.w * 1.5, Math.max(6, pt - 8 - ly) + 10, 40);
      const rn = rng(55);
      fangs.forEach((g, k) => {
        const sgn = k % 2 ? 1 : -1;
        const fore = k < 4;
        const hh = fore ? 14 + rn() * 16 : 24 + rn() * 50;
        const x = fore ? sgn * (f.X(0.66 + rn() * 0.4, 30) - f.cx) : sgn * (f.w * 0.62 + 12 + rn() * 70);
        const z = fore ? 22 + rn() * 22 : -50 + rn() * 60;
        put(g, x, ly - 2, z, hh * 0.8, hh, hh * 0.7, 0, rn() * 6, sgn * (0.12 + rn() * 0.2));
      });
      s._h = f.h;
    };
    s.strikeLead = 1.25;
    s.approach = () => { rise = 0; rising = false; };
    s.prepare = () => { rise = 0; rising = true; };
    s.update = (dt, t, st) => {
      if (rising) { rise = Math.min(1, rise + dt / 1.5); if (rise >= 1) rising = false; }
      const e = 1 - Math.pow(1 - rise, 3);
      s.hang.position.y = -(1 - e) * ((s._h || 40) + 14);
      const target = rising ? 1 : 0;
      s.u.uDrip.value += (target - s.u.uDrip.value) * (1 - Math.exp(-dt * (rising ? 6 : 0.8)));
    };
    s.settle = () => { rise = 1; rising = false; s.u.uDrip.value = 0; };
  }

  // =========================================================== 6 — THE ERUPTION
  {
    const s = sets[6], r = s.root;
    const prom = [mesh(lib.boulder[1], M.basalt, r), block(r, M.basalt, 0), block(r, M.dark, 1)];
    const teeth = [];
    for (let k = 0; k < 12; k++) teeth.push(mesh(lib.spire[k % 4], k % 3 ? M.basalt : M.dark, r));
    fountain = new Fountain(G, tier.low ? 2600 : 6000, tier.px, { speed: 170, spread: 0.5, gravity: 44, life: 7, size: 7 });
    fountain.points.position.set(VOLCANO.x, VOLCANO_H - 10, VOLCANO.z);
    scene.add(fountain.points);
    const items = [];
    const rn0 = rng(8);
    for (let k = 0; k < (tier.low ? 26 : 44); k++) items.push({ x: (rn0() - 0.5) * 180, y: VOLCANO_H - 30 + rn0() * 40, z: (rn0() - 0.5) * 180, size: 150 + rn0() * 130, rise: 520 + rn0() * 320, alpha: 0.9 });
    plume = new Puffs(G, items, { color: [1.3, 0.24, 0.03], dark: [0.016, 0.013, 0.015], opacity: 0.92, loop: 18, lit: 1 });
    plume.mesh.position.set(VOLCANO.x, 0, VOLCANO.z);
    plume.mesh.renderOrder = 3;
    scene.add(plume.mesh);
    s.sun = 'volcano';
    s.entry = () => [[-150, 60, 60]];
    s.exit = () => [[0, 210, 220]];
    s.layout = (f) => {
      const ly = -s.centerY, pt = -f.h / 2;
      put(prom[1], 0, pt - 5, -2, f.w * 1.14, 10, 26, 0, 0, 0.008);
      put(prom[2], 0, pt - 16, -4, f.w * 1.55, 14, 44, 0.02, 0.03, -0.01);
      put(prom[0], 0, ly + 6, -8, f.w * 3.2, (pt - 18 - ly) * 2.2, 150);
      const rn = rng(99);
      teeth.forEach((t, k) => {
        const sgn = k % 2 ? 1 : -1;
        const fore = k < 4;
        const hh = fore ? 16 + rn() * 14 : 30 + rn() * 70;
        const x = fore ? sgn * (f.X(0.7 + rn() * 0.4, 26) - f.cx) : sgn * (f.w * 0.6 + 14 + rn() * 90);
        const z = fore ? 18 + rn() * 24 : -70 + rn() * 80;
        put(t, x, fore ? f.Y(-1.0, z) - hh * 0.35 : ly - 3, z, hh * 0.8, hh, hh * 0.7, 0, rn() * 6, sgn * (0.1 + rn() * 0.25));
      });
    };
  }

  // corridors and footprints the scattered spires must keep out of
  const zones = [];
  const zone = (x, z, rr) => zones.push([x, z, rr]);
  sets.forEach((s) => zone(s.def.x, s.def.z, 150));
  zone(CALDERA.x, CALDERA.z, 400); zone(VOLCANO.x, VOLCANO.z, 700); zone(560, -2580, 430);
  zone(0, 330, 120);
  // canyon footprint
  for (let k = -7; k <= 6; k++) zone(DEFS[1].x + Math.sin(DEFS[1].yaw) * k * 95, DEFS[1].z + Math.cos(DEFS[1].yaw) * k * 95, 130);
  const path = [];
  const local = (s, x, z) => { const c = Math.cos(s.def.yaw), sn = Math.sin(s.def.yaw); return [s.def.x + x * c + z * sn, s.def.z - x * sn + z * c]; };
  path.push([0, 380], [0, 80]);
  path.push(local(sets[1], 0, 560), local(sets[1], 0, 80));
  path.push(local(sets[2], -120, 340), local(sets[2], 0, 80), local(sets[2], -175, 30));
  path.push(local(sets[3], 0, 390), local(sets[3], 0, 80), local(sets[3], 0, -70));
  path.push(local(sets[4], -60, 540), local(sets[4], 0, 80));
  path.push(local(sets[5], 0, 200));
  path.push(local(sets[6], -150, 60), local(sets[6], 0, 300));
  const segDist = (px, pz, a, b) => {
    const vx = b[0] - a[0], vz = b[1] - a[1];
    const t = clamp(((px - a[0]) * vx + (pz - a[1]) * vz) / (vx * vx + vz * vz || 1), 0, 1);
    return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
  };
  const avoid = (x, z, rr) => {
    for (const zn of zones) if (Math.hypot(x - zn[0], z - zn[1]) < zn[2] + rr) return true;
    for (let k = 0; k < path.length - 1; k++) if (segDist(x, z, path[k], path[k + 1]) < 85 + rr) return true;
    // keep the sight-line from the finale to the volcano open
    if (segDist(x, z, [190, -2085], [0, -2700]) < 150 + rr) return true;
    // ...and the canyon's vanishing point open onto the mountain's glow
    if (segDist(x, z, [DEFS[1].x, DEFS[1].z], [-90, -2880]) < 190 + rr) return true;
    return false;
  };

  return {
    sets, avoid, fountain, plume, materials: M,
    layout(aspect) {
      sets.forEach((s) => {
        const f = computeFit(aspect, s.def.cam);
        s.fit = f;
        s.centerY = s.def.fixedY ?? (s.def.baseY + f.h / 2);
        s.root.position.y = s.centerY;
        s.u.uSize.value.set(f.w, f.h, f.depth);
        s.layout(f);
        s.root.updateMatrixWorld(true);
      });
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      fountain.dispose(); plume.dispose(); heartFx.dispose();
    },
  };
}
