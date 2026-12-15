// Helpers shared by the set-pieces.
import * as THREE from 'three';
import { COMMON } from '../glsl.js';
import { ADD } from '../backdrop.js';

const D2R = Math.PI / 180;

// Vertical FOV that guarantees a minimum horizontal FOV on tall screens.
export function fovFor(aspect, base = 46, minH = 40, cap = 80) {
  const h = 2 * Math.atan(Math.tan(base * D2R / 2) * aspect) / D2R;
  if (h >= minH) return base;
  return Math.min(cap, 2 * Math.atan(Math.tan(minH * D2R / 2) / aspect) / D2R);
}

// 0 for wide screens, 1 for a tall phone, smooth in between.
export function tall(aspect) {
  return THREE.MathUtils.clamp((1.15 - aspect) / 0.6, 0, 1);
}
export const mix = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export function gauss() {
  return (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 0.866;
}
export function randDir(out = []) {
  const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  out[0] = s * Math.cos(a); out[1] = u; out[2] = s * Math.sin(a);
  return out;
}

const CLOUD_VERT = COMMON + /* glsl */ `
attribute vec4 aCol;    // rgb, a: world-space size
uniform float uTime, uPx, uGain, uMinPx, uMaxPx, uTwinkle, uNearFade;
varying vec3 vCol;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = max(-mv.z, 0.01);
  float seed = fract(position.x * 12.9898 + position.y * 78.233 + position.z * 37.719);
  float size = aCol.a * uPx / dist;
  float cl = clamp(size, uMinPx, uMaxPx);
  float tw = 1.0 - uTwinkle + uTwinkle * (0.5 + 0.5 * sin(uTime * (1.0 + seed * 4.0) + seed * 80.0));
  float e = min(1.0, (size * size) / (cl * cl));
  vCol = aCol.rgb * uGain * tw * e * smoothstep(uNearFade * 0.3, uNearFade, dist);
  gl_PointSize = cl;
  gl_Position = projectionMatrix * mv;
}
`;
const CLOUD_FRAG = /* glsl */ `
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 4.0) * smoothstep(1.0, 0.7, d);
  gl_FragColor = vec4(vCol * a, 0.0);
}
`;

// Static additive point cloud with perspective-correct sizes.
export function makeCloud(env, positions, colors, opts = {}) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(colors, 4));
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uNoise: { value: env.noise }, uTime: env.uTime, uPx: env.uPx,
      uGain: { value: opts.gain ?? 1 }, uMinPx: { value: opts.minPx ?? 1.2 }, uMaxPx: { value: opts.maxPx ?? 40 },
      uTwinkle: { value: opts.twinkle ?? 0.3 }, uNearFade: { value: opts.nearFade ?? 0.5 },
    },
    vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, ...ADD, depthTest: opts.depthTest ?? true,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.renderOrder = opts.renderOrder ?? 2;
  return pts;
}

export function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => m.dispose());
    }
  });
}

export const TRI = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
};
