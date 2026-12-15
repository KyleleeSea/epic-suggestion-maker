// Titan's Forge — HDR post pipeline: scene → bloom pyramid → anamorphic streak → final grade.
import * as THREE from 'three';

const FS_VERT = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const PREFILTER = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMap, vUv + uTexel*vec2(-0.5,-0.5)).rgb + texture2D(tMap, vUv + uTexel*vec2(0.5,-0.5)).rgb
         + texture2D(tMap, vUv + uTexel*vec2(-0.5,0.5)).rgb + texture2D(tMap, vUv + uTexel*vec2(0.5,0.5)).rgb;
  c *= 0.25;
  c = min(c, vec3(24.0));
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold*0.6;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0*knee);
  soft = soft*soft/(4.0*knee + 1e-4);
  float w = max(soft, br - uThreshold)/max(br, 1e-4);
  gl_FragColor = vec4(c*w, 1.0);
}`;

const DOWN = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMap, vUv).rgb*4.0;
  c += texture2D(tMap, vUv + uTexel*vec2(-1.0,-1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel*vec2(1.0,-1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel*vec2(-1.0,1.0)).rgb;
  c += texture2D(tMap, vUv + uTexel*vec2(1.0,1.0)).rgb;
  gl_FragColor = vec4(c/8.0, 1.0);
}`;

const UP = /* glsl */`
uniform sampler2D tMap; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uMix;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMap, vUv + uTexel*vec2(-2.0,0.0)).rgb + texture2D(tMap, vUv + uTexel*vec2(2.0,0.0)).rgb
         + texture2D(tMap, vUv + uTexel*vec2(0.0,-2.0)).rgb + texture2D(tMap, vUv + uTexel*vec2(0.0,2.0)).rgb;
  c += (texture2D(tMap, vUv + uTexel*vec2(-1.0,1.0)).rgb + texture2D(tMap, vUv + uTexel*vec2(1.0,1.0)).rgb
      + texture2D(tMap, vUv + uTexel*vec2(-1.0,-1.0)).rgb + texture2D(tMap, vUv + uTexel*vec2(1.0,-1.0)).rgb)*2.0;
  c /= 12.0;
  gl_FragColor = vec4(mix(texture2D(tAdd, vUv).rgb, c, uMix), 1.0);
}`;

const STREAK = /* glsl */`
uniform sampler2D tMap; uniform vec2 uTexel;
varying vec2 vUv;
void main(){
  vec3 c = vec3(0.0); float tw = 0.0;
  for (int i = -10; i <= 10; i++) {
    float fi = float(i);
    float w = exp(-fi*fi/34.0);
    vec3 s = texture2D(tMap, vUv + vec2(fi*uTexel.x*2.6, 0.0)).rgb;
    c += max(s - 0.55, 0.0)*w; tw += w;
  }
  gl_FragColor = vec4(c/tw, 1.0);
}`;

const FINAL = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tStreak;
uniform vec2 uRes; uniform float uTime;
uniform float uBloom; uniform float uHaze; uniform vec4 uHazeRect; uniform float uCA;
uniform vec3 uSun; uniform float uRays; uniform vec3 uRayCol;
uniform float uAnam; uniform float uSpeed; uniform float uWhite; uniform vec3 uWhiteCol;
uniform float uExposure; uniform float uFade; uniform float uVignette; uniform float uGrain;
uniform vec3 uLift; uniform vec3 uGain; uniform float uSat; uniform float uFlashOv;
varying vec2 vUv;
float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x + 0.03))/(x*(2.43*x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec2 uv = vUv;
  float asp = uRes.x/uRes.y;
  // heat haze, held off the engraving so the words stay crisp
  if (uHaze > 0.001) {
    vec2 hp = vec2(uv.x*asp*26.0, uv.y*18.0 - uTime*1.6);
    vec2 hz = vec2(vn(hp) - 0.5, vn(hp + 31.7) - 0.5);
    vec2 rd = max(uHazeRect.xy - uv, uv - uHazeRect.zw);
    float outside = smoothstep(0.0, 0.07, max(rd.x, rd.y));
    float mask = (0.35 + 0.65*smoothstep(0.75, 0.0, uv.y)) * outside;
    uv += hz * uHaze * mask * vec2(0.0035, 0.006);
  }
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  vec3 col;
  vec2 ca = c * (uCA * (0.4 + r2*2.2));
  if (uSpeed > 0.004) {
    col = vec3(0.0);
    float j = hash(gl_FragCoord.xy + uTime);
    for (int i = 0; i < 7; i++) {
      float k = 1.0 - uSpeed*0.13*(float(i) + j)/7.0*smoothstep(0.0, 0.5, sqrt(r2)*1.4);
      col += texture2D(tScene, 0.5 + c*k).rgb;
    }
    col /= 7.0;
  } else {
    col.r = texture2D(tScene, uv + ca).r;
    col.g = texture2D(tScene, uv).g;
    col.b = texture2D(tScene, uv - ca).b;
  }
  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * uBloom;
  // god rays from the scene's light source
  if (uRays > 0.004 && uSun.z > 0.0) {
    vec2 dir = (uSun.xy - uv);
    float j = hash(gl_FragCoord.xy*1.7 - uTime);
    vec3 acc = vec3(0.0); float wsum = 0.0;
    for (int i = 0; i < 14; i++) {
      float f = (float(i) + j)/14.0;
      float w = 1.0 - f*0.85;
      vec2 sp = uv + dir*f*0.92;
      vec2 ins = step(uHazeRect.xy, sp) * step(sp, uHazeRect.zw);
      acc += texture2D(tBloom, sp).rgb * w * (1.0 - ins.x*ins.y); wsum += w;
    }
    acc /= wsum;
    float fall = exp(-length(dir*vec2(asp, 1.0))*1.25);
    vec2 rdd = max(uHazeRect.xy - uv, uv - uHazeRect.zw);
    float outSlab = smoothstep(-0.03, 0.04, max(rdd.x, rdd.y));
    col += acc * uRayCol * uRays * (0.35 + fall) * uSun.z * (0.25 + 0.75*outSlab);
  }
  col += texture2D(tStreak, uv).rgb * vec3(0.55,0.72,1.0) * uAnam;
  col = mix(col, uWhiteCol, uWhite);
  col += vec3(0.75,0.85,1.0) * uFlashOv;
  col *= uExposure;
  col = aces(col);
  // grade
  float l = dot(col, vec3(0.2126,0.7152,0.0722));
  col = mix(vec3(l), col, uSat);
  col = col*uGain + uLift*(1.0 - col);
  col = mix(col, col*col*(3.0 - 2.0*col), 0.42);
  col = pow(max(col, 0.0), vec3(1.06));
  float vg = smoothstep(1.25, 0.25, length(c*vec2(mix(1.0, asp, 0.55), 1.0))*1.55);
  col *= mix(1.0, vg, uVignette);
  col *= uFade;
  col = pow(col, vec3(1.0/2.2));
  float g = hash(gl_FragCoord.xy + fract(uTime)*91.7) - 0.5;
  col += g * uGrain * (0.6 + 0.8*(1.0 - l));
  gl_FragColor = vec4(col, 1.0);
}`;

function fsMaterial(frag, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
}

export class Post {
  constructor(renderer, tier) {
    this.renderer = renderer;
    this.tier = tier;
    this.levels = tier.low ? 4 : 5;
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.tri = tri;
    this.quad = new THREE.Mesh(tri, null);
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.pre = fsMaterial(PREFILTER, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.0 } });
    this.down = fsMaterial(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.up = fsMaterial(UP, { tMap: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 1 } });
    this.streak = fsMaterial(STREAK, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.u = {
      tScene: { value: null }, tBloom: { value: null }, tStreak: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
      uBloom: { value: 0.55 }, uHaze: { value: 0.5 }, uHazeRect: { value: new THREE.Vector4(0.2, 0.2, 0.8, 0.8) }, uCA: { value: 0.0025 },
      uSun: { value: new THREE.Vector3(0.5, 0.5, 0) }, uRays: { value: 0.5 }, uRayCol: { value: new THREE.Color(1, 0.6, 0.3) },
      uAnam: { value: 0.35 }, uSpeed: { value: 0 }, uWhite: { value: 0 }, uWhiteCol: { value: new THREE.Color(0.05, 0.055, 0.07) },
      uExposure: { value: 1 }, uFade: { value: 1 }, uVignette: { value: 0.85 }, uGrain: { value: 0.035 },
      uLift: { value: new THREE.Color(0.012, 0.014, 0.022) }, uGain: { value: new THREE.Color(1.03, 1.0, 0.97) }, uSat: { value: 1.08 },
      uFlashOv: { value: 0 },
    };
    this.final = fsMaterial(FINAL, this.u);
    this.scene = null; this.rts = []; this.ups = []; this.streakRT = null;
    this.w = 0; this.h = 0;
  }

  _rt(w, h, opts = {}) {
    return new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      depthBuffer: false, stencilBuffer: false, ...opts,
    });
  }

  setSize(w, h) {
    w = Math.max(2, Math.floor(w)); h = Math.max(2, Math.floor(h));
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this._disposeTargets();
    this.sceneRT = this._rt(w, h, { depthBuffer: true, samples: this.tier.low ? 0 : 4 });
    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < this.levels; i++) {
      this.rts.push(this._rt(bw, bh));
      if (i < this.levels - 1) this.ups.push(this._rt(bw, bh));
      bw >>= 1; bh >>= 1;
    }
    const s = this.rts[Math.min(2, this.levels - 1)];
    this.streakRT = this._rt(s.width, s.height);
    this.u.uRes.value.set(w, h);
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  render(scene, camera) {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);
    // bloom pyramid
    this.pre.uniforms.tMap.value = this.sceneRT.texture;
    this.pre.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this._pass(this.pre, this.rts[0]);
    for (let i = 1; i < this.levels; i++) {
      const src = this.rts[i - 1];
      this.down.uniforms.tMap.value = src.texture;
      this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this._pass(this.down, this.rts[i]);
    }
    let cur = this.rts[this.levels - 1];
    for (let i = this.levels - 2; i >= 0; i--) {
      this.up.uniforms.tMap.value = cur.texture;
      this.up.uniforms.tAdd.value = this.rts[i].texture;
      this.up.uniforms.uTexel.value.set(0.5 / cur.width, 0.5 / cur.height);
      this.up.uniforms.uMix.value = 0.62;
      this._pass(this.up, this.ups[i]);
      cur = this.ups[i];
    }
    const sidx = Math.min(2, this.levels - 1);
    const ssrc = this.rts[sidx];
    this.streak.uniforms.tMap.value = ssrc.texture;
    this.streak.uniforms.uTexel.value.set(1 / ssrc.width, 1 / ssrc.height);
    this._pass(this.streak, this.streakRT);
    this.u.tScene.value = this.sceneRT.texture;
    this.u.tBloom.value = cur.texture;
    this.u.tStreak.value = this.streakRT.texture;
    this._pass(this.final, null);
  }

  _disposeTargets() {
    this.sceneRT?.dispose();
    this.rts.forEach((t) => t.dispose()); this.ups.forEach((t) => t.dispose());
    this.streakRT?.dispose();
    this.rts = []; this.ups = []; this.sceneRT = null; this.streakRT = null;
  }

  dispose() {
    this._disposeTargets();
    this.tri.dispose();
    [this.pre, this.down, this.up, this.streak, this.final].forEach((m) => m.dispose());
  }
}
