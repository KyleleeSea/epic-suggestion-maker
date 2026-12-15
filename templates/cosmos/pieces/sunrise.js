// Slide 6 — the finale. Low orbit over a sleeping world as its star crests the limb.
import * as THREE from 'three';
import { COMMON } from '../glsl.js';
import { HeroStars, ADD } from '../backdrop.js';
import { makeMoon } from './giant.js';
import { fovFor, tall, mix, disposeGroup } from './util.js';

const R = 300, ALT = 15;
const DIP = Math.acos(R / (R + ALT));       // horizon dip seen from the camera

export function createSunrise(env) {
  const group = new THREE.Group();
  const uSun = { value: new THREE.Vector3(0, 0, -1) };
  let rise = 0, rising = false, burst = 0, creep = 0;

  const planetMat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uTime: env.uTime, uSun },
    vertexShader: /* glsl */ `
      varying vec3 vL;
      void main() { vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vL;
      uniform vec3 uSun;
      uniform float uTime;
      void main() {
        vec3 n = normalize(vL);
        vec2 sxz = rot2(uTime * 0.0016) * n.xz;
        vec3 s = vec3(sxz.x, n.y, sxz.y);
        vec4 c1 = texture(uNoise, s * 1.3 + 0.17);
        vec4 c2 = texture(uNoise, s * 4.7 + c1.rgb * 0.12);
        vec4 c3 = texture(uNoise, s * 19.0);
        float h = c1.r * 0.58 + c2.g * 0.3 + c3.a * 0.12;
        float land = smoothstep(0.5, 0.54, h);
        vec3 alb = mix(vec3(0.012, 0.04, 0.11), mix(vec3(0.03, 0.075, 0.05), vec3(0.12, 0.1, 0.075), smoothstep(0.54, 0.7, h + c3.b * 0.1)), land);
        float ndl = dot(n, uSun);
        float day = smoothstep(-0.06, 0.2, ndl);
        float dusk = smoothstep(-0.12, 0.02, ndl) * smoothstep(0.34, 0.04, ndl);
        // weather
        vec4 w1 = texture(uNoise, s * 3.1 + vec3(uTime * 0.0012, 0.0, 0.3));
        vec4 w2 = texture(uNoise, s * 11.0 + w1.rgb * 0.2 - vec3(uTime * 0.002, 0.0, 0.0));
        float cl = smoothstep(0.5, 0.74, w1.g * 0.55 + w2.r * 0.3 + w2.a * 0.2);
        // cities on the night side
        vec3 V = normalize(cameraPosition - vL);
        float vd = length(cameraPosition - vL);
        vec4 ct = texture(uNoise, s * 83.0);
        vec4 ctn = texture(uNoise, s * 331.0 + 0.2);
        vec4 ct2 = texture(uNoise, s * 29.0 + 0.4);
        float pop = smoothstep(0.52, 0.78, c2.r * 0.45 + ct2.g * 0.6) * land;
        float webFar = smoothstep(0.6, 0.86, ct.a) + 0.5 * smoothstep(0.55, 0.8, ct.b) * smoothstep(0.5, 0.7, ct2.b);
        float webNear = smoothstep(0.62, 0.84, ctn.a) * smoothstep(0.45, 0.7, ct.a) * 1.6 + smoothstep(0.7, 0.9, ctn.b) * 0.6;
        float web = mix(webNear, webFar, smoothstep(26.0, 80.0, vd));
        float lights = pop * web * (1.0 - day) * (1.0 - cl * 0.85);
        vec3 col = alb * day * 1.5;
        vec3 cloudC = mix(vec3(1.0, 0.42, 0.36), vec3(1.0, 0.97, 0.94), smoothstep(0.0, 0.3, ndl));
        col = mix(col, cloudC * (day * 1.25 + dusk * 0.5), cl * 0.9);
        col += vec3(0.006, 0.008, 0.022) * (0.4 + cl);
        col += vec3(1.0, 0.7, 0.36) * lights * 2.6;
        vec3 hv = normalize(V + uSun);
        col += vec3(1.0, 0.75, 0.55) * pow(max(dot(n, hv), 0.0), 90.0) * (1.0 - land) * (1.0 - cl) * 2.5 * smoothstep(-0.05, 0.05, ndl);
        // aerial perspective toward the limb
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.5);
        vec3 atm = mix(vec3(0.015, 0.045, 0.16), vec3(0.2, 0.52, 1.0), day);
        atm = mix(atm, vec3(1.0, 0.42, 0.3), dusk * 0.75);
        col += atm * fres * (0.3 + day * 1.3 + dusk * 1.2);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const planet = new THREE.Mesh(new THREE.SphereGeometry(R, 256, 160), planetMat);
  group.add(planet);

  const atmoMat = new THREE.ShaderMaterial({
    uniforms: { uSun, uBurst: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vL;
      void main() { vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vL;
      uniform vec3 uSun;
      uniform float uBurst;
      void main() {
        vec3 n = normalize(vL);
        vec3 V = normalize(cameraPosition - vL);
        float x = clamp(-dot(n, V) / 0.262, 0.0, 1.0);
        float glow = pow(x, 5.0) * 0.6 + 0.6 * pow(x, 16.0);
        float ndl = dot(n, uSun);
        float day = smoothstep(-0.3, 0.3, ndl);
        float fwd = pow(clamp(dot(-V, uSun), 0.0, 1.0), 8.0);
        float fwd2 = pow(clamp(dot(-V, uSun), 0.0, 1.0), 90.0);
        vec3 c = mix(vec3(0.05, 0.16, 0.6), vec3(0.2, 0.62, 1.0), day) * (0.08 + day);
        c = mix(c, vec3(1.0, 0.5, 0.3), fwd * 0.8);
        c += vec3(1.0, 0.86, 0.66) * fwd2 * 2.5 * (1.0 + uBurst * 2.0);
        gl_FragColor = vec4(c * glow * (0.7 + fwd * 2.0), 0.0);
      }`,
    ...ADD, depthTest: true, side: THREE.BackSide,
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.036, 192, 128), atmoMat);
  group.add(atmo);

  const sun = new HeroStars([{ pos: [0, 0, -4000], color: [1.0, 0.9, 0.74], size: 620, seed: 0.55 }], { depthTest: true, spike: 1.1 });
  sun.mesh.renderOrder = 6;
  group.add(sun.mesh);

  const moon = makeMoon(env, uSun, 26, [0.8, 0.8, 0.86]);
  moon.position.set(-900, 1150, -2600);
  group.add(moon);

  const flare = { pos: new THREE.Vector3(), color: [1.0, 0.86, 0.7], intensity: 0 };
  const AZ = -0.2;

  function setSun() {
    const e = -DIP + mix(-0.05, 0.05, rise) + creep;
    const d = uSun.value.set(Math.cos(e) * Math.sin(AZ), Math.sin(e), -Math.cos(e) * Math.cos(AZ)).normalize();
    sun.posAttr.setXYZ(0, d.x * 4000, d.y * 4000 + (R + ALT), d.z * 4000);
    sun.posAttr.needsUpdate = true;
    flare.pos.set(d.x * 4000, d.y * 4000 + (R + ALT), d.z * 4000);
    const above = (e + DIP) / 0.012;
    flare.intensity = THREE.MathUtils.smoothstep(above, -0.3, 1.6) * (0.5 + burst * 1.4);
  }
  setSun();

  return {
    name: 'sunrise', group, fx: null, flare,
    look: {
      skyA: [0.03, 0.012, 0.075], skyB: [0.0, 0.03, 0.05], skyC: [0.035, 0.03, 0.055], base: [0.003, 0.002, 0.011],
      skyGain: 1, stars: 1.1, bloom: 0.2, streak: 0.95, exposure: 1.0, dust: 0.5, dustTint: [1.0, 0.8, 0.6],
      glow: [0.5, 0.42, 1.0], shadow: 0.5,
    },
    station(aspect) {
      const t = tall(aspect);
      const y = R + ALT;
      return {
        pos: [0, y, 0], target: [mix(-6, -18, t), y - mix(12.5, 9, t), -100], fov: fovFor(aspect, 46, 42),
        approach: { pos: [60, y + 520, 760], target: [0, y - 60, -200] },
        exit: { pos: [-20, y + 4, -160], target: [-60, y - 40, -400] },
        text: { cx: 0, cy: mix(0.36, 0.3, t), w: mix(0.72, 0.86, t), h: mix(0.42, 0.34, t) },
        source: [-800, y - 180, -3900], sourceR: 300, swirl: 2.4, parallax: 0.6, drift: 0.8,
      };
    },
    enter({ instant }) { rise = instant ? 1 : 0; rising = instant; creep = 0; burst = 0; setSun(); },
    onForm() { rising = true; },
    pulse() { burst = 1; },
    update(dt, time) {
      if (rising && rise < 1) rise = Math.min(1, rise + dt / 7);
      if (rise >= 1) creep = Math.min(0.05, creep + dt * 0.00035);
      burst = Math.max(0, burst - dt * 0.8);
      const ease = rise * rise * (3 - 2 * rise);
      const keep = rise; rise = ease; setSun(); rise = keep;
      atmoMat.uniforms.uBurst.value = burst;
      sun.time = time;
      sun.gain = (0.7 + 0.04 * Math.sin(time * 0.9)) * (1 + burst * 2.5);
      sun.scale = 1 + burst * 0.5;
      moon.rotation.y = time * 0.01;
    },
    dispose() { disposeGroup(group); },
  };
}
