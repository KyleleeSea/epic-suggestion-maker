// World constants, per-slide framing ("poses") and the camera rail.
// Every display is re-proportioned and every camera stop is re-fitted for the container aspect,
// so the maker's text is always large and square-on whether the frame is a phone or a 21:9 monitor.
import * as THREE from 'three';
import { clamp } from './common.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const DEG = Math.PI / 180;

export const W = {
  PITCH: 120,
  BLOCK: 92,
  AVE: 40, // half-width of the grand canal avenue
  CANAL: 22, // half-width of the water channel inside it
  ROW0: -2300,
  ROWS: 25,
  WATERFRONT: 760,
  sign: { z: 316, bottomY: 9 },
  wall: { z: -900, bottomY: 150, flankX: 252, flankW: 120, flankH: 560 },
  mega: { x: 820, z: -1000, w: 260, d: 120, h: 780, screenY: 350 },
  roof: { x: 86, z: 386, w: 84, h: 520 },
  tunnel: { x: -206, r: 16, mouthA: 646, mouthB: 1532, stationZ: 1050, y: -92 },
  core: { x: 0, z: -700 },
};

export const SLIDE_COUNT = 7;

export function frameFor(aspect, mul = 1) {
  let vfov = aspect >= 1.3 ? 42 : aspect <= 0.62 ? 60 : 42 + ((1.3 - aspect) / (1.3 - 0.62)) * 18;
  vfov *= mul;
  const tanV = Math.tan((vfov * DEG) / 2);
  return { vfov, tanV, tanH: tanV * aspect, aspect };
}

function facing(dirToCam) {
  const z = dirToCam.clone().normalize();
  const x = new V3().crossVectors(UP, z).normalize();
  const y = new V3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// A display of fixed area: choose its aspect from the frame, then back the camera off until it fits.
function fitArea(f, { area, arMin, arMax, fillW, fillH }) {
  const ar = clamp((f.tanH * fillW) / (f.tanV * fillH), arMin, arMax);
  const w = Math.sqrt(area * ar);
  const h = w / ar;
  const dist = Math.max(w / (2 * f.tanH * fillW), h / (2 * f.tanV * fillH));
  return { w, h, dist };
}

// A display at a fixed distance: size it straight from the frustum.
function fitFrustum(f, { dist, fillW, fillH, arMin, arMax }) {
  const w0 = 2 * dist * f.tanH * fillW;
  const h0 = 2 * dist * f.tanV * fillH;
  const ar = clamp(w0 / h0, arMin, arMax);
  let w = w0;
  let h = h0;
  if (w0 / h0 > ar) w = h0 * ar;
  else h = w0 / ar;
  return { w, h, dist };
}

function dispFixed(f, center, dirToCam, fit, shift) {
  const dir = dirToCam.clone().normalize();
  const quat = facing(dir);
  const up = new V3(0, 1, 0).applyQuaternion(quat);
  const cam = center.clone().addScaledVector(dir, fit.dist);
  const look = center.clone().addScaledVector(up, -shift * fit.dist * f.tanV);
  return { cam, look, center, quat, w: fit.w, h: fit.h, dist: fit.dist, vfov: f.vfov };
}

// Camera fixed in the world; the display hangs in the sky with its bottom edge at `bottomElev`
// degrees above the horizon and its top edge at `topNdc` in the frame.
function camFixed(f, cam, azimuth, bottomElev, topNdc, fit) {
  const half = Math.atan(fit.h / 2 / fit.dist);
  const el = bottomElev * DEG + half;
  const dir = new V3(Math.sin(azimuth) * Math.cos(el), Math.sin(el), -Math.cos(azimuth) * Math.cos(el));
  const center = cam.clone().addScaledVector(dir, fit.dist);
  const quat = facing(dir.clone().negate());
  const pitch = el + half - Math.atan(topNdc * f.tanV);
  const ld = new V3(Math.sin(azimuth) * Math.cos(pitch), Math.sin(pitch), -Math.cos(azimuth) * Math.cos(pitch));
  const look = cam.clone().addScaledVector(ld, fit.dist);
  return { cam: cam.clone(), look, center, quat, w: fit.w, h: fit.h, dist: fit.dist, vfov: f.vfov };
}

export function computePoses(aspect) {
  const f = frameFor(aspect);
  const poses = [];

  // 0 — neon marquee spanning the canal at street level
  {
    const fit = fitArea(f, { area: aspect < 1 ? 1250 : 720, arMin: 0.72, arMax: 2.4, fillW: aspect < 1 ? 0.8 : 0.74, fillH: 0.46 });
    const center = new V3(0, W.sign.bottomY + fit.h / 2, W.sign.z);
    poses.push(dispFixed(f, center, new V3(0, -0.2, 1), fit, 0.3));
  }
  // 1 — LED megawall bridging two towers at the end of the avenue canyon
  {
    const fit = fitArea(f, { area: 380 * 214, arMin: 0.62, arMax: 1.9, fillW: 0.78, fillH: 0.62 });
    const center = new V3(0, W.wall.bottomY + fit.h / 2, W.wall.z);
    poses.push(dispFixed(f, center, new V3(0, -0.05, 1), fit, 0.1));
  }
  // 2 — megatower facade screen
  {
    const fit = fitArea(f, { area: 250 * 140, arMin: 0.62, arMax: 1.85, fillW: aspect < 1 ? 0.72 : 0.58, fillH: 0.5 });
    const center = new V3(W.mega.x, W.mega.screenY, W.mega.z + W.mega.d / 2 + 2);
    poses.push(dispFixed(f, center, new V3(0, 0, 1), fit, 0.04));
  }
  // 3 — rooftop vista, hologram over the skyline
  {
    const fit = fitFrustum(f, { dist: 2300, fillW: 0.8, fillH: 0.5, arMin: 0.6, arMax: 2.4 });
    const cam = new V3(W.roof.x, W.roof.h + 10, W.roof.z - (aspect < 1 ? 31 : 8));
    poses.push(camFixed(f, cam, -0.2, 2.5, 0.8, fit));
  }
  // 4 — departure board in the maglev tunnel
  {
    const fit = fitFrustum(f, { dist: 26, fillW: aspect > 1 ? 0.62 : 0.8, fillH: 0.5, arMin: 0.62, arMax: 2.3 });
    const cam = new V3(W.tunnel.x, W.tunnel.y, W.tunnel.stationZ);
    const center = cam.clone().add(new V3(0, 0.8, fit.dist));
    const quat = facing(new V3(0, 0, -1));
    poses.push({ cam, look: center.clone().add(new V3(0, -0.6, 0)), center, quat, w: fit.w, h: fit.h, dist: fit.dist, vfov: f.vfov });
  }
  // 5 — drone swarm over the bay
  {
    const f5 = frameFor(aspect, 1.1);
    const fit = fitFrustum(f5, { dist: 1250, fillW: 0.84, fillH: 0.4, arMin: 0.7, arMax: 3.2 });
    const p = camFixed(f5, new V3(0, 50, 2350), 0, 9.5, 0.78, fit);
    poses.push(p);
  }
  // 6 — finale, city-wide light sculpture
  {
    const fit = fitFrustum(f, { dist: 2300, fillW: 0.8, fillH: 0.42, arMin: 0.62, arMax: 2.6 });
    poses.push(camFixed(f, new V3(0, 240, 1750), 0, 11, 0.8, fit));
  }
  return poses;
}

// The whole journey is one continuous spline: u = -1 is the begin gate, integers are slides.
// Going back simply rewinds along it, and a jump across several slides fast-forwards through
// the set-pieces in between, so the camera never cuts and never leaves a path that was authored.
export function createRail(poses) {
  const pts = [];
  const dirs = [];
  const idx = [];
  const P = (i) => poses[i].cam;
  const L = (i) => poses[i].look;
  const v = (x, y, z) => new V3(x, y, z);
  const push = (p, look) => {
    pts.push(p.clone());
    dirs.push(look.clone().sub(p).normalize());
  };
  const pushDir = (p, d) => {
    pts.push(p.clone());
    dirs.push(d.clone().normalize());
  };
  const stop = (i) => {
    idx.push(pts.length);
    push(P(i), L(i));
  };

  const signTop = poses[0].center.y + poses[0].h / 2;
  const signC = poses[0].center;
  const M = W.mega;
  const TX = W.tunnel.x;
  const TY = W.tunnel.y;

  // gate (u = -1)
  idx.push(0);
  push(v(6, 2.2, P(0).z + 46), v(0, signC.y * 0.85, W.sign.z));
  push(v(3, 3.4, P(0).z + 20), v(0, signC.y * 0.92, W.sign.z));
  stop(0);
  // 0 -> 1: rise over the marquee, plunge down the canyon
  push(v(0, signTop + 16, 330), v(0, signTop + 30, 150));
  push(v(-15, 150, 110), v(0, 200, -500));
  push(v(13, 225, -230), L(1));
  stop(1);
  // 1 -> 2: spiral around the megatower
  push(v(250, 300, -640), v(560, 300, -950));
  push(v(455, 330, -1000), v(M.x, 340, M.z));
  push(v(760, 400, -1390), v(M.x, 380, M.z));
  push(v(1200, 420, -1090), v(M.x, 380, M.z));
  push(v(1060, P(2).y + 30, P(2).z - 20), v(M.x, L(2).y + 10, M.z + 40));
  stop(2);
  // 2 -> 3: long pull-back to the rooftop
  push(v(700, 540, -300), v(700, 480, -900));
  push(v(380, 590, 150), v(300, 620, -1300));
  stop(3);
  // 3 -> 4: dive off the roof into the maglev tunnel
  push(v(-30, 430, 470), v(-180, 100, 560));
  push(v(-170, 190, 520), v(TX, 0, 640));
  push(v(TX, 36, 588), v(TX, -40, 720));
  push(v(TX, -28, 690), v(TX, -85, 850));
  push(v(TX, -78, 810), v(TX, TY, 980));
  push(v(TX, TY, 940), v(TX, TY, 1076));
  stop(4);
  // 4 -> 5: launch out over the bay and wheel round to face the city
  push(v(TX, TY, 1200), v(TX, TY, 1300));
  push(v(TX, -70, 1370), v(TX, -40, 1500));
  push(v(TX, -4, 1530), v(TX, 60, 1750));
  pushDir(v(-150, 90, 1830), v(0.6, 0.25, 0.75));
  pushDir(v(-40, 100, 2150), v(1, 0.3, -0.25));
  stop(5);
  // 5 -> 6: sweep in for the finale
  push(v(-170, 110, 2090), L(6).clone().lerp(L(5), 0.5));
  stop(6);

  const n = pts.length;
  const posCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const dirCurve = new THREE.CatmullRomCurve3(dirs, false, 'catmullrom', 0.5);

  function toT(u) {
    const s = clamp(u, -1, SLIDE_COUNT - 1) + 1;
    const i = Math.min(Math.floor(s), SLIDE_COUNT - 1);
    const k = idx[i] + (s - i) * (idx[i + 1] - idx[i]);
    return k / (n - 1);
  }
  function evaluate(u, outPos, outDir) {
    const t = toT(u);
    posCurve.getPoint(t, outPos);
    dirCurve.getPoint(t, outDir).normalize();
  }
  function focus(u) {
    const s = clamp(u, 0, SLIDE_COUNT - 1);
    const i = Math.min(Math.floor(s), SLIDE_COUNT - 2);
    const fr = s - i;
    return poses[i].dist + (poses[i + 1].dist - poses[i].dist) * fr;
  }
  function vfov(u) {
    const s = clamp(u, 0, SLIDE_COUNT - 1);
    const i = Math.min(Math.floor(s), SLIDE_COUNT - 2);
    const fr = s - i;
    return poses[i].vfov + (poses[i + 1].vfov - poses[i].vfov) * fr;
  }
  return { evaluate, focus, vfov };
}

// Height limits so no generated tower ever pokes into a flight path or a sight line.
// Sampled once for a landscape and a portrait frame and baked into a coarse grid.
export function createClearance() {
  const CELL = 30;
  const X0 = -2100;
  const Z0 = -3100;
  const NX = 140;
  const NZ = 190;
  const grid = new Float32Array(NX * NZ).fill(1e5);
  const stamp = (x, y, z, radius) => {
    const r = Math.ceil(radius / CELL);
    const cx = Math.round((x - X0) / CELL);
    const cz = Math.round((z - Z0) / CELL);
    for (let j = -r; j <= r; j++) {
      for (let i = -r; i <= r; i++) {
        const gx = cx + i;
        const gz = cz + j;
        if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) continue;
        const k = gz * NX + gx;
        if (y < grid[k]) grid[k] = y;
      }
    }
  };
  const p = new V3();
  const d = new V3();
  for (const aspect of [1.78, 1.0, 0.46]) {
    const poses = computePoses(aspect);
    const rail = createRail(poses);
    for (let u = -1; u <= SLIDE_COUNT - 1; u += 0.004) {
      rail.evaluate(u, p, d);
      if (p.y > 0) stamp(p.x, p.y - 34, p.z, 40);
    }
    poses.forEach((pose, i) => {
      if (i === 4) return;
      const right = new V3(1, 0, 0).applyQuaternion(pose.quat);
      const up = new V3(0, 1, 0).applyQuaternion(pose.quat);
      for (const sx of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const target = pose.center.clone().addScaledVector(right, sx * pose.w * 1.08).addScaledVector(up, -0.56 * pose.h);
        const len = target.distanceTo(pose.cam);
        for (let s = 0; s < len; s += 20) {
          p.copy(pose.cam).lerp(target, s / len);
          stamp(p.x, p.y - 22, p.z, 26);
        }
      }
    });
  }
  return (x, z) => {
    const gx = Math.round((x - X0) / CELL);
    const gz = Math.round((z - Z0) / CELL);
    if (gx < 0 || gz < 0 || gx >= NX || gz >= NZ) return 1e5;
    return grid[gz * NX + gx];
  };
}
