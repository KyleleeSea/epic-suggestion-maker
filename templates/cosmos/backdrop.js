// Always-present layers: procedural sky, far star field, foreground bokeh dust,
// hyperspace streak tunnel and the quad that composites the low-res volumetric pass.
// Also exports HeroStars (billboarded stars with diffraction spikes) used by set-pieces.
import * as THREE from 'three';
import { COMMON, SKY, RAY_VERT, DISC } from './glsl.js';

const TRI = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
};

export const ADD = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
};
export const PREMULT = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
};

/* ---------- hero stars: instanced billboards with spikes ---------- */
const HERO_VERT = /* glsl */ `
attribute vec3 aPos;
attribute vec4 aCol;   // rgb colour, a: size (world units)
attribute float aSeed;
uniform float uTime;
uniform float uGain;
uniform float uScale;
varying vec2 vP;
varying vec3 vCol;
varying float vSeed;
void main() {
  vP = position.xy;
  vSeed = aSeed;
  float tw = 0.86 + 0.14 * sin(uTime * (1.3 + aSeed * 2.7) + aSeed * 40.0);
  vCol = aCol.rgb * uGain * tw;
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  mv.xy += position.xy * aCol.a * uScale;
  gl_Position = projectionMatrix * mv;
}
`;
const HERO_FRAG = /* glsl */ `
varying vec2 vP;
varying vec3 vCol;
varying float vSeed;
uniform float uSpike;
void main() {
  float r = length(vP);
  float core = exp(-r * r * 900.0) * 6.0;
  float glow = 0.022 / (0.012 + r * r * 16.0) * smoothstep(1.0, 0.25, r);
  vec2 q = vP;
  float c = cos(0.35 + vSeed), s = sin(0.35 + vSeed);
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  float sp = exp(-abs(q.y) * 95.0) * smoothstep(1.0, 0.0, abs(q.x)) / (1.0 + abs(q.x) * 9.0);
  sp += exp(-abs(q.x) * 95.0) * smoothstep(1.0, 0.0, abs(q.y)) / (1.0 + abs(q.y) * 9.0);
  vec3 col = vCol * (core + glow + sp * uSpike);
  gl_FragColor = vec4(col, 0.0);
}
`;

export class HeroStars {
  // list: [{ pos: [x,y,z], color: [r,g,b], size, seed? }]
  constructor(list, { depthTest = true, spike = 0.9 } = {}) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const n = list.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), seed = new Float32Array(n);
    list.forEach((s, i) => {
      pos.set(s.pos, i * 3);
      col.set([s.color[0], s.color[1], s.color[2], s.size], i * 4);
      seed[i] = s.seed ?? Math.random();
    });
    this.posAttr = new THREE.InstancedBufferAttribute(pos, 3);
    this.colAttr = new THREE.InstancedBufferAttribute(col, 4);
    g.setAttribute('aPos', this.posAttr);
    g.setAttribute('aCol', this.colAttr);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
    g.instanceCount = n;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uGain: { value: 1 }, uScale: { value: 1 }, uSpike: { value: spike } },
      vertexShader: HERO_VERT, fragmentShader: HERO_FRAG, ...ADD, depthTest,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  set time(t) { this.material.uniforms.uTime.value = t; }
  set gain(v) { this.material.uniforms.uGain.value = v; }
  set scale(v) { this.material.uniforms.uScale.value = v; }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); }
}

/* ---------- backdrop ---------- */
export class Backdrop {
  constructor(env) {
    this.env = env;
    const { camera, noise, mobile } = env;
    this.group = new THREE.Group();

    // Shared sky uniforms (same objects are handed to any shader that needs the sky).
    this.skyU = {
      uNoise: { value: noise },
      uSkyA: { value: new THREE.Vector3(0.05, 0.02, 0.12) },
      uSkyB: { value: new THREE.Vector3(0.0, 0.05, 0.08) },
      uSkyC: { value: new THREE.Vector3(0.05, 0.04, 0.07) },
      uSkyBase: { value: new THREE.Vector3(0.004, 0.003, 0.012) },
      uBandN: { value: new THREE.Vector3(0.25, 0.9, 0.35).normalize() },
      uSkyGain: { value: 1 },
    };
    this.camU = {
      uInvProj: { value: camera.projectionMatrixInverse },
      uCamWorld: { value: camera.matrixWorld },
    };

    // --- sky
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: { ...this.skyU, ...this.camU },
      vertexShader: RAY_VERT,
      fragmentShader: COMMON + SKY + /* glsl */ `
        varying vec3 vDir;
        void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0); }`,
      transparent: true, blending: THREE.NoBlending, depthTest: true, depthWrite: false,
    });
    this.sky = new THREE.Mesh(TRI(), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.group.add(this.sky);

    // --- far stars
    const N = mobile ? 14000 : 32000;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 4);
    const bn = this.skyU.uBandN.value;
    const tints = [[0.72, 0.82, 1.0], [1.0, 1.0, 1.0], [1.0, 0.93, 0.78], [0.8, 0.72, 1.0], [0.62, 0.95, 1.0], [1.0, 0.72, 0.86]];
    for (let i = 0; i < N; i++) {
      let x, y, z, d;
      for (;;) {
        const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        x = s * Math.cos(a); y = u; z = s * Math.sin(a);
        d = x * bn.x + y * bn.y + z * bn.z;
        if (Math.random() < 0.3 + 0.7 * Math.exp(-d * d * 7)) break;
      }
      pos[i * 3] = x * 800; pos[i * 3 + 1] = y * 800; pos[i * 3 + 2] = z * 800;
      const t = tints[(Math.random() * Math.random() * tints.length) | 0];
      const m = Math.pow(Math.random(), 7.0);
      col[i * 4] = t[0]; col[i * 4 + 1] = t[1]; col[i * 4 + 2] = t[2]; col[i * 4 + 3] = m;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sg.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uGain: { value: 1 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        attribute vec4 aCol;
        uniform float uTime, uDpr, uGain;
        uniform vec3 uCam;
        varying vec3 vCol;
        varying float vBig;
        void main() {
          float m = aCol.a;
          float seed = fract(position.x * 12.9898 + position.y * 78.233 + position.z * 37.719);
          float tw = 0.75 + 0.25 * sin(uTime * (0.8 + seed * 3.0) + seed * 60.0);
          float size = (1.15 + m * 7.5) * uDpr;
          vBig = smoothstep(3.0, 7.0, size / uDpr);
          vCol = aCol.rgb * (0.22 + m * 4.2) * tw * uGain * min(1.0, size * size * 0.5 / (uDpr * uDpr) + 0.25);
          gl_Position = projectionMatrix * viewMatrix * vec4(position + uCam, 1.0);
          gl_PointSize = max(size, 1.3);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vBig;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length(p) * 2.0;
          float a = exp(-r * r * 5.5);
          float sp = (exp(-abs(p.y) * 30.0) + exp(-abs(p.x) * 30.0)) * smoothstep(1.0, 0.0, r) * 0.35 * vBig;
          gl_FragColor = vec4(vCol * (a + sp), 0.0);
        }`,
      ...ADD, depthTest: true,
    });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -90;
    this.group.add(this.stars);

    // --- composite of the low-res volumetric / lensing pass
    this.fxMat = new THREE.ShaderMaterial({
      uniforms: { tFx: { value: null }, uGain: { value: 1 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tFx; uniform float uGain; varying vec2 vUv;
        void main() { vec4 c = texture2D(tFx, vUv); gl_FragColor = vec4(c.rgb * uGain, c.a); }`,
      ...PREMULT, depthTest: false,
    });
    this.fxQuad = new THREE.Mesh(TRI(), this.fxMat);
    this.fxQuad.frustumCulled = false;
    this.fxQuad.renderOrder = -80;
    this.fxQuad.visible = false;
    this.group.add(this.fxQuad);

    // --- foreground bokeh dust (wraps around the camera so it never runs out)
    const DN = mobile ? 140 : 300;
    const dp = new Float32Array(DN * 3), ds = new Float32Array(DN * 2);
    for (let i = 0; i < DN; i++) {
      dp[i * 3] = Math.random() * 40; dp[i * 3 + 1] = Math.random() * 40; dp[i * 3 + 2] = Math.random() * 40;
      ds[i * 2] = Math.random(); ds[i * 2 + 1] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(ds, 2));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uPx: { value: 500 }, uGain: { value: 1 }, uCam: { value: new THREE.Vector3() },
        uTint: { value: new THREE.Vector3(0.6, 0.7, 1.0) },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime, uPx, uGain;
        uniform vec3 uCam, uTint;
        varying vec4 vCol;
        void main() {
          vec3 drift = vec3(sin(uTime * 0.05 + aSeed.x * 6.0), uTime * 0.06, cos(uTime * 0.04 + aSeed.y * 6.0)) * 1.2;
          vec3 p = mod(position + drift - uCam, 40.0) - 20.0;
          vec4 mv = viewMatrix * vec4(p + uCam, 1.0);
          float dist = -mv.z;
          float size = (0.03 + aSeed.x * 0.09) * uPx / max(dist, 0.3);
          float fade = smoothstep(0.6, 2.5, dist) * smoothstep(20.0, 9.0, length(p));
          float tw = 0.6 + 0.4 * sin(uTime * (0.5 + aSeed.y) + aSeed.x * 30.0);
          vCol = vec4(uTint * mix(0.6, 1.4, aSeed.y) * fade * tw * uGain * 0.05 * min(1.0, 180.0 / (size * size)), 0.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(size, 1.0, 90.0);
        }`,
      fragmentShader: DISC + /* glsl */ `
        varying vec4 vCol;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, 0.82, d) * (0.55 + 0.45 * smoothstep(0.4, 0.95, d));
          gl_FragColor = vec4(vCol.rgb * a, 0.0);
        }`,
      ...ADD, depthTest: false,
    });
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 40;
    this.group.add(this.dust);

    // --- hyperspace streaks (camera space tunnel)
    const WN = mobile ? 700 : 1500;
    const wg = new THREE.InstancedBufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    wg.setIndex([0, 1, 2, 0, 2, 3]);
    const ws = new Float32Array(WN * 4);
    for (let i = 0; i < WN * 4; i++) ws[i] = Math.random();
    wg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(ws, 4));
    wg.instanceCount = WN;
    this.warpMat = new THREE.ShaderMaterial({
      uniforms: { uWarp: { value: 0 }, uTravel: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uWarp, uTravel;
        varying vec3 vCol;
        varying vec2 vQ;
        void main() {
          const float L = 90.0;
          float a = aSeed.x * 6.2831853;
          float rad = 1.2 + pow(aSeed.y, 0.7) * 15.0;
          float z = -mod(aSeed.z * L - uTravel * (0.55 + aSeed.w * 0.9), L);
          float len = uWarp * uWarp * (5.0 + aSeed.w * 30.0) + 0.02;
          vec2 dir = vec2(cos(a), sin(a));
          vec2 tang = vec2(-dir.y, dir.x);
          float w = (0.012 + aSeed.w * 0.03) * (0.5 + rad * 0.09);
          vec3 p = vec3(dir * rad + tang * position.x * w, z - position.y * len);
          float fade = smoothstep(0.0, 6.0, -z) * smoothstep(L, L * 0.55, -z);
          vec3 c = mix(vec3(0.55, 0.7, 1.0), vec3(0.95, 0.55, 1.0), step(0.72, aSeed.x));
          c = mix(c, vec3(0.45, 1.0, 0.95), step(0.86, aSeed.y));
          c = mix(c, vec3(1.0, 0.95, 0.85), step(0.9, aSeed.w));
          vCol = c * fade * uWarp * (0.5 + aSeed.w * 1.6);
          vQ = position.xy;
          gl_Position = projectionMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying vec2 vQ;
        void main() {
          float a = (1.0 - abs(vQ.x) * 2.0) * smoothstep(1.0, 0.0, vQ.y) * smoothstep(0.0, 0.04, vQ.y);
          gl_FragColor = vec4(vCol * a, 0.0);
        }`,
      ...ADD, depthTest: false, side: THREE.DoubleSide,
    });
    this.warp = new THREE.Mesh(wg, this.warpMat);
    this.warp.frustumCulled = false;
    this.warp.renderOrder = 50;
    this.warp.visible = false;
    camera.add(this.warp);
    this.travel = 0;
  }

  update(dt, time, warp, dpr, pxScale) {
    const cam = this.env.camera;
    this.starMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uDpr.value = dpr;
    this.starMat.uniforms.uCam.value.copy(cam.position);
    this.dustMat.uniforms.uTime.value = time;
    this.dustMat.uniforms.uPx.value = pxScale;
    this.dustMat.uniforms.uCam.value.copy(cam.position);
    this.travel += dt * (6 + warp * 190);
    this.warpMat.uniforms.uTravel.value = this.travel;
    this.warpMat.uniforms.uWarp.value = warp;
    this.warp.visible = warp > 0.004;
  }

  dispose() {
    this.env.camera.remove(this.warp);
    [this.sky, this.stars, this.fxQuad, this.dust, this.warp].forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
  }
}
