// HDR post pipeline: scene target -> dual-filter bloom -> anamorphic streak ->
// final grade (spectral radial blur / chromatic aberration, lens flare, filmic
// tonemap, split-tone, vignette, grain, sRGB encode).
import * as THREE from 'three';
import { FS_VERT } from './glsl.js';

const DOWN_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThresh;
uniform float uFirst;
varying vec2 vUv;
vec3 s(vec2 o) { return min(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(24.0)); }
void main() {
  vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
  vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
  vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
  vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  if (uFirst > 0.5) {
    float br = max(col.r, max(col.g, col.b));
    float knee = uThresh * 0.6;
    float soft = clamp(br - uThresh + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    col *= max(soft, br - uThresh) / max(br, 1e-4);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const UP_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uGain;
varying vec2 vUv;
void main() {
  vec2 t = uTexel;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += (texture2D(tSrc, vUv + vec2(t.x, 0)).rgb + texture2D(tSrc, vUv - vec2(t.x, 0)).rgb
      + texture2D(tSrc, vUv + vec2(0, t.y)).rgb + texture2D(tSrc, vUv - vec2(0, t.y)).rgb) * 2.0;
  c += texture2D(tSrc, vUv + t).rgb + texture2D(tSrc, vUv - t).rgb
     + texture2D(tSrc, vUv + vec2(t.x, -t.y)).rgb + texture2D(tSrc, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(c / 16.0 * uGain, 1.0);
}
`;

const STREAK_FRAG = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uStride;
uniform float uFirst;
varying vec2 vUv;
void main() {
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = -6; i <= 6; i++) {
    float fi = float(i);
    float w = exp(-fi * fi * 0.085);
    vec3 c = texture2D(tSrc, vUv + vec2(fi * uStride * uTexel.x, 0.0)).rgb;
    if (uFirst > 0.5) {
      float l = max(c.r, max(c.g, c.b));
      c *= smoothstep(0.35, 1.6, l);
    }
    acc += c * w; wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform sampler2D tStreak;
uniform vec2 uRes;
uniform float uTime;
uniform float uWarp;
uniform float uCA;
uniform float uGrain;
uniform float uVig;
uniform float uExposure;
uniform float uBloom;
uniform float uStreak;
uniform vec3 uFlash;
uniform vec3 uSun;       // xy: screen uv, z: intensity
uniform vec3 uSunCol;
uniform vec3 uLift;
uniform float uFade;
varying vec2 vUv;

float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

vec3 flare(vec2 uv) {
  float asp = uRes.x / uRes.y;
  vec2 p = (uv - 0.5) * vec2(asp, 1.0);
  vec2 s = (uSun.xy - 0.5) * vec2(asp, 1.0);
  vec2 d = p - s;
  float r = length(d);
  vec3 c = vec3(0.0);
  // soft halo
  c += uSunCol * 0.06 / (0.012 + r * r * 9.0);
  // starburst
  float ang = atan(d.y, d.x);
  float spikes = pow(abs(sin(ang * 3.0 + 0.4)), 28.0) + 0.6 * pow(abs(sin(ang * 5.0 + 1.3)), 40.0);
  c += uSunCol * spikes * 0.02 / (0.02 + r * 2.4);
  // anamorphic streak
  float st = exp(-abs(d.y) * 130.0) / (1.0 + abs(d.x) * 3.2);
  c += vec3(0.38, 0.62, 1.0) * st * 0.55;
  st = exp(-abs(d.y) * 26.0) / (1.0 + abs(d.x) * 6.0);
  c += vec3(0.30, 0.42, 1.0) * st * 0.08;
  // ghosts along the axis through the centre
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float k = -0.35 - fi * 0.42;
    vec2 g = p - s * k;
    float gr = length(g);
    float rad = 0.035 + fi * 0.028;
    float ring = smoothstep(rad, rad * 0.82, gr) * (0.35 + 0.65 * smoothstep(rad * 0.45, rad, gr));
    vec3 tint = fi < 0.5 ? vec3(0.5, 0.9, 1.0) : fi < 1.5 ? vec3(0.9, 0.5, 1.0) : fi < 2.5 ? vec3(0.4, 0.6, 1.0) : vec3(1.0, 0.8, 0.5);
    c += tint * ring * 0.022;
  }
  return c * uSun.z;
}

void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  float ca = uCA * (0.35 + r2 * 3.0) + uWarp * 0.012;
  vec3 col;
  col.r = texture2D(tScene, 0.5 + c * (1.0 - ca)).r;
  col.g = texture2D(tScene, vUv).g;
  col.b = texture2D(tScene, 0.5 + c * (1.0 + ca)).b;
  if (uWarp > 0.01) {
    // zoom blur streaking outward from the vanishing point
    vec3 acc = col; float ws = 1.0;
    float jit = h21(gl_FragCoord.xy + uTime * 60.0);
    for (int i = 1; i <= 7; i++) {
      float t = (float(i) + jit - 0.5) / 7.0;
      float w = 1.0 - t * 0.7;
      float sc = 1.0 - uWarp * 0.22 * t * (0.3 + r2 * 2.2);
      acc += texture2D(tScene, 0.5 + c * sc).rgb * w; ws += w;
    }
    col = mix(col, acc / ws, min(1.0, uWarp * 1.6));
  }
  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 streak = texture2D(tStreak, vUv).rgb;
  col += bloom * uBloom;
  col += streak * uStreak * vec3(0.45, 0.68, 1.0);
  if (uSun.z > 0.001) col += flare(vUv);
  col += uFlash * (0.22 + 0.78 * exp(-r2 * 7.0));
  col *= uExposure;

  col = aces(col);
  // split-tone grade: indigo shadows, warm highlights
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col += uLift * (1.0 - l) * (1.0 - l);
  col = mix(col, col * vec3(1.04, 1.0, 0.95), smoothstep(0.5, 1.0, l));
  col = mix(vec3(l), col, 1.08);
  // vignette
  float asp = uRes.x / uRes.y;
  vec2 vc = c * vec2(mix(1.0, asp, 0.35), 1.0);
  float v = smoothstep(0.28, 0.98, length(vc));
  col *= 1.0 - uVig * v;
  col *= uFade;
  col = clamp(col, 0.0, 1.0);
  // sRGB encode
  col = mix(col * 12.92, 1.055 * pow(col, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, col));
  // film grain + dither
  float g = h21(gl_FragCoord.xy + fract(uTime) * 311.7) - 0.5;
  col += g * (uGrain * (0.35 + 0.65 * (1.0 - l)) + 1.0 / 255.0);
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Post {
  constructor(renderer, { hdr, levels }) {
    this.renderer = renderer;
    this.hdr = hdr;
    this.levels = levels;
    this.type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mesh = new THREE.Mesh(this.geo, null);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);

    const mk = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({
      uniforms, vertexShader: FS_VERT, fragmentShader: frag, depthTest: false, depthWrite: false, ...extra,
    });
    this.down = mk(DOWN_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 1.0 }, uFirst: { value: 0 } });
    this.up = mk(UP_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, {
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true,
    });
    this.streak = mk(STREAK_FRAG, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uStride: { value: 1 }, uFirst: { value: 0 } });
    this.final = mk(FINAL_FRAG, {
      tScene: { value: null }, tBloom: { value: null }, tStreak: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uWarp: { value: 0 },
      uCA: { value: 0.0025 }, uGrain: { value: 0.035 }, uVig: { value: 0.55 }, uExposure: { value: 1 },
      uBloom: { value: 0.5 }, uStreak: { value: 0.5 }, uFlash: { value: new THREE.Vector3() },
      uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Vector3(1, 0.9, 0.75) },
      uLift: { value: new THREE.Vector3(0.004, 0.003, 0.013) }, uFade: { value: 1 },
    });
    this.u = this.final.uniforms;

    this.sceneRT = null;
    this.chain = [];
    this.streakA = null;
    this.streakB = null;
  }

  _rt(w, h, depth = false) {
    const rt = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
      type: this.type, format: THREE.RGBAFormat, depthBuffer: depth, stencilBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
    });
    rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    return rt;
  }

  setSize(w, h) {
    if (this.sceneRT && this.w === w && this.h === h) return;
    this.disposeTargets();
    this.w = w; this.h = h;
    this.sceneRT = this._rt(w, h, true);
    let cw = Math.max(2, Math.floor(w / 2)), ch = Math.max(2, Math.floor(h / 2));
    for (let i = 0; i < this.levels; i++) {
      this.chain.push(this._rt(cw, ch));
      cw = Math.max(2, Math.floor(cw / 2)); ch = Math.max(2, Math.floor(ch / 2));
    }
    const s = this.chain[Math.min(2, this.chain.length - 1)];
    this.streakA = this._rt(s.width, s.height);
    this.streakB = this._rt(s.width, s.height);
    this.u.uRes.value.set(w, h);
  }

  _pass(mat, target) {
    this.mesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  // Run any fullscreen material into a target (used for the volumetric FX pass).
  blit(mat, target, clear = true) {
    this.renderer.setRenderTarget(target);
    if (clear) this.renderer.clear(true, false, false);
    this.mesh.material = mat;
    this.renderer.render(this.scene, this.cam);
  }

  render(time) {
    const r = this.renderer;
    const ch = this.chain;
    // bright pass + downsample chain
    let src = this.sceneRT;
    for (let i = 0; i < ch.length; i++) {
      this.down.uniforms.tSrc.value = src.texture;
      this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this._pass(this.down, ch[i]);
      src = ch[i];
    }
    // anamorphic streak from a mid level (before the upsample pass mutates it)
    const sl = ch[Math.min(2, ch.length - 1)];
    const st = this.streak.uniforms;
    st.uTexel.value.set(1 / sl.width, 1 / sl.height);
    st.tSrc.value = sl.texture; st.uStride.value = 1.4; st.uFirst.value = 1; this._pass(this.streak, this.streakA);
    st.tSrc.value = this.streakA.texture; st.uStride.value = 4.2; st.uFirst.value = 0; this._pass(this.streak, this.streakB);
    st.tSrc.value = this.streakB.texture; st.uStride.value = 11.0; this._pass(this.streak, this.streakA);
    // upsample, accumulating additively into each larger level
    for (let i = ch.length - 2; i >= 0; i--) {
      this.up.uniforms.tSrc.value = ch[i + 1].texture;
      this.up.uniforms.uTexel.value.set(1 / ch[i + 1].width, 1 / ch[i + 1].height);
      this.up.uniforms.uGain.value = 1.0;
      this._pass(this.up, ch[i]);
    }
    this.u.tScene.value = this.sceneRT.texture;
    this.u.tBloom.value = ch[0].texture;
    this.u.tStreak.value = this.streakA.texture;
    this.u.uTime.value = time;
    this._pass(this.final, null);
    r.setRenderTarget(null);
  }

  // After a WebGL context loss the old targets are already gone: forget them
  // (disposing would ask the new context to delete the old context's objects).
  forgetTargets() {
    this.chain.length = 0;
    this.sceneRT = this.streakA = this.streakB = null;
  }

  disposeTargets() {
    if (this.sceneRT) this.sceneRT.dispose();
    this.chain.forEach((c) => c.dispose());
    this.chain.length = 0;
    if (this.streakA) this.streakA.dispose();
    if (this.streakB) this.streakB.dispose();
    this.sceneRT = this.streakA = this.streakB = null;
  }

  dispose() {
    this.disposeTargets();
    this.geo.dispose();
    this.down.dispose(); this.up.dispose(); this.streak.dispose(); this.final.dispose();
  }
}
