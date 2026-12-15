// Slide 5 — riding alongside a great comet through a field of tumbling ice and rock.
import * as THREE from 'three';
import { COMMON } from '../glsl.js';
import { HeroStars, ADD } from '../backdrop.js';
import { fovFor, tall, mix, randDir, disposeGroup } from './util.js';

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const f = (x, y, z, k) => Math.sin(x * k + seed) * Math.cos(y * k * 1.3 + seed * 2.1) * Math.sin(z * k * 0.9 + seed * 0.7);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.3 * f(v.x, v.y, v.z, 1.7) + 0.16 * f(v.y, v.z, v.x, 3.9) + 0.07 * f(v.z, v.x, v.y, 8.3);
    v.multiplyScalar(n);
    v.x *= 1.25; v.y *= 0.8;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

export function createComet(env) {
  const group = new THREE.Group();
  const tailDir = new THREE.Vector3(0.88, 0.3, -0.36).normalize();
  const sunDir = tailDir.clone().multiplyScalar(-1);     // from the comet toward the sun

  // --- rocks (instanced, flat-shaded from screen-space derivatives)
  const rockMat = new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: env.noise }, uSun: { value: sunDir } },
    vertexShader: /* glsl */ `
      varying vec3 vView; varying vec3 vObj; varying vec3 vWorld;
      void main() {
        vObj = position;
        #ifdef USE_INSTANCING
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #else
          vec4 w = modelMatrix * vec4(position, 1.0);
        #endif
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        vView = mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: COMMON + /* glsl */ `
      varying vec3 vView; varying vec3 vObj; varying vec3 vWorld;
      uniform vec3 uSun;
      void main() {
        vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
        vec3 L = normalize(mat3(viewMatrix) * uSun);
        vec3 V = normalize(-vView);
        vec4 t = texture(uNoise, vObj * 0.23 + 0.4);
        vec4 t2 = texture(uNoise, vObj * 0.9);
        vec3 alb = mix(vec3(0.07, 0.07, 0.1), vec3(0.2, 0.2, 0.26), t.r) * (0.6 + 0.8 * t2.g);
        alb = mix(alb, vec3(0.4, 0.5, 0.56), smoothstep(0.66, 0.84, t2.b) * 0.7);
        float ndl = max(dot(n, L), 0.0);
        vec3 toComet = normalize(mat3(viewMatrix) * normalize(-vWorld));
        float fill = max(dot(n, toComet), 0.0) / (1.0 + dot(vWorld, vWorld) * 0.0008);
        float rim = pow(1.0 - max(dot(n, V), 0.0), 2.5);
        vec3 c = alb * (ndl * vec3(1.9, 1.75, 1.5) + fill * vec3(0.1, 0.6, 0.65) * 1.2 + 0.012);
        c += vec3(0.1, 0.34, 0.5) * rim * (0.05 + ndl * 0.5);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const RN = env.mobile ? 120 : 270;
  const geos = [rockGeometry(1.3), rockGeometry(4.1), rockGeometry(7.7)];
  const per = Math.ceil(RN / 3);
  const rocks = geos.map((geo) => {
    const m = new THREE.InstancedMesh(geo, rockMat, per);
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
    return m;
  });
  const rockData = [];
  const d = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  // hand-placed foreground clusters frame the shot; the rest recede into the distance
  const clusters = [
    { n: 7, x: [-12, 8], y: [-30, -19], z: [34, 54], s: [0.5, 2.2] },
    { n: 6, x: [44, 66], y: [-26, -14], z: [28, 52], s: [0.5, 2.6] },
    { n: 5, x: [50, 74], y: [6, 22], z: [24, 48], s: [0.4, 1.8] },
    { n: 4, x: [-22, -6], y: [6, 20], z: [36, 56], s: [0.3, 1.4] },
  ];
  const push = (pos, sc) => {
    randDir(d);
    rockData.push({
      pos, axis: new THREE.Vector3(d[0], d[1], d[2]), spin: (Math.random() - 0.5) * 0.36, phase: Math.random() * 6.28,
      scale: new THREE.Vector3(sc * rnd(0.8, 1.3), sc * rnd(0.7, 1.2), sc),
    });
  };
  for (const c of clusters) for (let i = 0; i < c.n; i++) push(new THREE.Vector3(rnd(...c.x), rnd(...c.y), rnd(...c.z)), rnd(...c.s));
  while (rockData.length < per * 3) {
    const pos = new THREE.Vector3(rnd(-200, 260), rnd(-110, 110), rnd(-380, -20));
    if (pos.length() < 40) continue;
    push(pos, 0.3 + Math.pow(Math.random(), 4) * 5);
  }

  // --- nucleus
  const nucleus = new THREE.Mesh(rockGeometry(2.9), rockMat);
  nucleus.scale.setScalar(1.6);
  group.add(nucleus);

  const curveDust = new THREE.Vector3(-0.35, 0.82, 0.3).normalize();
  const curveIon = new THREE.Vector3(0, -0.04, 0);

  // --- luminous tail bodies: ribbons that always face the camera
  function makePlume(o) {
    const SEG = 64;
    const pos = new Float32Array((SEG + 1) * 2 * 3), idx = [];
    for (let i = 0; i <= SEG; i++) {
      pos.set([i / SEG, -1, 0, i / SEG, 1, 0], i * 6);
      if (i < SEG) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: env.noise }, uTime: env.uTime,
        uDir: { value: tailDir }, uCurve: { value: o.curve }, uLen: { value: o.len }, uW: { value: new THREE.Vector2(o.w0, o.w1) },
        uColA: { value: new THREE.Vector3(...o.colA) }, uColB: { value: new THREE.Vector3(...o.colB) },
        uGain: { value: o.gain }, uSharp: { value: o.sharp }, uSeed: { value: o.seed },
      },
      vertexShader: /* glsl */ `
        uniform vec3 uDir, uCurve;
        uniform float uLen;
        uniform vec2 uW;
        varying vec3 vQ;
        void main() {
          float u = position.x, v = position.y;
          vec3 c = uDir * u * uLen + uCurve * u * u * uLen * 0.42;
          vec3 tg = normalize(uDir + uCurve * u * 0.84);
          vec3 wc = (modelMatrix * vec4(c, 1.0)).xyz;
          vec3 lat = normalize(cross(tg, cameraPosition - wc));
          float w = mix(uW.x, uW.y, pow(u, 0.75));
          vQ = vec3(u, v * w, w);
          gl_Position = projectionMatrix * viewMatrix * vec4(wc + lat * v * w, 1.0);
        }`,
      fragmentShader: COMMON + /* glsl */ `
        varying vec3 vQ;
        uniform float uTime, uGain, uSharp, uSeed;
        uniform vec3 uColA, uColB;
        void main() {
          float u = vQ.x, v = vQ.y / max(vQ.z, 1e-3);
          float n1 = texture(uNoise, vec3(u * 1.6 - uTime * 0.02, v * 0.35 + uSeed, 0.3)).r;
          float n2 = texture(uNoise, vec3(u * 5.0 - uTime * 0.06, v * 1.4, uSeed + 0.6)).b;
          float n3 = texture(uNoise, vec3(u * 0.9 - uTime * 0.012, v * 3.2, uSeed + 0.2)).g;
          float vv = v + (n1 - 0.5) * 0.5 * u;
          float across = exp(-vv * vv * uSharp) + 0.35 * exp(-vv * vv * uSharp * 9.0);
          across *= smoothstep(1.0, 0.7, abs(v));
          float along = pow(1.0 - u, 1.5) * smoothstep(0.0, 0.015, u);
          float streak = 0.45 + 0.7 * smoothstep(0.3, 0.8, n3) + 0.6 * n2 * n1;
          vec3 c = mix(uColA, uColB, smoothstep(0.0, 0.7, u));
          gl_FragColor = vec4(c * across * along * streak * uGain, 0.0);
        }`,
      ...ADD, depthTest: true, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.renderOrder = 2;
    group.add(m);
    return m;
  }
  makePlume({ curve: curveDust, len: 230, w0: 2.5, w1: 78, colA: [1.0, 0.9, 0.78], colB: [0.9, 0.42, 0.72], gain: 0.2, sharp: 3.4, seed: 0.13 });
  makePlume({ curve: curveIon, len: 300, w0: 1.2, w1: 15, colA: [0.35, 0.95, 1.0], colB: [0.12, 0.28, 1.0], gain: 0.5, sharp: 4.5, seed: 0.57 });

  // --- sparkling matter inside the tails
  function makeTail(count, o) {
    const sd = new Float32Array(count * 4), pp = new Float32Array(count * 3);
    for (let i = 0; i < count * 4; i++) sd[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: env.noise }, uTime: env.uTime, uPx: env.uPx,
        uDir: { value: tailDir }, uCurve: { value: o.curve }, uLen: { value: o.len }, uSpread: { value: o.spread },
        uColA: { value: new THREE.Vector3(...o.colA) }, uColB: { value: new THREE.Vector3(...o.colB) },
        uSize: { value: o.size }, uGain: { value: o.gain }, uSpeed: { value: o.speed }, uTurb: { value: o.turb },
      },
      vertexShader: COMMON + /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uPx, uLen, uSpread, uSize, uGain, uSpeed, uTurb;
        uniform vec3 uDir, uCurve, uColA, uColB;
        varying vec3 vCol;
        void main() {
          float life = fract(aSeed.x + uTime * uSpeed * (0.5 + aSeed.w));
          float l = pow(life, 1.3);
          vec3 side = normalize(cross(uDir, vec3(0.0, 1.0, 0.0)));
          vec3 up = cross(side, uDir);
          float a = aSeed.y * 6.2832;
          float rad = pow(aSeed.z, 0.7) * uSpread * (0.02 + pow(l, 0.75));
          vec3 p = uDir * l * uLen + uCurve * l * l * uLen * 0.42;
          p += (side * cos(a) + up * sin(a)) * rad;
          vec3 tb = texture(uNoise, vec3(l * 1.4 - uTime * 0.02, aSeed.y * 0.5, aSeed.z * 0.5)).rgb - 0.5;
          p += tb * uTurb * (0.2 + l) * uSpread;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(-mv.z, 0.1);
          float size = uSize * (0.4 + aSeed.w) * uPx / dist;
          float cl = clamp(size, 1.0, 30.0);
          float fade = smoothstep(0.0, 0.02, life) * pow(1.0 - life, 1.8) * smoothstep(0.4, 2.5, dist);
          vec3 c = mix(uColA, uColB, smoothstep(0.0, 0.6, l + (aSeed.z - 0.5) * 0.3));
          float tw = 0.5 + 0.5 * sin(uTime * (2.0 + aSeed.w * 4.0) + aSeed.x * 70.0);
          vCol = c * fade * tw * uGain * min(1.0, size * size / (cl * cl));
          gl_PointSize = cl;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vCol * exp(-d * d * 4.5) * smoothstep(1.0, 0.7, d), 0.0); }`,
      ...ADD, depthTest: true,
    });
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    group.add(pts);
    return pts;
  }
  const k = env.mobile ? 0.4 : 1;
  makeTail(Math.round(40000 * k), { curve: curveIon, len: 300, spread: 5, colA: [0.6, 1.0, 1.0], colB: [0.3, 0.45, 1.0], size: 0.07, gain: 0.5, speed: 0.06, turb: 0.5 });
  makeTail(Math.round(70000 * k), { curve: curveDust, len: 230, spread: 30, colA: [1.0, 0.96, 0.88], colB: [1.0, 0.7, 0.8], size: 0.08, gain: 0.42, speed: 0.03, turb: 0.8 });

  const coma = new HeroStars([
    { pos: [0, 0, 0], color: [0.4, 1.0, 0.92], size: 70, seed: 0.3 },
    { pos: [0, 0, 0], color: [0.95, 1.0, 1.0], size: 13, seed: 0.9 },
  ], { depthTest: false, spike: 0.2 });
  coma.mesh.renderOrder = 4;
  group.add(coma.mesh);

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();

  return {
    name: 'comet', group, fx: null,
    look: {
      skyA: [0.02, 0.012, 0.06], skyB: [0.0, 0.04, 0.05], skyC: [0.025, 0.025, 0.045], base: [0.003, 0.003, 0.011],
      skyGain: 1, stars: 1.0, bloom: 0.2, streak: 0.55, exposure: 1.0, dust: 1.2, dustTint: [0.5, 0.95, 1.0],
      glow: [0.2, 0.7, 0.9], shadow: 0.72,
    },
    station(aspect) {
      const t = tall(aspect);
      return {
        pos: [mix(24, 8, t), mix(-9, -30, t), mix(66, 104, t)], target: [mix(24, 8, t), mix(9, -14, t), 0], fov: fovFor(aspect, 46, 42),
        approach: { pos: [190, 40, 380], target: [30, 0, 0] },
        exit: { pos: [-40, -6, 24], target: [-260, -70, 130] },
        text: { cx: mix(0.1, 0, t), cy: mix(-0.5, -0.46, t), w: mix(0.7, 0.86, t), h: mix(0.36, 0.34, t) },
        source: [0, 0, 0], sourceR: 5, swirl: 2.6, parallax: 0.8, drift: 1.3,
      };
    },
    enter() {},
    update(dt, time) {
      for (let i = 0; i < rockData.length; i++) {
        const r = rockData[i];
        q.setFromAxisAngle(r.axis, r.phase + time * r.spin);
        m4.compose(r.pos, q, r.scale);
        rocks[(i / per) | 0].setMatrixAt(i % per, m4);
      }
      rocks.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
      nucleus.rotation.set(time * 0.05, time * 0.08, 0);
      coma.time = time;
      coma.gain = 0.9 + 0.1 * Math.sin(time * 1.3);
    },
    dispose() { disposeGroup(group); },
  };
}
