// The threshold — a singularity waiting in the dark. One gesture ignites the universe.
import * as THREE from 'three';
import { HeroStars, ADD } from '../backdrop.js';
import { COMMON } from '../glsl.js';
import { fovFor, tall, mix, disposeGroup } from './util.js';

export function createGate(env) {
  const group = new THREE.Group();
  let charge = 0, phase = 0;

  const seed = new HeroStars([{ pos: [0, 0, 0], color: [0.85, 0.8, 1.0], size: 26, seed: 0.4 }], { depthTest: false, spike: 1.3 });
  group.add(seed.mesh);

  // matter spiralling into the seed
  const N = env.mobile ? 9000 : 22000;
  const sd = new Float32Array(N * 4), pp = new Float32Array(N * 3);
  for (let i = 0; i < N * 4; i++) sd[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uTime: env.uTime, uPx: env.uPx, uPhase: { value: 0 }, uCharge: { value: 0 }, uGain: { value: 1 } },
    vertexShader: COMMON + /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uPx, uPhase, uCharge, uGain;
      varying vec3 vCol;
      void main() {
        float life = fract(aSeed.y + uPhase * (0.016 + 0.03 * aSeed.w));
        float r = mix(70.0, 0.8, pow(life, 0.55)) * (1.0 - 0.35 * uCharge);
        float arm = floor(aSeed.x * 3.0) / 3.0;
        float ang = arm * 6.2832 + life * 9.0 + (aSeed.x - 0.5) * 1.6 * (1.0 - life) + uPhase * 0.05;
        vec3 p = vec3(cos(ang) * r, (aSeed.z - 0.5) * r * 0.16, sin(ang) * r);
        p.xy = rot2(0.42) * p.xy;
        p.yz = rot2(-0.5) * p.yz;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = (0.07 + aSeed.w * 0.18) * uPx / max(-mv.z, 0.1);
        float cl = clamp(size, 1.1, 22.0);
        float fade = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.93, life);
        vec3 c = mix(vec3(0.3, 0.25, 0.95), vec3(0.95, 0.4, 0.9), smoothstep(0.3, 0.8, life));
        c = mix(c, vec3(1.0, 0.92, 0.8), smoothstep(0.82, 1.0, life));
        vCol = c * fade * (0.12 + life * life * 1.2) * (1.0 + uCharge * 2.5) * uGain * min(1.0, size * size / (cl * cl));
        gl_PointSize = cl;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vCol * exp(-d * d * 4.0) * smoothstep(1.0, 0.7, d), 0.0); }`,
    ...ADD, depthTest: false,
  });
  const swirl = new THREE.Points(g, mat);
  swirl.frustumCulled = false;
  group.add(swirl);

  // contracting rings: the wordless "press here"
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { uTime: env.uTime, uCharge: { value: 0 }, uGain: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        mv.xy += position.xy * 13.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      uniform float uTime, uCharge, uGain;
      void main() {
        float r = length(vP);
        float acc = 0.0;
        for (int i = 0; i < 3; i++) {
          float ph = fract(uTime * 0.32 * (1.0 + uCharge * 3.0) + float(i) / 3.0);
          float rr = mix(0.95, 0.12, ph * ph * (3.0 - 2.0 * ph));
          float w = 0.006 + 0.004 * ph;
          acc += exp(-pow((r - rr) / w, 2.0)) * sin(ph * 3.14159) * (0.5 + ph);
        }
        float steady = exp(-pow((r - 0.2 - uCharge * 0.5) / 0.004, 2.0)) * (0.35 + uCharge * 2.0);
        vec3 c = mix(vec3(0.5, 0.45, 1.0), vec3(1.0, 0.85, 0.75), uCharge);
        gl_FragColor = vec4(c * (acc * 0.5 + steady) * uGain, 0.0);
      }`,
    ...ADD, depthTest: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ringMat);
  ring.frustumCulled = false;
  group.add(ring);

  return {
    name: 'gate', group, fx: null,
    look: {
      skyA: [0.012, 0.004, 0.03], skyB: [0.0, 0.006, 0.012], skyC: [0.006, 0.005, 0.012], base: [0.002, 0.0015, 0.007],
      skyGain: 1, stars: 0.16, bloom: 0.2, streak: 0.7, exposure: 1.0, dust: 0.5, dustTint: [0.6, 0.55, 1.0],
      glow: [0.5, 0.4, 1.0], shadow: 0.3,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [0, 0, 62], target: [0, mix(10, 12, t), 0], fov: fovFor(aspect, 46, 40),
        approach: { pos: [0, 30, 300], target: [0, 10, 0] },
        exit: { pos: [0, 0.5, 6], target: [0, 0, -10] },
        text: { cx: 0, cy: mix(0.34, 0.36, t), w: mix(0.7, 0.84, t), h: mix(0.26, 0.2, t) },
        source: [0, 0, 0], sourceR: 4, swirl: 1.6, parallax: 0.7, drift: 0.6,
        anchor: [0, 0, 0],
      };
    },
    setCharge(c) { charge = c; },
    enter() { charge = 0; },
    update(dt, time) {
      phase += dt * (1 + charge * 22);
      mat.uniforms.uPhase.value = phase;
      mat.uniforms.uCharge.value = charge;
      ringMat.uniforms.uCharge.value = charge;
      seed.time = time;
      seed.gain = 1.0 + 0.25 * Math.sin(time * 1.7) + charge * charge * 9;
      seed.scale = 1 + charge * 1.6;
    },
    dispose() { disposeGroup(group); },
  };
}
