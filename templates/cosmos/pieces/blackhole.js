// Slide 3 — a black hole. Rays are bent through a Schwarzschild field (rs = 1), so the
// accretion disk wraps over and under the shadow and the sky behind is lensed.
import * as THREE from 'three';
import { COMMON, SKY, RAY_VERT } from '../glsl.js';
import { HeroStars } from '../backdrop.js';
import { fovFor, tall, mix, disposeGroup } from './util.js';

const FRAG = COMMON + SKY + /* glsl */ `
varying vec3 vDir;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uStarGain;
uniform float uDiskGain;
#define RIN 2.6
#define ROUT 13.5
#define RB 19.0
#define MAXB 17.0

vec3 lensStars(vec3 d) {
  vec3 p = d * 46.0;
  vec3 i = floor(p), f = fract(p) - 0.5;
  vec3 h = hash33(i);
  float dd = length(f - (h - 0.5) * 0.6);
  float m = pow(h.x, 10.0);
  vec3 tint = mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.88, 0.75), h.z);
  return tint * smoothstep(0.1, 0.0, dd) * (0.25 + m * 9.0) * step(0.55, h.y);
}

vec4 disk(vec3 c, float r, vec3 vdir) {
  float x = (r - RIN) / (ROUT - RIN);
  float prof = smoothstep(0.0, 0.05, x) * pow(1.0 - x, 1.5);
  float w = 2.4 * pow(r, -1.5);
  float T = 26.0;
  float ph1 = fract(uTime / T), ph2 = fract(uTime / T + 0.5);
  vec2 q1 = rot2(w * ph1 * T) * c.xz;
  vec2 q2 = rot2(w * ph2 * T + 2.1) * c.xz;
  float n1 = texture(uNoise, vec3(q1 * 0.11, r * 0.09)).r * 0.6 + texture(uNoise, vec3(q1 * 0.37, r * 0.2 + 0.3)).g * 0.4;
  float n2 = texture(uNoise, vec3(q2 * 0.11, r * 0.09 + 0.5)).r * 0.6 + texture(uNoise, vec3(q2 * 0.37, r * 0.2 + 0.8)).g * 0.4;
  float w1 = 1.0 - abs(ph1 * 2.0 - 1.0);
  float n = mix(n2, n1, w1);
  n = smoothstep(0.3, 0.75, n);
  float rings = 0.72 + 0.28 * sin(r * 3.1 + n * 6.0);
  float dens = prof * (0.22 + 1.6 * n * n) * rings;
  vec3 tang = normalize(vec3(-c.z, 0.0, c.x));
  float beta = 0.42 * sqrt(RIN / r);
  float D = sqrt(1.0 - beta * beta) / (1.0 - beta * dot(tang, -vdir));
  float boost = D * D * D;
  vec3 col = mix(vec3(1.0, 0.93, 0.82), vec3(1.0, 0.62, 0.5), smoothstep(0.0, 0.3, x));
  col = mix(col, vec3(0.85, 0.2, 0.62), smoothstep(0.18, 0.65, x));
  col = mix(col, vec3(0.3, 0.14, 0.7), smoothstep(0.55, 1.0, x));
  col = mix(col, col * vec3(0.75, 1.1, 1.3) + vec3(0.0, 0.05, 0.08), sat((D - 1.0) * 1.6));
  col = mix(col, col * vec3(1.15, 0.55, 0.75), sat((1.0 - D) * 2.2));
  float hot = 1.0 + 2.2 * exp(-x * 9.0);
  return vec4(col * dens * boost * hot * uDiskGain, sat(dens * 1.5));
}

void main() {
  vec3 ro = uCamPos;
  vec3 rd = normalize(vDir);
  float b = length(cross(ro, rd));
  if (b > MAXB) { gl_FragColor = vec4(0.0); return; }
  float edge = 1.0 - smoothstep(MAXB * 0.7, MAXB, b);
  float tca = -dot(ro, rd);
  vec3 p = ro;
  if (length(ro) > RB) {
    if (tca < 0.0) { gl_FragColor = vec4(0.0); return; }
    p = ro + rd * max(tca - sqrt(max(RB * RB - b * b, 0.0)), 0.0);
  }
  vec3 v = rd;
  float h2 = b * b;
  vec4 acc = vec4(0.0);
  float captured = 0.0;
  float glow = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float r2 = dot(p, p);
    float r = sqrt(r2);
    if (r < 1.0) { captured = 1.0; break; }
    if (r > RB * 1.03 && dot(p, v) > 0.0) break;
    float dt = clamp(0.14 * r, 0.03, 2.2);
    if (r < ROUT * 1.15) dt = min(dt, max(abs(p.y) * 0.9, 0.12) + 0.03 * r);
    vec3 a = -1.5 * h2 * p / (r2 * r2 * r) * smoothstep(RB, RB * 0.55, r);
    vec3 pn = p + v * dt + 0.5 * a * dt * dt;
    vec3 vn = v + a * dt;
    if (p.y * pn.y < 0.0) {
      float s = p.y / (p.y - pn.y);
      vec3 c = mix(p, pn, s);
      float rc = length(c.xz);
      if (rc > RIN && rc < ROUT) {
        vec4 d = disk(c, rc, normalize(v));
        acc.rgb += (1.0 - acc.a) * d.rgb;
        acc.a += (1.0 - acc.a) * d.a;
      }
    }
    glow += dt / (1.0 + pow(abs(r - 1.5) * 3.0, 2.0)) * 0.004;
    p = pn; v = vn;
    if (acc.a > 0.985) break;
  }
  vec3 bg = vec3(0.0);
  if (captured < 0.5) {
    vec3 d = normalize(v);
    bg = skyColor(d) + lensStars(d) * uStarGain;
  }
  vec3 col = acc.rgb + bg * (1.0 - acc.a) + vec3(1.0, 0.85, 0.75) * glow * (1.0 - captured);
  gl_FragColor = vec4(col * edge, edge);
}
`;

export function createBlackHole(env) {
  const group = new THREE.Group();
  const fxMat = new THREE.ShaderMaterial({
    defines: { STEPS: env.mobile ? 56 : 80 },
    uniforms: {
      ...env.skyU, ...env.camU, uCamPos: { value: env.camera.position }, uTime: env.uTime,
      uStarGain: { value: 1.0 }, uDiskGain: { value: 0.8 },
    },
    vertexShader: RAY_VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });

  const heroes = new HeroStars([
    { pos: [-260, 120, -420], color: [0.75, 0.85, 1.0], size: 34 },
    { pos: [300, -80, -380], color: [1.0, 0.8, 0.9], size: 26 },
    { pos: [210, 190, -500], color: [1.0, 0.92, 0.8], size: 30 },
  ], { depthTest: false });
  heroes.gain = 0.7;
  group.add(heroes.mesh);

  return {
    name: 'blackhole', group,
    fx: { material: fxMat, scale: env.mobile ? 0.5 : 0.62 },
    look: {
      skyA: [0.05, 0.012, 0.06], skyB: [0.0, 0.02, 0.045], skyC: [0.03, 0.02, 0.04], base: [0.002, 0.0015, 0.008],
      skyGain: 1, stars: 0.85, bloom: 0.19, streak: 0.85, exposure: 1.0, dust: 0.5, dustTint: [1.0, 0.6, 0.8],
      glow: [0.85, 0.32, 0.7], shadow: 0.72,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [0, mix(3.4, 4.0, t), mix(27, 31, t)], target: [0, mix(-5.0, -7.5, t), 0], roll: mix(0.14, 0.1, t), fov: fovFor(aspect, 46, 42),
        approach: { pos: [-30, 46, 190], target: [0, -5, 0], roll: -0.3 },
        exit: { pos: [0.4, 0.5, 2.4], target: [0, -0.2, 0], roll: 0.5 },
        text: { cx: 0, cy: mix(-0.44, -0.4, t), w: mix(0.74, 0.86, t), h: mix(0.36, 0.34, t) },
        source: [0, 0, 0], sourceR: 5, swirl: 3.2, parallax: 0.5, drift: 0.8,
      };
    },
    enter() {},
    update(dt, time) { heroes.time = time; },
    dispose() { disposeGroup(group); fxMat.dispose(); },
  };
}
