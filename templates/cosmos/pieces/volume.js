// Raymarched emission/absorption volume rendered into the low-res FX target.
// mode 0: drifting nebula with a cavity around the viewer and embedded lights.
// mode 1: expanding supernova shell (self-similar filaments).
import * as THREE from 'three';
import { COMMON, RAY_VERT } from '../glsl.js';

const FRAG = COMMON + /* glsl */ `
varying vec3 vDir;
varying vec2 vUv;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uMode;
uniform float uShellR;
uniform float uHeat;
uniform float uEmis;
uniform float uAbsorb;
uniform float uOpacity;
uniform vec3 uColA, uColB, uColC, uColHot;
uniform vec4 uLights[3];
uniform vec3 uLightCol[3];
uniform vec3 uCavity;
uniform float uCavR;

vec2 mapNebula(vec3 p) {
  vec3 q = p * 0.0042;
  vec4 big = texture(uNoise, q + vec3(0.0, uTime * 0.0006, 0.0));
  vec4 a = texture(uNoise, q * 2.6 + (big.rgb - 0.5) * 0.25);
  vec4 b = texture(uNoise, q * 8.5 + (a.rgb - 0.5) * 0.3 + vec3(uTime * 0.002, 0.0, 0.0));
  float d = big.r * 0.55 + a.g * 0.3 + a.b * 0.25 + b.r * 0.12 - 0.1;
  float cav = smoothstep(uCavR * 0.3, uCavR, length((p - uCavity) * vec3(1.0, 1.35, 0.5)));
  d = smoothstep(0.5, 0.72, d) * cav;
  d *= 0.5 + 0.95 * b.b;
  return vec2(d, big.g * 0.6 + a.r * 0.4);
}

vec2 mapShell(vec3 p) {
  float r = length(p);
  float R = max(uShellR, 0.5);
  vec3 dir = p / max(r, 1e-3);
  float rn = r / R;
  vec4 a = texture(uNoise, dir * 0.55 + rn * 0.07 + 0.31);
  vec4 b = texture(uNoise, dir * 1.9 + rn * 0.22 + a.rgb * 0.12);
  vec4 c = texture(uNoise, p / R * 1.3 + 0.5);
  float tend = smoothstep(0.42, 0.8, a.b * 0.6 + b.b * 0.55);
  float reach = 0.55 + 0.6 * a.r;
  float body = smoothstep(0.14, 0.34, rn) * smoothstep(reach + 0.08, reach - 0.25, rn);
  float d = tend * body * (0.3 + 1.1 * c.g);
  float x = (rn - 0.97) / 0.05;
  d += exp(-x * x) * (0.1 + 0.6 * b.g * c.r) * 0.5;
  d += exp(-rn * rn / 0.008) * 0.6;
  return vec2(d, rn);
}

void main() {
  vec3 rd = normalize(vDir);
  vec3 ro = uCamPos;
  float jit = ign(gl_FragCoord.xy);
  float t, tEnd, stepU = 0.0;
  if (uMode < 0.5) {
    t = 1.5 + jit * 2.0; tEnd = 330.0;
  } else {
    float RB = uShellR * 1.55 + 0.5;
    float b = dot(ro, rd), c = dot(ro, ro) - RB * RB;
    float h = b * b - c;
    if (h < 0.0 || uShellR < 0.2) { gl_FragColor = vec4(0.0); return; }
    h = sqrt(h);
    t = max(-b - h, 0.0); tEnd = -b + h;
    if (tEnd <= t) { gl_FragColor = vec4(0.0); return; }
    stepU = (tEnd - t) / float(STEPS);
    t += stepU * jit;
  }
  vec4 acc = vec4(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    float dt = uMode < 0.5 ? (1.6 + t * 0.075) : stepU;
    vec2 m = uMode < 0.5 ? mapNebula(p) : mapShell(p);
    if (m.x > 0.003) {
      vec3 em;
      if (uMode < 0.5) {
        vec3 base = mix(uColA, uColB, smoothstep(0.38, 0.62, m.y));
        float thin = m.x * (1.0 - m.x) * 4.0;
        em = base * (thin * 0.05 + 0.012);
        vec3 gasTint = mix(vec3(1.0), base * 1.9, 0.75);
        for (int l = 0; l < 3; l++) {
          vec3 dl = p - uLights[l].xyz;
          float d2 = dot(dl, dl);
          em += uLightCol[l] * gasTint * uLights[l].w * (0.1 + m.x) * exp(-sqrt(d2) * 0.016) / (1.0 + d2 * 0.003);
        }
      } else {
        vec3 c1 = mix(uColHot, uColA, smoothstep(0.18, 0.6, m.y));
        c1 = mix(c1, uColB, smoothstep(0.62, 1.0, m.y));
        em = c1 * (0.3 + m.x) * uHeat + uColC * m.x * m.x * 0.4 * uHeat;
      }
      float a = 1.0 - exp(-m.x * uAbsorb * dt);
      acc.rgb += (1.0 - acc.a) * em * a * uEmis;
      acc.a += (1.0 - acc.a) * a * uOpacity;
    }
    t += dt;
    if (acc.a > 0.97 || t > tEnd) break;
  }
  gl_FragColor = acc;
}
`;

export function makeVolume(env, opts) {
  const lights = opts.lights || [];
  const lv = [];
  for (let i = 0; i < 3; i++) {
    const l = lights[i] || [0, 0, 0, 0];
    lv.push(new THREE.Vector4(l[0], l[1], l[2], l[3]));
  }
  const lc = (opts.lightCols || [[1, 1, 1], [1, 1, 1], [1, 1, 1]]).map((c) => new THREE.Vector3(...c));
  return new THREE.ShaderMaterial({
    defines: { STEPS: opts.steps || 30 },
    uniforms: {
      uNoise: { value: env.noise }, ...env.camU,
      uCamPos: { value: env.camera.position }, uTime: env.uTime,
      uMode: { value: opts.mode || 0 }, uShellR: { value: 0 }, uHeat: { value: 1 },
      uEmis: { value: opts.emis ?? 1 }, uAbsorb: { value: opts.absorb ?? 0.05 }, uOpacity: { value: opts.opacity ?? 0.8 },
      uColA: { value: new THREE.Vector3(...opts.colA) }, uColB: { value: new THREE.Vector3(...opts.colB) },
      uColC: { value: new THREE.Vector3(...opts.colC) }, uColHot: { value: new THREE.Vector3(...opts.colHot) },
      uLights: { value: lv }, uLightCol: { value: lc },
      uCavity: { value: new THREE.Vector3(...(opts.cavity || [0, 0, 0])) }, uCavR: { value: opts.cavR ?? 40 },
    },
    vertexShader: RAY_VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
  });
}
