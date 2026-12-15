// Slide 4 — the thunderclap. A dying star detonates as the words arrive: volumetric
// shell of filaments, a hundred thousand ejecta sparks, a racing shock ring.
import * as THREE from 'three';
import { COMMON } from '../glsl.js';
import { HeroStars, ADD } from '../backdrop.js';
import { makeVolume } from './volume.js';
import { fovFor, tall, mix, randDir, disposeGroup } from './util.js';

export function createSupernova(env) {
  const group = new THREE.Group();
  let age = -1;       // seconds since detonation; < 0 = still a star
  let pre = 0;        // collapse anticipation 0..1
  let kick = 0;

  const fxMat = makeVolume(env, {
    mode: 1, steps: env.mobile ? 26 : 36,
    colA: [1.0, 0.1, 0.46], colB: [0.03, 0.55, 0.85], colC: [1.0, 0.78, 0.45], colHot: [1.0, 0.8, 0.5],
    emis: 0.9, absorb: 0.11, opacity: 0.55,
  });

  // --- ejecta
  const N = env.mobile ? 34000 : 110000;
  const dir = new Float32Array(N * 3), spd = new Float32Array(N * 2);
  const d = [];
  for (let i = 0; i < N; i++) {
    randDir(d);
    dir[i * 3] = d[0]; dir[i * 3 + 1] = d[1]; dir[i * 3 + 2] = d[2];
    spd[i * 2] = Math.random(); spd[i * 2 + 1] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aSpd', new THREE.BufferAttribute(spd, 2));
  const ejMat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uTime: env.uTime, uPx: env.uPx, uR: { value: 0 }, uHeat: { value: 1 }, uGain: { value: 0 } },
    vertexShader: COMMON + /* glsl */ `
      attribute vec2 aSpd;
      uniform float uTime, uPx, uR, uHeat, uGain;
      varying vec3 vCol;
      void main() {
        vec3 d = position;
        vec4 n = texture(uNoise, d * 0.36 + 0.31);
        vec4 n2 = texture(uNoise, d * 1.3 + aSpd.x * 0.2);
        float fil = smoothstep(0.25, 0.75, n.b * 0.6 + n2.b * 0.5);
        float sp = pow(aSpd.x, 0.55);
        float rr = uR * (0.22 + 0.9 * sp) * (0.8 + 0.45 * n.r);
        vec3 p = d * rr + (n2.rgb - 0.5) * uR * 0.16;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = (0.07 + aSpd.y * 0.2) * uPx / max(-mv.z, 0.1);
        float cl = clamp(size, 1.0, 20.0);
        vec3 c = mix(vec3(1.0, 0.86, 0.6), vec3(1.0, 0.25, 0.55), smoothstep(0.2, 0.6, sp));
        c = mix(c, vec3(0.2, 0.75, 1.0), smoothstep(0.62, 0.95, sp));
        float tw = 0.6 + 0.4 * sin(uTime * (2.0 + aSpd.y * 5.0) + aSpd.x * 90.0);
        vCol = c * (0.1 + fil * 1.1) * tw * uGain * (0.5 + 0.5 * uHeat) * min(1.0, size * size / (cl * cl));
        gl_PointSize = cl;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vCol * exp(-d * d * 4.0) * smoothstep(1.0, 0.7, d), 0.0); }`,
    ...ADD, depthTest: false,
  });
  const ejecta = new THREE.Points(g, ejMat);
  ejecta.frustumCulled = false;
  ejecta.renderOrder = 3;
  group.add(ejecta);

  // --- shock ring (camera-facing)
  const shockMat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uTime: env.uTime, uR: { value: 0 }, uA: { value: 0 }, uRay: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy * 260.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec2 vP;
      uniform float uR, uA, uRay, uTime;
      void main() {
        float r = length(vP);
        vec2 dn = vP / max(r, 1e-4);
        float n1 = texture(uNoise, vec3(dn * 1.7, uTime * 0.008)).r;
        float n2 = texture(uNoise, vec3(dn * 5.3, 0.4 - uTime * 0.012)).g;
        float rays = pow(sat(n1 * 1.5 - 0.3), 3.0) * (0.4 + 1.2 * n2);
        vec3 rayC = vec3(1.0, 0.82, 0.7) * rays * exp(-r * 5.5) * smoothstep(0.0, 0.02, r) * uRay;
        float w = 0.004 + uR * 0.03;
        float ring = exp(-pow((r - uR) / w, 2.0)) + 0.25 * exp(-pow((r - uR * 0.93) / (w * 4.0), 2.0));
        float inner = smoothstep(uR, 0.0, r) * 0.08;
        vec3 c = mix(vec3(1.0, 0.9, 0.8), vec3(0.45, 0.7, 1.0), smoothstep(0.0, 0.6, uR));
        gl_FragColor = vec4(c * (ring + inner) * uA + rayC, 0.0);
      }`,
    ...ADD, depthTest: false, side: THREE.DoubleSide,
  });
  const shock = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shockMat);
  shock.frustumCulled = false;
  shock.renderOrder = 4;
  group.add(shock);

  const star = new HeroStars([{ pos: [0, 0, 0], color: [0.8, 0.88, 1.0], size: 44, seed: 0.1 }], { depthTest: false, spike: 1.2 });
  group.add(star.mesh);

  const far = new HeroStars([
    { pos: [-300, 160, -500], color: [1.0, 0.85, 0.8], size: 30 },
    { pos: [340, -120, -460], color: [0.75, 0.85, 1.0], size: 28 },
  ], { depthTest: false });
  far.gain = 0.6;
  group.add(far.mesh);

  const shellR = (a) => 60 * (1 - Math.exp(-a * 1.25)) + 0.2 * Math.min(a, 80) + Math.sin(a * 0.4) * 0.4;

  return {
    name: 'supernova', group,
    fx: { material: fxMat, scale: env.mobile ? 0.36 : 0.44 },
    look: {
      skyA: [0.05, 0.01, 0.07], skyB: [0.0, 0.03, 0.05], skyC: [0.03, 0.025, 0.05], base: [0.003, 0.002, 0.011],
      skyGain: 1, stars: 0.85, bloom: 0.17, streak: 0.8, exposure: 1.0, dust: 0.8, dustTint: [1.0, 0.7, 0.85],
      glow: [0.95, 0.4, 0.62], shadow: 0.74,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [0, 6, mix(128, 150, t)], target: [0, mix(0, 6, t), 0], fov: fovFor(aspect, 46, 42),
        approach: { pos: [-40, 60, 560], target: [0, 0, 0] },
        exit: { pos: [3, 2, 16], target: [0, 0, -40] },
        text: { cx: 0, cy: 0, w: mix(0.78, 0.88, t), h: mix(0.5, 0.36, t) },
        source: [0, 0, 0], sourceR: 3, swirl: 2.4, parallax: 0.6, drift: 1,
      };
    },
    enter({ instant }) { age = instant ? 14 : -1; pre = 0; kick = 0; },
    onForm(o) { if (age < 0 && !(o && o.instant)) { age = 0; kick = 1; } },
    update(dt, time) {
      if (age < 0) pre = Math.min(1, pre + dt * 0.9); else age += dt;
      kick = Math.max(0, kick - dt * 1.2);
      const a = Math.max(age, 0);
      const R = age < 0 ? 0 : shellR(a);
      const heat = 1 + 5.5 * Math.exp(-a * 1.1);
      fxMat.uniforms.uShellR.value = R;
      fxMat.uniforms.uHeat.value = heat * 0.55;
      ejMat.uniforms.uR.value = R * 1.0;
      ejMat.uniforms.uHeat.value = heat;
      ejMat.uniforms.uGain.value = age < 0 ? 0 : 0.55;
      shockMat.uniforms.uR.value = age < 0 ? 0 : Math.min(1.4, a * 0.42);
      shockMat.uniforms.uA.value = age < 0 ? 0 : 2.5 * Math.exp(-a * 1.1);
      shockMat.uniforms.uRay.value = age < 0 ? 0 : 0.16 + 2.6 * Math.exp(-a * 1.0);
      shock.visible = age >= 0;
      star.time = time;
      if (age < 0) {
        // a blue giant collapsing: brighter, tighter, trembling
        star.gain = 1.2 + pre * 2.2 + Math.sin(time * 23) * 0.25 * pre;
        star.scale = 1.25 - pre * 0.55;
      } else {
        star.gain = 0.9 + 14 * Math.exp(-a * 2.2) + 0.25 * Math.sin(time * 9.0);
        star.scale = 0.42 + 2.6 * Math.exp(-a * 1.6);
      }
      far.time = time;
    },
    dispose() { disposeGroup(group); fxMat.dispose(); },
  };
}
