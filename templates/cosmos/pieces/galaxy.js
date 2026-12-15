// Slide 1 — a spiral galaxy of a few hundred thousand stars over a procedural haze disc.
import * as THREE from 'three';
import { HeroStars, ADD } from '../backdrop.js';
import { COMMON } from '../glsl.js';
import { fovFor, tall, mix, mix3, gauss, randDir, makeCloud, disposeGroup } from './util.js';

const R = 120;

export function createGalaxy(env) {
  const group = new THREE.Group();
  const disc = new THREE.Group();
  group.add(disc);

  // --- diffuse body: arms, dust lanes, bulge
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uTime: env.uTime, uGain: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = vec2(position.x, -position.y) / ${R.toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec2 vP;
      uniform float uTime, uGain;
      void main() {
        float r = length(vP);
        if (r > 1.08) discard;
        float a = atan(vP.y, vP.x);
        float lr = log(r + 0.03);
        vec4 n = texture(uNoise, vec3(vP * 1.3, 0.37));
        vec4 n2 = texture(uNoise, vec3(vP * 4.6, 0.71) + n.rgb * 0.06);
        vec4 n3 = texture(uNoise, vec3(vP * 13.0, 0.13));
        float ph = 2.0 * a - 7.0 * lr + (n.r - 0.5) * 2.4;
        float arm = pow(0.5 + 0.5 * cos(ph), 2.0);
        float lane = pow(0.5 + 0.5 * cos(ph + 1.0), 4.0) * smoothstep(0.2, 0.9, n2.b * 0.6 + n3.b * 0.5);
        float envl = exp(-r * 2.7) * smoothstep(1.05, 0.5, r);
        float core = exp(-r * r * 170.0);
        float bulge = exp(-r * 8.5);
        float tex = 0.3 + 1.5 * n2.r * n.g + 0.5 * (n3.a - 0.5);
        vec3 col = vec3(0.26, 0.32, 1.0) * arm * envl * tex * 2.6;
        col += vec3(1.0, 0.22, 0.55) * pow(arm, 3.0) * envl * smoothstep(0.6, 0.86, n2.a * 0.6 + n3.r * 0.5) * 2.6;
        col += vec3(0.08, 0.6, 0.62) * envl * arm * n.b * 0.6;
        col += vec3(0.16, 0.1, 0.4) * envl * 0.25;
        col *= 1.0 - 0.6 * lane;
        col += vec3(1.0, 0.78, 0.5) * bulge * 0.8 * (1.0 - 0.5 * lane) + vec3(1.0, 0.94, 0.84) * core * 1.6;
        gl_FragColor = vec4(col * uGain, 0.0);
      }`,
    ...ADD, depthTest: false, side: THREE.DoubleSide,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(R * 2.2, R * 2.2), hazeMat);
  haze.rotation.x = -Math.PI / 2;
  haze.renderOrder = 1;
  disc.add(haze);

  // --- the stars
  const N = env.mobile ? 70000 : 230000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 4);
  const d = [];
  for (let i = 0; i < N; i++) {
    const t = Math.random();
    let x, y, z, c, s;
    if (t < 0.15) {
      const r = Math.abs(gauss()) * 0.085 * R + 0.3;
      randDir(d);
      x = d[0] * r; y = d[1] * r * 0.55; z = d[2] * r;
      c = mix3([1.0, 0.82, 0.55], [1.0, 0.95, 0.85], Math.random());
      s = 0.12 + Math.random() * 0.16;
    } else if (t < 0.87) {
      const rn = Math.pow(Math.random(), 0.72) * 0.98 + 0.02;
      const arm = Math.random() < 0.5 ? 0 : Math.PI;
      const scatter = gauss() * (0.24 + 0.5 * (1 - rn)) * (Math.random() < 0.3 ? 2.2 : 1);
      const ang = 3.5 * Math.log(rn + 0.03) + arm + scatter;
      const r = rn * R * (1 + gauss() * 0.035);
      x = Math.cos(ang) * r; z = Math.sin(ang) * r;
      y = gauss() * R * 0.011 * (1 + 2.5 * (1 - rn));
      const k = Math.random();
      if (k < 0.07) { c = [1.0, 0.35, 0.65]; s = 0.3 + Math.random() * 0.3; }
      else if (k < 0.2) { c = [0.4, 0.95, 1.0]; s = 0.2 + Math.random() * 0.2; }
      else if (k < 0.26) { c = [0.75, 0.85, 1.0]; s = 0.45 + Math.random() * 0.5; }
      else { c = mix3([0.5, 0.6, 1.0], [0.95, 0.9, 1.0], Math.random()); s = 0.14 + Math.random() * 0.2; }
      const near = Math.exp(-Math.abs(scatter) * 4);
      c = [c[0] * (0.35 + near), c[1] * (0.35 + near), c[2] * (0.35 + near)];
    } else {
      const rn = Math.sqrt(Math.random());
      const ang = Math.random() * Math.PI * 2;
      x = Math.cos(ang) * rn * R; z = Math.sin(ang) * rn * R; y = gauss() * R * 0.03;
      c = [0.45, 0.4, 0.8]; s = 0.12 + Math.random() * 0.12;
    }
    const lum = 0.12 + Math.pow(Math.random(), 3.0) * 1.6;
    c = [c[0] * lum, c[1] * lum, c[2] * lum];
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    col[i * 4] = c[0]; col[i * 4 + 1] = c[1]; col[i * 4 + 2] = c[2]; col[i * 4 + 3] = s;
  }
  const stars = makeCloud(env, pos, col, { gain: 0.55, minPx: 1.0, maxPx: 30, twinkle: 0.35, depthTest: false, renderOrder: 2, nearFade: 2 });
  disc.add(stars);

  const core = new HeroStars([{ pos: [0, 0, 0], color: [1.0, 0.88, 0.7], size: 30, seed: 0.2 }], { depthTest: false, spike: 0.25 });
  core.gain = 0.4;
  group.add(core.mesh);

  group.rotation.set(0.1, 0, 0.16);

  return {
    name: 'galaxy', group, fx: null,
    look: {
      skyA: [0.022, 0.01, 0.055], skyB: [0.0, 0.014, 0.028], skyC: [0.016, 0.013, 0.03], base: [0.003, 0.002, 0.01],
      skyGain: 1, stars: 0.75, bloom: 0.2, streak: 0.45, exposure: 1.0, dust: 0.7, dustTint: [0.6, 0.65, 1.0],
      glow: [0.42, 0.45, 1.0], shadow: 0.72,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [0, mix(84, 205, t), mix(170, 150, t)], target: [0, mix(-40, -10, t), mix(0, 52, t)], fov: fovFor(aspect, 46, 40),
        approach: { pos: [60, 420, 640], target: [0, -40, 0] },
        exit: { pos: [0, 5, 9], target: [0, 0, -30] },
        text: { cx: 0, cy: mix(-0.36, -0.34, t), w: mix(0.72, 0.86, t), h: mix(0.4, 0.36, t) },
        source: [0, 0, 0], sourceR: 34, swirl: 3.6, parallax: 0.6, drift: 1,
      };
    },
    enter() {},
    update(dt, time) {
      disc.rotation.y = -time * 0.014;
      core.time = time;
    },
    dispose() { disposeGroup(group); },
  };
}
