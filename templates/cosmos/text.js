// The hero text. One high-resolution 2D canvas (so any script and emoji render)
// feeds two things: a crisp luminous glyph layer, and tens of thousands of star
// particles that swarm into the letters, shimmer, flee the pointer and explode.
import * as THREE from 'three';
import { COMMON } from './glsl.js';
import { ADD, PREMULT } from './backdrop.js';

export const FONT_FAMILY = 'Josefin Sans';
const FONT_STACK = `"${FONT_FAMILY}", "Avenir Next", "Futura", "Century Gothic", "Trebuchet MS", system-ui, -apple-system, "Segoe UI", "Noto Sans", "Hiragino Sans", "Noto Sans CJK JP", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

const CJK = /[⺀-鿿가-힯豈-﫿぀-ヿ＀-￯฀-๿]/;
const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const PLAIN = /^[ -ɏ‐-‧‰-⁞]*$/;
const NO_START = /^[、。，．！？!?,.:;）)\]」』】〉》”’…ー]/;

const segmenter = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
function graphemes(str) {
  if (segmenter) return Array.from(segmenter.segment(str), (s) => s.segment);
  return Array.from(str);
}

function toUnits(text) {
  const out = [];
  const words = text.split(' ').filter(Boolean);
  words.forEach((w, wi) => {
    if (CJK.test(w)) {
      graphemes(w).forEach((g, gi) => out.push({ s: g, glue: gi === 0 && wi > 0 ? ' ' : '', cjk: gi > 0 }));
    } else {
      out.push({ s: w, glue: wi > 0 ? ' ' : '', cjk: false });
    }
  });
  return out;
}

function wrap(ctx, units, maxW) {
  const lines = [];
  lines.broken = false;
  let line = '';
  for (const u of units) {
    const cand = line ? line + u.glue + u.s : u.s;
    if (!line || ctx.measureText(cand).width <= maxW || (u.cjk && NO_START.test(u.s))) {
      line = cand;
    } else {
      lines.push(line);
      line = u.s;
    }
    if (ctx.measureText(line).width > maxW) {
      const gs = graphemes(line);
      if (gs.length > 1) {
        if (!u.cjk && !CJK.test(line)) lines.broken = true;
        let cur = '';
        for (const g of gs) {
          if (cur && ctx.measureText(cur + g).width > maxW) { lines.push(cur); cur = g; } else cur += g;
        }
        line = cur;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

/* ---------- pointer wake field (tiny CPU spring grid) ---------- */
class WakeField {
  constructor() {
    this.gw = 48; this.gh = 24;
    this._alloc();
    this.tex = new THREE.DataTexture(this.data, this.gw, this.gh, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    this.active = false;
    this.aspect = 2;
  }
  _alloc() {
    const n = this.gw * this.gh;
    this.dx = new Float32Array(n); this.dy = new Float32Array(n);
    this.vx = new Float32Array(n); this.vy = new Float32Array(n);
    this.data = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { this.data[i * 4] = 128; this.data[i * 4 + 1] = 128; this.data[i * 4 + 3] = 255; }
  }
  // u,v in [0,1] plane uv; du,dv movement since last call (uv units); presence 0..1
  push(u, v, du, dv, dt, presence) {
    const asp = this.aspect;
    const R = 0.2;                         // in plane heights
    const speed = Math.min(Math.hypot(du * asp, dv) / Math.max(dt, 1e-3), 6);
    const gain = speed * 1.6 + presence * 0.35;
    if (gain < 0.01) return;
    const mlen = Math.hypot(du * asp, dv) || 1;
    const mx = (du * asp) / mlen, my = dv / mlen;
    const x0 = Math.max(0, Math.floor((u - R * 2.2 / asp) * this.gw)), x1 = Math.min(this.gw - 1, Math.ceil((u + R * 2.2 / asp) * this.gw));
    const y0 = Math.max(0, Math.floor((v - R * 2.2) * this.gh)), y1 = Math.min(this.gh - 1, Math.ceil((v + R * 2.2) * this.gh));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const cx = ((x + 0.5) / this.gw - u) * asp, cy = (y + 0.5) / this.gh - v;
      const d2 = cx * cx + cy * cy;
      const w = Math.exp(-d2 / (R * R));
      if (w < 0.01) continue;
      const d = Math.sqrt(d2) + 1e-4;
      const i = y * this.gw + x;
      this.vx[i] += ((cx / d) * 1.0 + mx * 0.7 * Math.min(1, speed)) * w * gain * dt * 26;
      this.vy[i] += ((cy / d) * 1.0 + my * 0.7 * Math.min(1, speed)) * w * gain * dt * 26;
    }
    this.active = true;
  }
  update(dtIn) {
    if (!this.active) return;
    const steps = dtIn > 0.03 ? Math.ceil(dtIn / 0.03) : 1;
    const dt = dtIn / steps;
    for (let s = 1; s < steps; s++) this._step(dt, false);
    this._step(dt, true);
  }
  _step(dt, write) {
    const n = this.gw * this.gh, k = 20, c = 3.6;
    let energy = 0;
    const { dx, dy, vx, vy, data } = this;
    for (let i = 0; i < n; i++) {
      vx[i] += (-k * dx[i] - c * vx[i]) * dt; vy[i] += (-k * dy[i] - c * vy[i]) * dt;
      dx[i] += vx[i] * dt; dy[i] += vy[i] * dt;
      let m = Math.hypot(dx[i], dy[i]);
      if (m > 1) { dx[i] /= m; dy[i] /= m; m = 1; }
      energy += m + Math.abs(vx[i]) + Math.abs(vy[i]);
      if (!write) continue;
      data[i * 4] = 128 + Math.round(dx[i] * 127);
      data[i * 4 + 1] = 128 + Math.round(dy[i] * 127);
      data[i * 4 + 2] = Math.round(Math.min(1, m * 1.4) * 255);
    }
    if (!write) return;
    this.tex.needsUpdate = true;
    if (energy < 0.02) {
      this.active = false;
      dx.fill(0); dy.fill(0); vx.fill(0); vy.fill(0);
      for (let i = 0; i < n; i++) { data[i * 4] = 128; data[i * 4 + 1] = 128; data[i * 4 + 2] = 0; }
    }
  }
  dispose() { this.tex.dispose(); }
}

/* ---------- shaders ---------- */
const SOLID_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const SOLID_FRAG = COMMON + /* glsl */ `
uniform sampler2D uTex;
uniform sampler2D uField;
uniform float uReveal, uTime, uFieldAmp, uShadow, uGain, uGlow;
uniform vec2 uPlane;
uniform vec3 uGlowCol;
varying vec2 vUv;
void main() {
  vec4 f = texture2D(uField, vUv);
  vec2 disp = (f.rg * 255.0 - 128.0) / 127.0;
  float en = f.b;
  vec2 uv = vUv - disp * uFieldAmp / uPlane * 0.55;
  vec4 t = texture2D(uTex, uv, -0.7);
  float g1 = textureLod(uTex, uv, 2.5).a;
  float g2 = textureLod(uTex, uv, 4.0).a;
  float g3 = textureLod(uTex, uv, 5.4).a;
  float n = texture(uNoise, vec3(vUv * uPlane * 0.3, uTime * 0.02)).r;
  float sweep = vUv.x * 0.45 + n * 0.55;
  float rev = smoothstep(sweep - 0.12, sweep + 0.12, uReveal * 1.26 - 0.13);
  float front = rev * (1.0 - rev) * 4.0;
  float melt = 1.0 - sat(en * 1.25);
  float a = t.a * rev * melt;
  float glint = exp(-pow((vUv.x + vUv.y * 0.3 - fract(uTime * 0.07) * 2.4 + 0.6) * 6.0, 2.0));
  vec3 tint = mix(vec3(1.0, 0.91, 0.76), vec3(0.94, 0.96, 1.0), smoothstep(0.25, 0.8, vUv.y + (n - 0.5) * 0.3));
  vec3 core = t.rgb * rev * melt * tint * (uGain + glint * 0.55 + front * 2.5);
  float halo = g1 * 0.34 + g2 * 0.24 + g3 * 0.2;
  vec3 glow = uGlowCol * halo * rev * uGlow * (0.85 + 0.15 * sin(uTime * 0.8)) * (1.0 - 0.75 * a);
  float shadow = uShadow * smoothstep(0.0, 0.42, g3 * 0.55 + g2 * 0.45) * rev;
  gl_FragColor = vec4(core + glow, max(a, shadow));
}
`;

const PT_VERT = COMMON + /* glsl */ `
attribute vec3 aPrev;
attribute vec4 aRand;
attribute vec3 aColor;
uniform float uForm, uExplode, uMorph, uTime, uDpr, uSwirl, uSourceR, uBlast, uSettle, uFieldAmp, uRefDist, uCharge;
uniform vec3 uSource;
uniform vec2 uPlane;
uniform sampler2D uField;
varying vec3 vCol;
void main() {
  float mk = smoothstep(0.0, 1.0, clamp(uMorph * 1.5 - aRand.x * 0.5, 0.0, 1.0));
  vec3 tgt = mix(aPrev, position, mk);
  tgt.z += sin(mk * PI) * (aRand.w - 0.3) * uPlane.y * 0.14;

  float e = clamp((uForm - aRand.y * 0.5) / 0.5, 0.0, 1.0);
  float k = 1.0 - pow(1.0 - e, 3.0);
  vec3 rnd = normalize(aRand.xyz * 2.0 - 1.0 + 1e-3);
  vec3 start = uSource + rnd * uSourceR * (0.12 + 0.88 * aRand.w);
  vec3 p = mix(start, tgt, k);
  vec3 axis = normalize(tgt - start + vec3(1e-3));
  vec3 side = normalize(cross(axis, vec3(0.31, 0.93, 0.2)));
  vec3 up2 = cross(axis, side);
  float ang = (1.0 - k) * (5.0 + aRand.z * 9.0) + aRand.x * 6.2832;
  float rad = sin(k * PI) * (0.3 + aRand.w) * uSwirl;
  p += (side * cos(ang) + up2 * sin(ang)) * rad;

  // pointer wake
  vec4 f = texture2D(uField, tgt.xy / uPlane + 0.5);
  vec2 disp = (f.rg * 255.0 - 128.0) / 127.0;
  float en = f.b;
  p.xy += disp * uFieldAmp * (0.45 + 1.5 * aRand.z) * k;
  p.z += en * (aRand.w - 0.3) * uFieldAmp * 1.6 * k;
  p.xy += vec2(sin(uTime * 5.0 + aRand.x * 50.0), cos(uTime * 4.3 + aRand.y * 50.0)) * en * uFieldAmp * 0.3 * k;

  // living shimmer + charge suction (begin gate)
  p.xy += vec2(sin(uTime * 0.9 + aRand.x * 40.0), cos(uTime * 1.1 + aRand.z * 40.0)) * uPlane.y * 0.0014 * k;
  p = mix(p, uSource, uCharge * aRand.w * 0.22 * k);
  p.xy += (aRand.xy - 0.5) * uCharge * uPlane.y * 0.03 * sin(uTime * 40.0 + aRand.z * 30.0);

  // detonation
  float ee = clamp(uExplode * 1.35 - aRand.y * 0.35, 0.0, 1.0);
  float eo = 1.0 - pow(1.0 - ee, 2.4);
  vec3 dir = normalize(vec3(tgt.xy / uPlane.y * 1.6, 0.0) + (aRand.xyz - 0.5) * 1.3 + vec3(0.0, 0.0, 0.6));
  p += dir * eo * uBlast * (0.2 + aRand.w * 1.5);
  p += (texture(uNoise, tgt * 0.06 + vec3(uTime * 0.03)).rgb - 0.5) * eo * uBlast * 0.6;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float dist = max(-mv.z, 0.05);
  float flight = sat(1.0 - k + eo + en * 0.9 * k);
  float size = uDpr * mix(1.55, 3.3, flight) * (0.55 + 0.9 * aRand.w) * (uRefDist / dist);
  float cl = clamp(size, 1.0, 56.0 * uDpr);
  float tw = 0.55 + 0.45 * sin(uTime * (1.5 + 4.0 * aRand.x) + aRand.z * 50.0);
  float bright = mix(uSettle, 1.35, flight) * tw * (1.0 + uCharge);
  bright *= min(1.0, 3.5 * uDpr / cl);
  float fade = smoothstep(0.0, 0.1, e) * (1.0 - smoothstep(0.5, 1.0, ee));
  vCol = aColor * bright * fade;
  gl_PointSize = cl;
  gl_Position = projectionMatrix * mv;
}
`;
const PT_FRAG = /* glsl */ `
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.1, d);
  gl_FragColor = vec4(vCol * a * a, 0.0);
}
`;

export class TextSystem {
  constructor(env) {
    this.env = env;
    const mobile = env.mobile;
    this.N = mobile ? 26000 : 64000;
    this.maxCanvas = mobile ? 1400 : 2300;
    this.group = new THREE.Group();
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.sample = document.createElement('canvas');
    this.sctx = this.sample.getContext('2d', { willReadFrequently: true });
    this.texture = this._makeTexture();
    this.field = new WakeField();

    this.box = { worldW: 10, worldH: 4, pxW: 1000, pxH: 400 };
    this.plane = new THREE.Vector2(10, 4);
    this.text = ''; this.sig = ''; this.style = {};
    this.key = '';

    this.solidMat = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: env.noise }, uTex: { value: this.texture }, uField: { value: this.field.tex },
        uReveal: { value: 0 }, uTime: { value: 0 }, uFieldAmp: { value: 1 }, uShadow: { value: 0.6 },
        uGain: { value: 1.25 }, uGlow: { value: 1 }, uPlane: { value: this.plane },
        uGlowCol: { value: new THREE.Vector3(0.55, 0.42, 1.0) },
      },
      vertexShader: SOLID_VERT, fragmentShader: SOLID_FRAG, ...PREMULT, depthTest: false,
    });
    this.solid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.solidMat);
    this.solid.renderOrder = 100;
    this.solid.frustumCulled = false;
    this.group.add(this.solid);

    const N = this.N;
    const geo = new THREE.BufferGeometry();
    this.aTarget = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    this.aPrev = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    this.aColor = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    const rand = new Float32Array(N * 4);
    for (let i = 0; i < rand.length; i++) rand[i] = Math.random();
    this.aTarget.setUsage(THREE.DynamicDrawUsage); this.aPrev.setUsage(THREE.DynamicDrawUsage); this.aColor.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aTarget);
    geo.setAttribute('aPrev', this.aPrev);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    this.ptMat = new THREE.ShaderMaterial({
      uniforms: {
        uNoise: { value: env.noise }, uField: { value: this.field.tex },
        uForm: { value: 0 }, uExplode: { value: 0 }, uMorph: { value: 1 }, uTime: { value: 0 }, uDpr: { value: 1 },
        uSwirl: { value: 1.2 }, uSourceR: { value: 8 }, uBlast: { value: 12 }, uSettle: { value: 0.3 },
        uFieldAmp: { value: 1 }, uRefDist: { value: 10 }, uCharge: { value: 0 },
        uSource: { value: new THREE.Vector3(0, 0, -30) }, uPlane: { value: this.plane },
      },
      vertexShader: PT_VERT, fragmentShader: PT_FRAG, ...ADD, depthTest: false,
    });
    this.points = new THREE.Points(geo, this.ptMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 101;
    this.points.visible = false;
    this.group.add(this.points);

    this.formT = 0; this.formDur = 1.7; this.forming = false; this.landed = false;
    this.explodeT = 0; this.explodeDur = 1.0; this.exploding = false;
    this.reveal = 0; this.revealTarget = 0; this.revealRate = 2.2;
    this.morph = 1;
    this.shown = false;
    this.onLand = null;
    this.ptr = { u: 0.5, v: 0.5, pu: 0.5, pv: 0.5, presence: 0, has: false };
  }

  _makeTexture() {
    const t = new THREE.CanvasTexture(this.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.premultiplyAlpha = true;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    return t;
  }

  // After a WebGL context loss: start a fresh texture object (the old GPU copy is gone).
  renewTexture() {
    this.texture = this._makeTexture();
    this.solidMat.uniforms.uTex.value = this.texture;
    this.texture.needsUpdate = true;
  }

  // Box in world units (at the text plane) and device pixels on screen.
  configure(box) {
    const b = this.box;
    const changed = Math.abs(b.worldW - box.worldW) > 1e-4 || Math.abs(b.worldH - box.worldH) > 1e-4
      || Math.abs(b.pxW - box.pxW) > 1 || Math.abs(b.pxH - box.pxH) > 1;
    this.box = { ...box };
    if (changed && this.text) this._render(true);
  }

  setText(text, sig = '', style = {}, instant = false) {
    const key = text + '\u0001' + sig + '\u0001' + JSON.stringify(style);
    if (key === this.key) return;
    this.key = key; this.text = text; this.sig = sig; this.style = style;
    this._render(instant || !this.shown);
    if (this.shown && !instant) { this.reveal = Math.min(this.reveal, 0.25); this.revealRate = 3.2; }
  }

  refresh() { if (this.text) this._render(true); }   // e.g. once the web font has arrived

  _render(instant) {
    const { pxW, pxH, worldW, worldH } = this.box;
    const pad = Math.round(Math.min(pxH * 0.22, pxW * 0.08));
    let cw = pxW + pad * 2, ch = pxH + pad * 2;
    const s = Math.min(1, this.maxCanvas / Math.max(cw, ch));
    const W = Math.max(64, Math.round(cw * s)), H = Math.max(32, Math.round(ch * s));
    const bw = pxW * s, bh = pxH * s;
    const resized = this.canvas.width !== W || this.canvas.height !== H;
    if (resized) { this.canvas.width = W; this.canvas.height = H; this.texture.dispose(); }
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    const text = this.text, sig = this.sig;
    const weight = this.style.weight || 600;
    const plain = PLAIN.test(text);
    const spacing = plain ? (this.style.spacing ?? 0.035) : 0;
    const canSpace = 'letterSpacing' in ctx;
    const lh = plain ? 1.16 : 1.3;
    const setFont = (fs, w = weight, italic = false) => {
      ctx.font = `${italic ? 'italic ' : ''}${w} ${fs}px ${FONT_STACK}`;
      if (canSpace) ctx.letterSpacing = `${(spacing * fs).toFixed(2)}px`;
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.direction = RTL.test(text) ? 'rtl' : 'ltr';

    const sigFrac = sig ? 0.24 : 0;
    const availH = bh * (1 - sigFrac);
    const units = toUnits(text);
    const maxFs = Math.min(bh * (this.style.maxFrac || 0.46), bw * (this.style.maxW || 0.3));
    const minFs = Math.max(8, bh * 0.035);
    const tryFs = (fs, allowBreak) => {
      setFont(fs);
      const lines = wrap(ctx, units, bw);
      let mw = 0;
      for (const l of lines) mw = Math.max(mw, ctx.measureText(l).width);
      return { fs, lines, mw, ok: lines.length * fs * lh <= availH && mw <= bw * 1.001 && (allowBreak || !lines.broken) };
    };
    // largest size that fits without splitting a word; only split words as a last resort
    let best = null;
    for (const allowBreak of [false, true]) {
      best = tryFs(maxFs, allowBreak);
      if (best.ok) break;
      let lo = minFs, hi = maxFs;
      best = null;
      for (let i = 0; i < 11; i++) {
        const mid = (lo + hi) / 2;
        const r = tryFs(mid, allowBreak);
        if (r.ok) { best = r; lo = mid; } else hi = mid;
      }
      if (best) break;
    }
    if (!best) best = tryFs(minFs, true);
    let { fs, lines } = best;
    setFont(fs);
    if (lines.length > 1) {
      // balance: narrowest width that keeps the same number of lines
      let lo = best.mw * 0.45, hi = bw;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        const l2 = wrap(ctx, units, mid);
        let fits = l2.length <= lines.length && (!l2.broken || lines.broken);
        if (fits) for (const l of l2) if (ctx.measureText(l).width > bw) fits = false;
        if (fits) { hi = mid; lines = l2; } else lo = mid;
      }
    }
    // if even the minimum size overflows (pathological input), scale to fit
    let mw = 0;
    for (const l of lines) mw = Math.max(mw, ctx.measureText(l).width);
    let scale = Math.min(1, bw / Math.max(mw, 1), availH / (lines.length * fs * lh));
    if (scale < 1) { fs *= scale; setFont(fs); }

    const m = ctx.measureText('H');
    const capH = m.actualBoundingBoxAscent || fs * 0.7;
    let sigFs = 0, sigText = '';
    if (sig) {
      sigText = '— ' + sig;
      sigFs = Math.max(minFs * 0.9, Math.min(fs * 0.5, bh * sigFrac * 0.55));
      setFont(sigFs, 400, true);
      const sw = ctx.measureText(sigText).width;
      if (sw > bw) sigFs *= bw / sw;
    }
    const blockH = lines.length * fs * lh + (sig ? sigFs * 1.9 : 0);
    let y = (H - blockH) / 2;
    setFont(fs);
    ctx.fillStyle = '#ffffff';
    const cx = W / 2 + (canSpace ? spacing * fs * 0.5 : 0);
    for (const l of lines) {
      ctx.fillText(l, cx, y + fs * lh * 0.5 + capH * 0.5);
      y += fs * lh;
    }
    if (sig) {
      setFont(sigFs, 400, true);
      if (canSpace) ctx.letterSpacing = `${(sigFs * 0.06).toFixed(2)}px`;
      ctx.direction = RTL.test(sigText) ? 'rtl' : 'ltr';
      ctx.fillStyle = '#ffdf9e';
      ctx.fillText(sigText, W / 2, y + sigFs * 1.25);
    }
    this.texture.needsUpdate = true;
    this.layout = { fontPx: fs / s, lines: lines.length, broken: !!lines.broken, squeezed: scale < 1, ink: null };

    // plane covers box + padding
    const pw = worldW * (W / bw), ph = worldH * (H / bh);
    this.plane.set(pw, ph);
    this.solid.scale.set(pw, ph, 1);
    this.field.aspect = pw / ph;
    const amp = ph * 0.16;
    this.solidMat.uniforms.uFieldAmp.value = amp;
    this.ptMat.uniforms.uFieldAmp.value = amp;

    this._sample(W, H, instant);
  }

  _sample(W, H, instant) {
    const SW = Math.min(this.env.mobile ? 420 : 640, W), SH = Math.max(8, Math.round(SW * H / W));
    if (this.sample.width !== SW || this.sample.height !== SH) { this.sample.width = SW; this.sample.height = SH; }
    const sctx = this.sctx;
    sctx.clearRect(0, 0, SW, SH);
    sctx.drawImage(this.canvas, 0, 0, SW, SH);
    const img = sctx.getImageData(0, 0, SW, SH).data;
    const cand = [];
    let minX = SW, maxX = 0, minY = SH, maxY = 0;
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      if (img[(y * SW + x) * 4 + 3] > 70) {
        cand.push(y * SW + x);
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    const K = cand.length;
    if (this.layout) this.layout.ink = K ? [minX / SW, minY / SH, (maxX + 1) / SW, (maxY + 1) / SH] : null;
    const N = this.N, tgt = this.aTarget.array, prev = this.aPrev.array, col = this.aColor.array;
    prev.set(tgt);
    const pw = this.plane.x, ph = this.plane.y;
    const nText = Math.floor(N * 0.9);
    if (K === 0) { minX = SW * 0.3; maxX = SW * 0.7; minY = SH * 0.4; maxY = SH * 0.6; }
    const bcx = ((minX + maxX) / 2 / SW - 0.5) * pw, bcy = (0.5 - (minY + maxY) / 2 / SH) * ph;
    const bw = Math.max(0.2 * ph, (maxX - minX) / SW * pw), bh = Math.max(0.2 * ph, (maxY - minY) / SH * ph);
    const lin = (v) => { const c = v / 255; return c * c * (0.6 + 0.4 * c); };
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      if (i < nText && K > 0) {
        const ci = cand[Math.min(K - 1, Math.floor((i + Math.random()) * K / nText))];
        const px = ci % SW, py = (ci / SW) | 0;
        tgt[o] = ((px + Math.random()) / SW - 0.5) * pw;
        tgt[o + 1] = (0.5 - (py + Math.random()) / SH) * ph;
        tgt[o + 2] = (Math.random() - 0.5) * ph * 0.012;
        const j = ci * 4;
        const r = lin(img[j]), g = lin(img[j + 1]), b = lin(img[j + 2]);
        const warm = Math.random();
        col[o] = r * (0.9 + 0.1 * warm); col[o + 1] = g * (0.82 + 0.12 * warm); col[o + 2] = b * (1.0 - 0.3 * warm);
      } else {
        // halo dust drifting around the words
        const gx = (Math.random() + Math.random() + Math.random() - 1.5) * 0.9;
        const gy = (Math.random() + Math.random() + Math.random() - 1.5) * 0.9;
        tgt[o] = bcx + gx * (bw * 0.62 + ph * 0.1);
        tgt[o + 1] = bcy + gy * (bh * 0.75 + ph * 0.1);
        tgt[o + 2] = (Math.random() - 0.5) * ph * 0.5;
        const t = Math.random();
        col[o] = 0.25 + 0.3 * t; col[o + 1] = 0.3 + 0.1 * t; col[o + 2] = 0.6;
      }
    }
    if (instant) { prev.set(tgt); this.morph = 1; } else { this.morph = 0; }
    this.aTarget.needsUpdate = true; this.aPrev.needsUpdate = true; this.aColor.needsUpdate = true;
  }

  setSource(local, radius, swirl) {
    this.ptMat.uniforms.uSource.value.copy(local);
    this.ptMat.uniforms.uSourceR.value = radius;
    this.ptMat.uniforms.uSwirl.value = swirl;
  }

  form(dur = 1.7) {
    this.formDur = dur; this.formT = 0; this.forming = true; this.landed = false;
    this.exploding = false; this.explodeT = 0;
    this.reveal = 0; this.revealTarget = 0; this.revealRate = 2.4;
    this.shown = true;
    this.points.visible = true;
  }

  snap() {
    this.formT = 1; this.forming = false; this.landed = true; this.exploding = false; this.explodeT = 0;
    this.reveal = 1; this.revealTarget = 1; this.shown = true; this.points.visible = true; this.morph = 1;
  }

  explode(dur = 1.0) {
    if (!this.shown || this.exploding) return;
    this.explodeDur = dur; this.exploding = true; this.explodeT = 0; this.forming = false;
    this.revealTarget = 0; this.revealRate = 5.0;
  }

  get visible() { return this.shown; }

  // pointer position on the text plane in uv space (may be outside 0..1)
  pointer(u, v, moved) {
    const p = this.ptr;
    if (!p.has) { p.pu = u; p.pv = v; p.has = true; }
    p.u = u; p.v = v;
    if (moved) p.presence = 1;
  }

  update(dt, time, dpr) {
    const pu = this.ptMat.uniforms, su = this.solidMat.uniforms;
    if (this.forming) {
      this.formT = Math.min(1, this.formT + dt / this.formDur);
      if (this.formT > 0.6) this.revealTarget = 1;
      if (!this.landed && this.formT >= 0.74) { this.landed = true; if (this.onLand) this.onLand(); }
      if (this.formT >= 1) this.forming = false;
    }
    if (this.exploding) {
      this.explodeT = Math.min(1, this.explodeT + dt / this.explodeDur);
      if (this.explodeT >= 1) { this.exploding = false; this.shown = false; this.points.visible = false; this.formT = 0; this.reveal = 0; }
    }
    const rr = this.revealRate * dt;
    this.reveal += Math.max(-rr, Math.min(rr, this.revealTarget - this.reveal));
    if (this.morph < 1) this.morph = Math.min(1, this.morph + dt / 0.75);

    // pointer wake
    const p = this.ptr;
    if (p.has && this.shown && !this.exploding && this.landed) {
      const du = p.u - p.pu, dv = p.v - p.pv;
      if (p.u > -0.2 && p.u < 1.2 && p.v > -0.3 && p.v < 1.3) this.field.push(p.u, p.v, du, dv, dt, p.presence);
    }
    p.pu = p.u; p.pv = p.v;
    p.presence = Math.max(0, p.presence - dt * 0.9);
    this.field.update(dt);

    pu.uForm.value = this.shown ? this.formT : 0;
    pu.uExplode.value = this.explodeT;
    pu.uMorph.value = this.morph;
    pu.uTime.value = time;
    pu.uDpr.value = dpr;
    su.uReveal.value = this.reveal;
    su.uTime.value = time;
    this.solid.visible = this.reveal > 0.001;
  }

  set charge(v) { this.ptMat.uniforms.uCharge.value = v; }

  dispose() {
    this.solid.geometry.dispose(); this.solidMat.dispose();
    this.points.geometry.dispose(); this.ptMat.dispose();
    this.texture.dispose(); this.field.dispose();
    this.canvas.width = this.canvas.height = 1;
    this.sample.width = this.sample.height = 1;
  }
}
