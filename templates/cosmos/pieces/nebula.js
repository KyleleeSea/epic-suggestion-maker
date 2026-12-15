// Slide 0 — drifting inside a volumetric nebula lit by newborn stars.
import * as THREE from 'three';
import { HeroStars } from '../backdrop.js';
import { makeVolume } from './volume.js';
import { fovFor, tall, mix, makeCloud, disposeGroup } from './util.js';

export function createNebula(env) {
  const group = new THREE.Group();
  const lights = [[-48, 16, -100, 5.5], [56, -20, -150, 5.0], [6, 34, -240, 9.0]];
  const fxMat = makeVolume(env, {
    mode: 0, steps: env.mobile ? 24 : 32, lights, lightCols: [[1.0, 0.84, 0.62], [0.5, 0.95, 1.0], [1.0, 0.6, 0.82]],
    colA: [0.85, 0.16, 0.6], colB: [0.06, 0.5, 0.62], colC: [1.0, 0.82, 0.6], colHot: [1.0, 0.8, 0.62],
    emis: 1.0, absorb: 0.07, opacity: 0.92, cavity: [0, 0, 0], cavR: 52,
  });

  const heroes = new HeroStars([
    { pos: lights[0].slice(0, 3), color: [1.0, 0.9, 0.78], size: 26 },
    { pos: lights[1].slice(0, 3), color: [0.8, 0.9, 1.0], size: 30 },
    { pos: lights[2].slice(0, 3), color: [1.0, 0.86, 0.9], size: 46 },
    { pos: [-70, -30, -180], color: [0.7, 0.85, 1.0], size: 14 },
    { pos: [62, 34, -120], color: [1.0, 0.8, 0.9], size: 12 },
    { pos: [-22, -18, -60], color: [0.9, 0.95, 1.0], size: 5 },
    { pos: [90, -6, -260], color: [1.0, 0.9, 0.7], size: 22 },
    { pos: [-110, 40, -300], color: [0.8, 0.8, 1.0], size: 26 },
  ], { depthTest: false });
  heroes.gain = 1.1;
  group.add(heroes.mesh);

  // stars embedded in the gas for parallax
  const N = env.mobile ? 1500 : 3500;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 380;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 240;
    pos[i * 3 + 2] = 120 - Math.random() * 480;
    const t = Math.random();
    col[i * 4] = 0.8 + 0.2 * t; col[i * 4 + 1] = 0.8; col[i * 4 + 2] = 1.0 - 0.25 * t;
    col[i * 4 + 3] = 0.12 + Math.pow(Math.random(), 6) * 0.7;
  }
  const local = makeCloud(env, pos, col, { gain: 1.6, minPx: 1.2, maxPx: 14, twinkle: 0.5, depthTest: false, renderOrder: -70, nearFade: 3 });
  group.add(local);

  return {
    name: 'nebula', group,
    fx: { material: fxMat, scale: env.mobile ? 0.34 : 0.4 },
    look: {
      skyA: [0.09, 0.02, 0.13], skyB: [0.0, 0.06, 0.09], skyC: [0.05, 0.04, 0.08], base: [0.004, 0.003, 0.014],
      skyGain: 1, stars: 1, bloom: 0.16, streak: 0.5, exposure: 1.0, dust: 1, dustTint: [0.75, 0.6, 1.0],
      glow: [0.62, 0.38, 1.0], shadow: 0.62,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [0, 0, 44], target: [0, mix(2, 6, t), -80], fov: fovFor(aspect, 48, 42),
        approach: { pos: [10, 14, 330], target: [0, 2, -80] },
        exit: { pos: [4, 14, -200], target: [6, 30, -250] },
        text: { cx: 0, cy: mix(0.0, 0.04, t), w: mix(0.74, 0.86, t), h: mix(0.42, 0.4, t) },
        source: [6, 30, -250], sourceR: 90, swirl: 2.2, parallax: 0.6, drift: 1,
      };
    },
    enter() {},
    update(dt, time) {
      heroes.time = time;
    },
    dispose() { disposeGroup(group); fxMat.dispose(); },
  };
}
