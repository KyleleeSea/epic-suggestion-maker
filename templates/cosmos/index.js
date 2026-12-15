// Cosmic Odyssey — a voyage through the universe in which the cosmos itself
// rearranges its stars to spell the maker's words.
import * as THREE from 'three';
import meta from './meta.js';
import { bakeNoise } from './noise.js';
import { Post } from './post.js';
import { Backdrop } from './backdrop.js';
import { TextSystem, FONT_FAMILY } from './text.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createGate } from './pieces/gate.js';
import { createNebula } from './pieces/nebula.js';
import { createGalaxy } from './pieces/galaxy.js';
import { createGiant } from './pieces/giant.js';
import { createBlackHole } from './pieces/blackhole.js';
import { createSupernova } from './pieces/supernova.js';
import { createComet } from './pieces/comet.js';
import { createSunrise } from './pieces/sunrise.js';

const FACTORIES = [createNebula, createGalaxy, createGiant, createBlackHole, createSupernova, createComet, createSunrise];
const GATE = -1;
const TEXT_DIST = 10;
const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeIn = (t) => t * t * t;
const easeOut = (t) => 1 - Math.pow(1 - t, 4);
const LOOK_VEC = ['skyA', 'skyB', 'skyC', 'base', 'dustTint', 'glow'];
const LOOK_NUM = ['skyGain', 'stars', 'bloom', 'streak', 'exposure', 'dust', 'shadow'];

function loadFont() {
  const id = 'cosmos-font-link';
  let link = document.getElementById(id);
  if (!link) {
    link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Josefin+Sans:ital,wght@0,400;0,600;0,700;1,400&display=swap';
    document.head.appendChild(link);
  }
  const want = [`600 48px "${FONT_FAMILY}"`, `700 48px "${FONT_FAMILY}"`, `italic 400 48px "${FONT_FAMILY}"`];
  const load = () => Promise.all(want.map((f) => document.fonts.load(f))).then((r) => r.some((x) => x && x.length > 0));
  const ready = new Promise((resolve) => {
    if (!document.fonts || !document.fonts.load) { resolve(false); return; }
    const go = () => load().then(resolve, () => resolve(false));
    if (link.sheet) go(); else { link.addEventListener('load', go, { once: true }); link.addEventListener('error', () => resolve(false), { once: true }); }
  });
  return { link, ready };
}

export async function mount(container, options = {}) {
  const total = meta.slides.length;
  const mode = options.mode === 'studio' ? 'studio' : 'view';
  const view = mode === 'view';
  const onSlideChange = typeof options.onSlideChange === 'function' ? options.onSlideChange : () => {};
  const cleanSlides = (arr) => meta.slides.map((s, i) => {
    const t = arr && typeof arr[i] === 'string' ? arr[i].trim() : '';
    return t || s.default;
  });
  let slides = cleanSlides(options.slides);
  let from = typeof options.from === 'string' ? options.from.trim() : '';
  const startSlide = clamp(parseInt(options.startSlide, 10) || 0, 0, total - 1);
  const mq = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
  const reduced = mq('(prefers-reduced-motion: reduce)');
  const rect0 = container.getBoundingClientRect();
  const mobile = mq('(pointer: coarse)') || Math.min(rect0.width || 800, rect0.height || 800) < 520;

  const font = loadFont();
  let fontReady = false;
  await Promise.race([font.ready.then((ok) => { fontReady = ok; }), new Promise((r) => setTimeout(r, 900))]);

  /* ---------- renderer ---------- */
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `position:absolute;inset:0;width:100%;height:100%;display:block;outline:none;touch-action:${view ? 'none' : 'auto'}`;
  container.appendChild(canvas);
  const prevTouchAction = container.style.touchAction;
  if (view) container.style.touchAction = 'none';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(1);
  const gl = renderer.getContext();
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 6000);
  scene.add(camera);

  const noiseBake = bakeNoise(renderer, mobile ? 64 : 96);
  const env = {
    renderer, camera, mobile, reduced, noise: noiseBake.texture,
    uTime: { value: 0 }, uPx: { value: 600 }, uDpr: { value: 1 },
  };
  const backdrop = new Backdrop(env);
  env.skyU = backdrop.skyU; env.camU = backdrop.camU;
  scene.add(backdrop.group);
  const post = new Post(renderer, { hdr, levels: mobile ? 5 : 6 });
  const text = new TextSystem(env);
  scene.add(text.group);

  /* ---------- pieces ---------- */
  const pieces = new Array(total).fill(null);
  let gatePiece = null;
  const dummyRT = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false });
  function getPiece(i) {
    let p = i === GATE ? gatePiece : pieces[i];
    if (!p) {
      p = i === GATE ? createGate(env) : FACTORIES[i](env);
      p.group.visible = false;
      scene.add(p.group);
      if (i === GATE) gatePiece = p; else pieces[i] = p;
      try {
        renderer.compile(p.group, camera, scene);
        if (p.fx) post.blit(p.fx.material, dummyRT);
      } catch { /* compile on first use instead */ }
    }
    return p;
  }

  /* ---------- state ---------- */
  let W = 1, H = 1, RW = 1, RH = 1, aspect = 1, pr = 1;
  let quality = 0, fastT = 0, drops = 0, frameMs = 16, probe = null, capMs = 0;
  const QUALITY = [1, 0.82, 0.68, 0.56];
  let needsResize = true;
  let destroyed = false, running = false, raf = 0, lastT = 0, time = 0, slowT = 0;
  let current = view && startSlide === 0 ? GATE : startSlide;
  let active = getPiece(current);
  let st = null;
  let trans = null, queued = null;
  let warp = 0, flash = 0, trauma = 0;
  let charging = false, chargeV = 0;
  let pulse = null;
  let idleT = 0, landed = false;
  let fxRT = null, fxScale = 0;
  let audio = null, muted = false;
  let sunVis = 0;
  const base = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 46 };
  const look = {};
  let lookTarget = active.look;
  for (const k of LOOK_VEC) look[k] = active.look[k].slice();
  for (const k of LOOK_NUM) look[k] = active.look[k];
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, moved: false, inside: false, down: null, touch: false };

  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3();
  const q1 = new THREE.Quaternion();
  const m1 = new THREE.Matrix4();
  const textHome = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  function makePose(pos, target, roll = 0) {
    const p = new THREE.Vector3().fromArray(pos), t = new THREE.Vector3().fromArray(target);
    m1.lookAt(p, t, UP);
    const q = new THREE.Quaternion().setFromRotationMatrix(m1);
    if (roll) q.multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), roll));
    return { pos: p, quat: q, dist: p.distanceTo(t) };
  }

  function computeStation(piece) {
    const raw = piece.station(aspect);
    const s = makePose(raw.pos, raw.target, raw.roll || 0);
    s.fov = raw.fov;
    s.approach = makePose(raw.approach.pos, raw.approach.target, raw.approach.roll || 0);
    s.exit = makePose(raw.exit.pos, raw.exit.target, raw.exit.roll || 0);
    s.text = raw.text;
    s.source = new THREE.Vector3().fromArray(raw.source);
    s.sourceR = raw.sourceR; s.swirl = raw.swirl;
    s.parallax = raw.parallax ?? 0.5; s.drift = raw.drift ?? 1;
    s.anchor = raw.anchor ? new THREE.Vector3().fromArray(raw.anchor) : null;
    return s;
  }

  const sigFor = (i) => (i === total - 1 && from ? from : '');
  const textFor = (i) => (i === GATE ? (from ? `A TRANSMISSION FROM ${from}` : 'A TRANSMISSION FOR YOU') : slides[i]);
  const styleFor = (i) => (i === GATE ? { weight: 600, maxFrac: 0.3, maxW: 0.085, spacing: 0.16 }
    : i === 4 ? { weight: 700, maxFrac: 0.6, maxW: 0.22, spacing: 0.03 } : { weight: 600, maxFrac: 0.2, maxW: 0.12 });

  function placeText(s) {
    const halfH = TEXT_DIST * Math.tan(s.fov * D2R / 2), halfW = halfH * aspect;
    const fwd = v1.set(0, 0, -1).applyQuaternion(s.quat);
    const right = v2.set(1, 0, 0).applyQuaternion(s.quat);
    const up = v3.set(0, 1, 0).applyQuaternion(s.quat);
    const wFrac = Math.min(s.text.w, (2.1 * s.text.h * 2 * halfH) / (2 * halfW) + 0.3);
    text.group.position.copy(s.pos).addScaledVector(fwd, TEXT_DIST)
      .addScaledVector(right, s.text.cx * halfW).addScaledVector(up, s.text.cy * halfH);
    textHome.copy(text.group.position);
    text.group.quaternion.copy(s.quat);
    text.group.updateMatrixWorld(true);
    text.configure({ worldW: wFrac * 2 * halfW, worldH: s.text.h * 2 * halfH, pxW: wFrac * RW, pxH: s.text.h * RH });
    text.setSource(text.group.worldToLocal(v4.copy(s.source)), s.sourceR, s.swirl);
    text.ptMat.uniforms.uRefDist.value = TEXT_DIST;
  }

  function showText(i, instant) {
    text.setText(textFor(i), sigFor(i), styleFor(i), instant);
  }

  function setActive(i) {
    if (active) active.group.visible = false;
    current = i;
    active = getPiece(i);
    active.group.visible = true;
    lookTarget = active.look;
    st = computeStation(active);
    setupFx();
  }

  function setupFx() {
    const fx = active.fx;
    backdrop.fxQuad.visible = !!fx;
    if (!fx) return;
    const s = fx.scale * (quality > 1 ? 0.85 : 1);
    const w = Math.max(8, Math.round(RW * s)), h = Math.max(8, Math.round(RH * s));
    if (!fxRT || fxRT.width !== w || fxRT.height !== h) {
      if (fxRT) fxRT.dispose();
      fxRT = new THREE.WebGLRenderTarget(w, h, {
        type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false,
      });
    }
    backdrop.fxMat.uniforms.tFx.value = fxRT.texture;
  }

  /* ---------- audio ---------- */
  function kickAudio() {
    if (!view || destroyed) return;
    if (!audio) {
      audio = createAudio();
      if (!audio) return;
      audio.setMuted(muted);
    }
    audio.start(current);
  }

  /* ---------- HUD ---------- */
  const hud = view ? createHud(container, {
    total,
    onMute(m) { muted = m; kickAudio(); if (audio) audio.setMuted(m); },
  }) : null;

  /* ---------- transitions ---------- */
  function startTransition(to, opts = {}) {
    getPiece(to);
    trans = {
      to, t: 0, dur: opts.dur ?? (reduced ? 3.0 : 2.7), swapped: false, formed: false,
      dir: to >= current ? 1 : -1, bang: !!opts.bang,
      start: { pos: base.pos.clone(), quat: base.quat.clone(), fov: base.fov },
    };
    text.explode(opts.bang ? 1.2 : 0.95);
    landed = false; idleT = 0; pulse = null;
    if (hud) { hud.showHint(false); hud.showGate(false); }
    if (audio) { audio.whoosh(trans.dur + 0.4); audio.burst(); }
  }

  function doSwap(tr) {
    tr.swapped = true;
    const dir = tr.dir;
    setActive(tr.to);
    tr.arrive = dir > 0 ? st.approach : st.exit;
    if (active.enter) active.enter({ instant: false, dir });
    placeText(st);
    showText(current, true);
    flash = Math.max(flash, (tr.bang ? 0.9 : 0.5) * (reduced ? 0.3 : 1));
    if (hud) { hud.setProgress(current); hud.showProgress(current >= 0); hud.showMute(true); }
    if (audio) audio.setSlide(current);
    if (!tr.bang) onSlideChange(current);   // (gate -> slide 0 was already announced at mount)
  }

  function beginForm(dur) {
    text.form(dur);
    if (active.onForm) active.onForm();
    if (audio) audio.sparkle(8);
  }

  text.onLand = () => {
    landed = true; idleT = 0;
    trauma = Math.min(1, trauma + (current === 4 ? 0.9 : 0.45));
    if (audio) audio.impact(current === 4 ? 1.35 : current === GATE ? 0.5 : 1);
    if (active.onLand) active.onLand();
  };

  function goTo(index) {
    index = clamp(Math.round(Number(index)) || 0, 0, total - 1);
    if (charging) return;
    if (trans) {
      if (!trans.swapped) { trans.to = index; trans.dir = index >= current ? 1 : -1; getPiece(index); queued = null; }
      else queued = index;
      return;
    }
    if (index === current) return;
    startTransition(index);
  }

  function finalePulse() {
    if (pulse || !landed) return;
    pulse = { t: 0, reformed: false };
    text.explode(0.8);
    flash = Math.max(flash, reduced ? 0.2 : 0.7);
    trauma = Math.min(1, trauma + 0.6);
    if (active.pulse) active.pulse();
    if (audio) { audio.impact(1.2); audio.burst(); }
    landed = false;
  }

  function beginCharge() {
    if (charging || trans || current !== GATE) return;
    charging = true; chargeV = 0;
    if (hud) hud.showGate(false);
  }

  function next() {
    idleT = 0; if (hud) hud.showHint(false);
    if (current === GATE && !trans) { beginCharge(); return; }
    const b = queued ?? (trans ? trans.to : current);
    if (b >= total - 1) { if (!trans) finalePulse(); return; }
    goTo(b + 1);
  }
  function prev() {
    idleT = 0; if (hud) hud.showHint(false);
    if (current === GATE) return;
    const b = queued ?? (trans ? trans.to : current);
    if (b <= 0) { trauma = Math.min(1, trauma + 0.15); return; }
    goTo(b - 1);
  }

  /* ---------- input ---------- */
  const listeners = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); listeners.push([target, type, fn, opts]); };

  function setPointer(e) {
    const r = container.getBoundingClientRect();
    ptr.x = clamp(((e.clientX - r.left) / Math.max(r.width, 1)) * 2 - 1, -1, 1);
    ptr.y = clamp(-(((e.clientY - r.top) / Math.max(r.height, 1)) * 2 - 1), -1, 1);
    ptr.moved = true; ptr.inside = true;
  }
  on(container, 'pointermove', (e) => { setPointer(e); if (e.pointerType !== 'touch') idleT = Math.min(idleT, 3); });
  on(container, 'pointerleave', () => { ptr.inside = false; });
  on(container, 'pointerdown', (e) => {
    if (e.button !== 0) return;
    setPointer(e);
    ptr.touch = e.pointerType === 'touch';
    ptr.down = { x: e.clientX, y: e.clientY, t: performance.now() };
    kickAudio();
    if (current === GATE && !trans) beginCharge();
  });
  on(container, 'pointerup', (e) => {
    const d = ptr.down; ptr.down = null;
    if (ptr.touch) ptr.inside = false;
    if (!view || !d || current === GATE || charging) return;   // the studio drives slides itself via goTo()
    const dx = e.clientX - d.x, dy = e.clientY - d.y, dist = Math.hypot(dx, dy), dt = performance.now() - d.t;
    if (dist < 12 && dt < 650) { next(); return; }
    if (dist > 46 && dt < 750) {
      if (Math.abs(dy) > Math.abs(dx)) { if (dy < 0) next(); else prev(); } else if (dx < 0) next(); else prev();
    }
  });
  on(container, 'pointercancel', () => { ptr.down = null; ptr.inside = false; });
  let wheelAcc = 0, wheelLock = false, wheelTimer = 0;
  if (view) on(container, 'wheel', (e) => {
    e.preventDefault();
    wheelAcc += e.deltaY + e.deltaX * 0.5;
    if (!wheelLock && Math.abs(wheelAcc) > 24) {
      wheelLock = true;
      kickAudio();
      if (wheelAcc > 0) next(); else prev();
    }
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { wheelAcc = 0; wheelLock = false; }, 190);
  }, { passive: false });
  if (view) on(window, 'keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const tg = e.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    const k = e.key;
    const fwd = k === ' ' || k === 'Spacebar' || k === 'Enter' || k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown';
    const back = k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp';
    if (!fwd && !back) return;
    e.preventDefault();
    if (e.repeat) return;
    kickAudio();
    if (fwd) next(); else prev();
  });
  on(document, 'visibilitychange', () => {
    if (document.hidden) { stop(); if (audio) audio.suspend(); } else { if (audio) audio.resume(); start(); }
  });
  let ctxLost = false;
  on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); ctxLost = true; stop(); });
  on(canvas, 'webglcontextrestored', () => {
    ctxLost = false;
    post.forgetTargets(); fxRT = null; text.renewTexture();
    noiseBake.rebake();
    needsResize = true;
    start();
  });

  const ro = new ResizeObserver(() => { needsResize = true; });
  ro.observe(container);

  /* ---------- resize ---------- */
  function resize() {
    needsResize = false;
    const w = container.clientWidth, h = container.clientHeight;
    if (w < 2 || h < 2) return false;
    W = w; H = h; aspect = W / H;
    pr = Math.min(window.devicePixelRatio || 1, mobile ? 1.75 : 2);
    pr = Math.min(pr, Math.sqrt((mobile ? 2.6e6 : 5.4e6) / (W * H)));   // pixel budget for very large canvases
    pr = Math.max(pr * QUALITY[quality], 0.75);
    RW = Math.max(2, Math.round(W * pr)); RH = Math.max(2, Math.round(H * pr));
    renderer.setSize(RW, RH, false);
    post.setSize(RW, RH);
    camera.aspect = aspect;
    st = computeStation(active);
    if (trans && trans.swapped) trans.arrive = trans.dir > 0 ? st.approach : st.exit;
    if (!trans || trans.swapped) placeText(st);
    setupFx();
    return true;
  }

  /* ---------- frame ---------- */
  function updateCamera(dt) {
    let drift = st.drift;
    if (trans) {
      const tr = trans;
      tr.t += dt / tr.dur;
      const u = tr.t;
      if (!tr.swapped && u >= 0.5) doSwap(tr);
      if (!tr.swapped) {
        const depart = tr.dir > 0 ? st.exit : st.approach;
        const k = easeIn(clamp(u / 0.5, 0, 1));
        base.pos.lerpVectors(tr.start.pos, depart.pos, k);
        base.quat.slerpQuaternions(tr.start.quat, depart.quat, k * k);
        base.fov = tr.start.fov;
      } else {
        const k = easeOut(clamp((u - 0.5) / 0.5, 0, 1));
        base.pos.lerpVectors(tr.arrive.pos, st.pos, k);
        base.quat.slerpQuaternions(tr.arrive.quat, st.quat, Math.min(1, k * 1.15));
        base.fov = st.fov;
        drift *= k;
      }
      const w = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 1.25);
      warp = w * (reduced ? 0.35 : 1);
      if (tr.swapped && !tr.formed && u >= 0.64) { tr.formed = true; beginForm(tr.bang ? 2.0 : 1.7); }
      if (u >= 1) {
        trans = null; warp = 0;
        if (queued !== null && queued !== current) { const q = queued; queued = null; startTransition(q); }
        queued = null;
      }
    } else {
      base.pos.copy(st.pos); base.quat.copy(st.quat); base.fov = st.fov; warp = 0;
    }
    // idle drift
    const right = v1.set(1, 0, 0).applyQuaternion(base.quat);
    const up = v2.set(0, 1, 0).applyQuaternion(base.quat);
    const fwd = v3.set(0, 0, -1).applyQuaternion(base.quat);
    const calm = trans ? 1 - warp : 1;
    const lat = Math.min(1, aspect * 1.1);     // narrow screens: less sideways travel
    camera.position.copy(base.pos)
      .addScaledVector(right, (Math.sin(time * 0.11) * 0.32 + Math.sin(time * 0.047 + 2) * 0.2) * drift * lat)
      .addScaledVector(up, Math.sin(time * 0.083 + 1) * 0.2 * drift)
      .addScaledVector(fwd, Math.sin(time * 0.05 + 0.5) * 0.7 * drift);
    // pointer parallax
    const tx = ptr.inside ? ptr.x : 0, ty = ptr.inside ? ptr.y : 0;
    const kk = 1 - Math.exp(-dt * (ptr.inside ? 3.2 : 1.2));
    ptr.sx += (tx - ptr.sx) * kk; ptr.sy += (ty - ptr.sy) * kk;
    const amp = st.parallax * calm;
    camera.position.addScaledVector(right, ptr.sx * amp * lat).addScaledVector(up, ptr.sy * amp * 0.7);
    // the words ride along with half of the camera's sway so they never leave the safe area
    if (!trans || trans.swapped) text.group.position.copy(textHome).addScaledVector(v4.copy(camera.position).sub(base.pos), 0.5);
    const focus = v4.copy(base.pos).addScaledVector(fwd, Math.max(st.dist, 30));
    m1.lookAt(camera.position, focus, up);
    camera.quaternion.setFromRotationMatrix(m1);
    // shake
    if (trauma > 0.001) {
      const s = trauma * trauma * (reduced ? 0.12 : 1);
      camera.rotateX(Math.sin(time * 61.3) * 0.006 * s + Math.sin(time * 37.1) * 0.004 * s);
      camera.rotateY(Math.sin(time * 53.7 + 1.3) * 0.006 * s);
      camera.rotateZ(Math.sin(time * 44.9 + 2.1) * 0.005 * s);
      trauma = Math.max(0, trauma - dt * 1.4);
    }
    camera.fov = base.fov + warp * (reduced ? 6 : 24);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function updatePointerOnText() {
    // intersect the pointer ray with the text plane
    const o = camera.position;
    const dir = v1.set(ptr.x, ptr.y, 0.5).unproject(camera).sub(o).normalize();
    const n = v2.set(0, 0, 1).applyQuaternion(text.group.quaternion);
    const denom = dir.dot(n);
    if (Math.abs(denom) < 1e-4) return;
    const t = v3.copy(text.group.position).sub(o).dot(n) / denom;
    if (t <= 0) return;
    const hit = text.group.worldToLocal(v4.copy(o).addScaledVector(dir, t));
    text.pointer(hit.x / text.plane.x + 0.5, hit.y / text.plane.y + 0.5, ptr.moved && (ptr.inside || ptr.down));
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    let dt = (now - lastT) / 1000;
    lastT = now;
    if (!(dt > 0)) dt = 1 / 60;
    tick(Math.min(dt, 0.1), dt, true);
  }

  function tick(dt, rawDt, draw) {
    if (ctxLost) return;
    if (needsResize && !resize()) return;
    time += dt;
    env.uTime.value = time;

    // adaptive quality: step down if frames stay slow (ignore throttled / hidden gaps)
    // and cautiously step back up if a lower tier turns out to be comfortably fast
    // (rawDt <= 0 marks simulated time from the test hook: it never touches quality)
    if (rawDt > 0 && rawDt < 0.25) {
      frameMs += (rawDt * 1000 - frameMs) * 0.05;
      if (time > 4) {
        if (probe) {
          // just stepped down: did it actually buy frame time? If not, the rate is capped by
          // the display / a power-saving mode rather than by pixels, so give the resolution back.
          probe.t += rawDt;
          if (probe.t > 2.5) {
            if (frameMs > probe.before * 0.88) { quality = probe.from; capMs = probe.before; needsResize = true; }
            probe = null; slowT = 0; fastT = 0;
          }
        } else {
          const slow = Math.max(1 / 40, (capMs * 1.2) / 1000);
          if (rawDt > slow) { slowT += rawDt; fastT = 0; } else { slowT = Math.max(0, slowT - rawDt * 0.6); if (rawDt < 1 / 52) fastT += rawDt; }
          if (fastT > 6) capMs = 0;   // running freely again
          if (slowT > 1.8 && quality < QUALITY.length - 1) {
            probe = { t: 0, before: frameMs, from: quality };
            quality++; slowT = 0; fastT = 0; needsResize = true; drops++;
          } else if (fastT > 6 && quality > 0 && drops < 6) { quality--; fastT = 0; slowT = 0; needsResize = true; }
        }
      }
    }

    // begin gate charge
    if (charging) {
      chargeV = Math.min(1, chargeV + dt / (reduced ? 0.7 : 1.05));
      const c = chargeV * chargeV;
      if (gatePiece) gatePiece.setCharge(c);
      text.charge = c;
      trauma = Math.max(trauma, c * 0.55);
      if (audio) audio.charge(chargeV);
      if (chargeV >= 1) {
        charging = false;
        if (audio) { audio.charge(0); audio.impact(1.4); }
        startTransition(0, { bang: true, dur: reduced ? 3.2 : 3.1 });
        flash = reduced ? 0.35 : 1.3;
      }
    } else if (text.ptMat.uniforms.uCharge.value > 0) {
      text.charge = Math.max(0, text.ptMat.uniforms.uCharge.value - dt * 3);
    }

    // finale pulse (next on the last slide)
    if (pulse) {
      pulse.t += dt;
      if (!pulse.reformed && pulse.t > 0.85) { pulse.reformed = true; placeText(st); beginForm(1.4); }
      if (pulse.t > 2.6) pulse = null;
    }

    updateCamera(dt);
    env.uPx.value = RH / (2 * Math.tan(camera.fov * D2R / 2));
    env.uDpr.value = pr;

    // look (sky colours, grade) eases toward the active piece
    const lk = 1 - Math.exp(-dt * (trans ? 5 : 2));
    for (const k of LOOK_VEC) for (let i = 0; i < 3; i++) look[k][i] += (lookTarget[k][i] - look[k][i]) * lk;
    for (const k of LOOK_NUM) look[k] += (lookTarget[k] - look[k]) * lk;
    const su = backdrop.skyU;
    su.uSkyA.value.fromArray(look.skyA); su.uSkyB.value.fromArray(look.skyB); su.uSkyC.value.fromArray(look.skyC);
    su.uSkyBase.value.fromArray(look.base); su.uSkyGain.value = look.skyGain;
    backdrop.starMat.uniforms.uGain.value = look.stars * (1 + warp * 1.5);
    backdrop.dustMat.uniforms.uGain.value = look.dust;
    backdrop.dustMat.uniforms.uTint.value.fromArray(look.dustTint);
    text.solidMat.uniforms.uGlowCol.value.fromArray(look.glow);
    text.solidMat.uniforms.uShadow.value = look.shadow;
    backdrop.update(dt, time, warp, pr, env.uPx.value);

    active.update(dt, time, { warp, trans, pointer: ptr, camera, charge: chargeV });
    updatePointerOnText();
    ptr.moved = false;
    text.update(dt, time, pr);

    // idle affordances
    if (hud) {
      if (current === GATE) {
        if (!trans && !charging) {
          hud.placeGate(W / 2, H - Math.max(58, H * 0.1));
          hud.showGate(time > 1.2);
        }
      } else if (!trans && landed && !pulse && current < total - 1) {
        idleT += dt;
        if (idleT > 5.5) hud.showHint(true);
      }
    }

    // lens flare from the piece's sun
    const pu = post.u;
    let sunI = 0;
    if (active.flare && active.flare.intensity > 0.001) {
      v1.copy(active.flare.pos).project(camera);
      if (v1.z < 1 && Math.abs(v1.x) < 1.5 && Math.abs(v1.y) < 1.5) {
        const edge = 1 - clamp(Math.max(Math.abs(v1.x), Math.abs(v1.y)) - 1, 0, 0.5) * 2;
        sunI = active.flare.intensity * edge;
        pu.uSun.value.x = v1.x * 0.5 + 0.5; pu.uSun.value.y = v1.y * 0.5 + 0.5;
        pu.uSunCol.value.fromArray(active.flare.color);
      }
    }
    sunVis += (sunI - sunVis) * (1 - Math.exp(-dt * 8));
    pu.uSun.value.z = sunVis * (1 - warp * 0.8);
    flash *= Math.exp(-dt * (reduced ? 5 : 3.4));
    pu.uFlash.value.set(0.86, 0.8, 1.0).multiplyScalar(flash + warp * warp * 0.03);
    pu.uWarp.value = warp;
    pu.uBloom.value = look.bloom;
    pu.uStreak.value = look.streak + warp * 0.6;
    pu.uExposure.value = look.exposure * (1 + flash * 0.25);
    pu.uCA.value = 0.0011 + warp * 0.008 + trauma * 0.003;

    // render: low-res volumetric pass, scene, post
    if (!draw) return;
    if (active.fx && fxRT) post.blit(active.fx.material, fxRT);
    renderer.setRenderTarget(post.sceneRT);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    post.render(time);
  }

  function start() {
    if (running || destroyed || document.hidden) return;
    running = true; lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(raf); }

  /* ---------- boot ---------- */
  resize();
  setActive(current);
  placeText(st);
  showText(current, true);
  base.pos.copy(st.pos); base.quat.copy(st.quat); base.fov = st.fov;
  if (active.enter) active.enter({ instant: !view, dir: 1 });
  if (hud) { hud.setProgress(current); hud.showProgress(current >= 0); hud.showMute(true); }
  if (!view) {
    text.snap(); landed = true;
    if (active.onForm) active.onForm({ instant: true });
  } else if (current === GATE) {
    text.form(2.2);
  } else {
    // arrive out of hyperspace straight onto the requested slide
    trans = { to: current, t: 0.5, dur: 2.7, swapped: true, formed: false, dir: 1, bang: false, arrive: st.approach, start: null };
  }
  // first frame (also compiles the shaders that are on screen)
  running = true;
  lastT = performance.now() - 16;
  frame(performance.now());
  cancelAnimationFrame(raf);
  running = false;
  start();
  onSlideChange(Math.max(current, 0));   // the begin gate counts as slide 0

  // late font arrival: redraw the words in the display face
  if (!fontReady) font.ready.then((ok) => { if (ok && !destroyed) text.refresh(); });

  // build the remaining set-pieces during idle moments
  let lazyTimer = 0;
  const lazy = () => {
    if (destroyed) return;
    if (trans && !trans.swapped) { lazyTimer = setTimeout(lazy, 300); return; }
    const order = [];
    for (let k = 1; k <= total; k++) order.push((Math.max(current, 0) + k) % total);
    if (current === GATE) order.unshift(0);
    const nextIdx = order.find((i) => !pieces[i]);
    if (nextIdx === undefined) return;
    getPiece(nextIdx);
    lazyTimer = setTimeout(lazy, 350);
  };
  lazyTimer = setTimeout(lazy, 500);

  return {
    goTo,
    // test hooks: inspect state / advance simulated time regardless of rAF throttling
    _debug: () => {
      const d = { quality, pr, RW, RH, frameMs, current, mobile, trans: !!trans, landed, time };
      const L = text.layout;
      if (L) {
        d.text = { fontCssPx: +(L.fontPx / pr).toFixed(1), lines: L.lines, broken: L.broken, squeezed: L.squeezed };
        if (L.ink) {
          // on-screen rectangle (CSS px) of the inked glyphs, for clip checks
          const pt = (u, v) => { v1.set((u - 0.5) * text.plane.x, (0.5 - v) * text.plane.y, 0); text.group.localToWorld(v1).project(camera); return [(v1.x * 0.5 + 0.5) * W, (-v1.y * 0.5 + 0.5) * H]; };
          const a = pt(L.ink[0], L.ink[1]), b = pt(L.ink[2], L.ink[3]);
          d.text.rect = [Math.round(a[0]), Math.round(a[1]), Math.round(b[0]), Math.round(b[1])];
          d.text.edge = L.ink[0] <= 0.002 || L.ink[1] <= 0.004 || L.ink[2] >= 0.998 || L.ink[3] >= 0.996;
        }
      }
      d.view = [W, H];
      d.audio = audio ? audio.state() : null;
      d.muted = muted;
      return d;
    },
    _step(seconds = 1, fps = 60) {
      const n = Math.max(1, Math.round(seconds * fps));
      for (let i = 0; i < n; i++) tick(1 / fps, -1, i === n - 1);
    },
    setSlides(next, nextFrom) {
      slides = cleanSlides(next);
      from = typeof nextFrom === 'string' ? nextFrom.trim() : '';
      if (!trans || trans.swapped) showText(current, false);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stop();
      clearTimeout(lazyTimer); clearTimeout(wheelTimer);
      ro.disconnect();
      listeners.forEach(([t, type, fn, opts]) => t.removeEventListener(type, fn, opts));
      if (audio) audio.destroy();
      if (hud) hud.destroy();
      pieces.forEach((p) => { if (p) { scene.remove(p.group); p.dispose(); } });
      if (gatePiece) { scene.remove(gatePiece.group); gatePiece.dispose(); }
      text.dispose(); backdrop.dispose(); post.dispose(); noiseBake.dispose();
      if (fxRT) fxRT.dispose();
      dummyRT.dispose();
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch { /* noop */ }
      container.style.touchAction = prevTouchAction;
      while (container.firstChild) container.removeChild(container.firstChild);
    },
  };
}
