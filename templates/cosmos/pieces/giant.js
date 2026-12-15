// Slide 2 — a ringed gas giant: procedural storm bands, ring shadows on the cloud
// tops, the planet's shadow across the rings, a scattering atmosphere and moons.
import * as THREE from 'three';
import { COMMON } from '../glsl.js';
import { ADD, PREMULT } from '../backdrop.js';
import { fovFor, tall, mix, makeCloud, disposeGroup } from './util.js';

const PR = 40, RIN = 54, ROUT = 104;

const RING = /* glsl */ `
#define PR ${PR.toFixed(1)}
#define RIN ${RIN.toFixed(1)}
#define ROUT ${ROUT.toFixed(1)}
float ringDens(float r) {
  float x = (r - RIN) / (ROUT - RIN);
  if (x < 0.0 || x > 1.0) return 0.0;
  float n1 = texture(uNoise, vec3(x * 1.3, 0.13, 0.41)).r;
  float n2 = texture(uNoise, vec3(x * 6.1, 0.57, 0.23)).g;
  float n3 = texture(uNoise, vec3(x * 23.0, 0.31, 0.77)).a;
  float d = 0.3 + 1.6 * (n1 - 0.4) + 0.8 * (n2 - 0.5) + 0.55 * (n3 - 0.5);
  d *= smoothstep(0.0, 0.035, x) * smoothstep(1.0, 0.94, x);
  d *= 1.0 - 0.94 * smoothstep(0.024, 0.008, abs(x - 0.58));
  d *= 1.0 - 0.75 * smoothstep(0.012, 0.003, abs(x - 0.84));
  d *= 0.45 + 0.55 * smoothstep(0.0, 0.3, x);
  return sat(d);
}
`;

const LOCAL_VERT = /* glsl */ `
varying vec3 vL;
void main() { vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

export function makeMoon(env, sunU, radius, tint) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uSun: sunU, uTint: { value: new THREE.Vector3(...tint) } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vW;
      void main() { vN = normalize(mat3(modelMatrix) * position); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vN; varying vec3 vW;
      uniform vec3 uSun, uTint;
      void main() {
        vec3 n = normalize(vN);
        vec4 a = texture(uNoise, n * 0.9 + 0.3);
        vec4 b = texture(uNoise, n * 3.7);
        float alb = 0.35 + 0.5 * a.r + 0.25 * (b.g - 0.5) - 0.3 * smoothstep(0.62, 0.8, b.b);
        float ndl = dot(n, uSun);
        float lit = smoothstep(-0.03, 0.22, ndl) * (0.4 + 0.6 * max(ndl, 0.0));
        vec3 V = normalize(cameraPosition - vW);
        float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
        vec3 c = uTint * alb * (lit * 1.5 + 0.006) + vec3(0.05, 0.1, 0.2) * rim * (0.05 + lit);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), mat);
  return m;
}

export function createGiant(env) {
  const group = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.rotation.set(0.36, 0.0, 0.24);
  group.add(tilt);
  tilt.updateMatrixWorld(true);

  const sunWorld = new THREE.Vector3(-0.9, 0.2, -0.36).normalize();
  const uSunW = { value: sunWorld };
  const uSun = { value: sunWorld.clone().applyQuaternion(tilt.quaternion.clone().invert()) };
  const uCam = { value: new THREE.Vector3() };
  const shared = { uNoise: { value: env.noise }, uTime: env.uTime, uSun, uCam };

  // --- planet
  const planetMat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: LOCAL_VERT,
    fragmentShader: COMMON + RING + /* glsl */ `
      varying vec3 vL;
      uniform vec3 uSun, uCam;
      uniform float uTime;
      void main() {
        vec3 n = normalize(vL);
        vec2 sxz = rot2(uTime * 0.012) * n.xz;
        vec3 s = vec3(sxz.x, n.y, sxz.y);
        float lat = n.y;
        vec4 w1 = texture(uNoise, vec3(s.x * 0.8, lat * 0.55, s.z * 0.8) + 0.2);
        vec4 w2 = texture(uNoise, vec3(s.x * 1.5, lat * 6.5, s.z * 1.5) + vec3(0.0, 0.0, uTime * 0.0015));
        vec4 w3 = texture(uNoise, vec3(s.x * 4.6, lat * 19.0, s.z * 4.6) + w1.rgb * 0.1);
        float y = lat + (w1.r - 0.5) * 0.09 + (w2.g - 0.5) * 0.05 + (w3.a - 0.5) * 0.012;
        float b1 = sin(y * 21.0) * 0.5 + 0.5;
        float b2 = sin(y * 47.0 + 1.3) * 0.5 + 0.5;
        float b3 = sin(y * 8.0 + 0.6) * 0.5 + 0.5;
        vec3 cDeep = vec3(0.03, 0.05, 0.24), cViolet = vec3(0.28, 0.2, 0.66), cTeal = vec3(0.07, 0.42, 0.55);
        vec3 cCream = vec3(0.86, 0.8, 0.82), cMag = vec3(0.78, 0.2, 0.56);
        vec3 col = mix(cDeep, cViolet, b3);
        col = mix(col, cTeal, b1 * 0.7 * smoothstep(0.25, 0.7, w2.r + 0.1));
        col = mix(col, cCream, pow(b2, 3.0) * 0.6 * smoothstep(0.2, 0.7, w2.b + w3.r * 0.4));
        col = mix(col, cMag, smoothstep(0.6, 0.85, w3.r * 0.5 + w2.a * 0.6) * 0.4);
        col = mix(col, cDeep * 1.6, smoothstep(0.66, 0.97, abs(lat)));
        // the great storm
        vec3 sc = normalize(vec3(-0.55, -0.3, 0.78));
        vec3 dS = s - sc; dS.y *= 2.4;
        float sd = length(dS);
        float storm = smoothstep(0.3, 0.1, sd);
        float swirl = texture(uNoise, vec3(rot2(sd * 9.0 - uTime * 0.05) * dS.xz * 2.2, sd * 2.0)).r;
        col = mix(col, mix(cMag, cCream, swirl), storm * 0.9);
        // light
        float ndl = dot(n, uSun);
        float day = smoothstep(-0.1, 0.38, ndl);
        float sh = 0.0;
        if (uSun.y * vL.y < 0.0) { float t = -vL.y / uSun.y; sh = ringDens(length((vL + uSun * t).xz)); }
        float lit = day * (1.0 - 0.88 * sh);
        vec3 V = normalize(uCam - vL);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.2);
        vec3 c = col * (lit * 1.45 + 0.01);
        c += vec3(0.12, 0.5, 0.78) * fres * (0.05 + day * 0.8);
        c += vec3(0.8, 0.22, 0.5) * col * smoothstep(0.3, 0.0, abs(ndl - 0.06)) * 0.5;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(PR, 128, 80), planetMat);
  tilt.add(planet);

  // --- atmosphere halo
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: LOCAL_VERT,
    fragmentShader: /* glsl */ `
      varying vec3 vL;
      uniform vec3 uSun, uCam;
      void main() {
        vec3 n = normalize(vL);
        vec3 V = normalize(uCam - vL);
        float x = clamp(-dot(n, V) / 0.355, 0.0, 1.0);
        float glow = pow(x, 4.0);
        float day = smoothstep(-0.4, 0.4, dot(n, uSun));
        float fwd = pow(clamp(dot(-V, uSun), 0.0, 1.0), 5.0);
        vec3 c = mix(vec3(0.1, 0.35, 0.95), vec3(0.25, 0.8, 1.0), day) * glow * (0.03 + day * 0.4 + fwd * 1.2);
        gl_FragColor = vec4(c, 0.0);
      }`,
    ...ADD, depthTest: true, side: THREE.BackSide,
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(PR * 1.07, 96, 64), atmoMat);
  tilt.add(atmo);

  // --- rings
  const ringMat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: COMMON + RING + /* glsl */ `
      varying vec2 vP;
      uniform vec3 uSun, uCam;
      void main() {
        float r = length(vP);
        float d = ringDens(r);
        if (d < 0.003) discard;
        vec3 P = vec3(vP.x, 0.0, -vP.y);
        float b = dot(P, uSun);
        float c2 = dot(P, P) - b * b;
        float sh = b < 0.0 ? smoothstep(PR * PR * 1.16, PR * PR * 0.8, c2) : 0.0;
        vec3 V = normalize(uCam - P);
        float back = pow(clamp(dot(-V, uSun), 0.0, 1.0), 5.0);
        float x = (r - RIN) / (ROUT - RIN);
        float tn = texture(uNoise, vec3(x * 3.0, 0.2, 0.9)).b;
        vec3 tint = mix(vec3(1.0, 0.88, 0.7), vec3(0.6, 0.6, 0.95), smoothstep(0.15, 0.95, x + (tn - 0.5) * 0.5));
        tint = mix(tint, vec3(0.45, 0.85, 0.9), smoothstep(0.7, 1.0, texture(uNoise, vec3(x * 9.0, 0.8, 0.1)).r) * 0.5);
        float grain = 0.7 + 0.6 * texture(uNoise, vec3(vP * 0.3, 0.5)).a;
        float lit = (0.4 + 2.4 * back) * (1.0 - 0.95 * sh) * grain;
        if (uCam.y * uSun.y < 0.0) lit *= 0.3 + 0.7 * (1.0 - d);
        float alpha = d * 0.86 * (1.0 - 0.55 * sh);
        gl_FragColor = vec4(tint * lit * alpha + vec3(0.02, 0.03, 0.08) * alpha * (1.0 - sh), alpha);
      }`,
    ...PREMULT, depthTest: true, side: THREE.DoubleSide,
  });
  const rings = new THREE.Mesh(new THREE.RingGeometry(RIN, ROUT, 256, 1), ringMat);
  rings.rotation.x = -Math.PI / 2;
  rings.renderOrder = 1;
  tilt.add(rings);

  // --- ice glitter suspended in the ring plane (foreground depth)
  const N = env.mobile ? 2500 : 7000;
  const ip = new Float32Array(N * 3), ic = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const r = RIN + Math.pow(Math.random(), 0.8) * (ROUT - RIN + 14);
    const a = Math.random() * Math.PI * 2;
    ip[i * 3] = Math.cos(a) * r; ip[i * 3 + 1] = (Math.random() - 0.5) * (0.4 + Math.random() * 2.2); ip[i * 3 + 2] = Math.sin(a) * r;
    const w = Math.random();
    ic[i * 4] = 0.9 + 0.1 * w; ic[i * 4 + 1] = 0.88; ic[i * 4 + 2] = 0.85 + 0.15 * (1 - w);
    ic[i * 4 + 3] = 0.05 + Math.pow(Math.random(), 5) * 0.3;
  }
  const ice = makeCloud(env, ip, ic, { gain: 0.9, minPx: 1.0, maxPx: 26, twinkle: 0.8, depthTest: true, renderOrder: 3, nearFade: 2 });
  tilt.add(ice);

  // --- moons
  const moonA = makeMoon(env, uSunW, 3.4, [0.75, 0.72, 0.8]);
  moonA.position.set(-58, -13, 74);
  const moonB = makeMoon(env, uSunW, 2.2, [0.8, 0.66, 0.6]);
  moonB.position.set(96, 30, -40);
  group.add(moonA, moonB);

  const inv = new THREE.Matrix4();
  let orbit = 0;

  return {
    name: 'giant', group, fx: null,
    look: {
      skyA: [0.018, 0.012, 0.06], skyB: [0.0, 0.028, 0.04], skyC: [0.03, 0.022, 0.045], base: [0.003, 0.002, 0.01],
      skyGain: 1, stars: 0.9, bloom: 0.17, streak: 0.4, exposure: 1.05, dust: 0.8, dustTint: [0.7, 0.8, 1.0],
      glow: [0.3, 0.55, 1.0], shadow: 0.7,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [mix(0, 0, t), mix(15, 30, t), mix(128, 200, t)], target: [mix(-54, 0, t), mix(-2, -46, t), 0], fov: fovFor(aspect, 46, 40),
        approach: { pos: [170, 90, 620], target: [-44, 0, 0] },
        exit: { pos: [-64, 5, 44], target: [-110, -4, -120] },
        text: { cx: mix(-0.42, 0, t), cy: mix(0.34, -0.42, t), w: mix(0.46, 0.86, t), h: mix(0.44, 0.34, t) },
        source: [-70, 4, 44], sourceR: 34, swirl: 3.0, parallax: 0.7, drift: 1,
      };
    },
    enter() {},
    update(dt, time, ctx) {
      inv.copy(tilt.matrixWorld).invert();
      uCam.value.copy(ctx.camera.position).applyMatrix4(inv);
      orbit += dt * 0.02;
      moonB.position.set(Math.cos(orbit) * 104, 30, -40 + Math.sin(orbit) * 30);
      moonA.rotation.y = time * 0.02;
      ice.rotation.y = time * 0.004;
    },
    dispose() { disposeGroup(group); },
  };
}
