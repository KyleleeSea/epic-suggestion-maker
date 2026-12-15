// Neon Megacity — the maker's words hijack every screen in a rain-soaked future city.
// mount() builds the world, then a single camera rail carries the visitor from display to display.
import * as THREE from 'three';
import meta from './meta.js';
import { clamp, damp, smoothstep } from './common.js';
import { W, SLIDE_COUNT, computePoses, createRail, createClearance } from './world.js';
import { createCity } from './city.js';
import { createDisplays } from './displays.js';
import { createRain, createDrones, createFireworks } from './fx.js';
import { createPost } from './post.js';
import { createAudio, BEAT } from './audio.js';
import { createUI } from './ui.js';

const V3 = THREE.Vector3;
const N = SLIDE_COUNT;
const FONT_URL = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600&family=Saira+Condensed:wght@700;800&display=swap';
const IMPACT_AT = [0.5, 0.58, 0.6, 0.7, 0.6, 0.72, 0.5];

function loadFonts() {
  let link = document.querySelector('link[data-nmc-font]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONT_URL;
    link.setAttribute('data-nmc-font', '1');
    document.head.appendChild(link);
  }
  const sheet = new Promise((res) => {
    if (link.sheet) res();
    link.addEventListener('load', res, { once: true });
    link.addEventListener('error', res, { once: true });
  });
  return sheet
    .then(() => Promise.all([
      document.fonts.load('800 64px "Saira Condensed"'),
      document.fonts.load('700 64px "Saira Condensed"'),
      document.fonts.load('600 12px "Chakra Petch"'),
    ]))
    .then(() => true)
    .catch(() => false);
}

function smoothDamp(cur, target, vel, smoothTime, dt) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export async function mount(container, options = {}) {
  const mode = options.mode === 'studio' ? 'studio' : 'view';
  const view = mode === 'view';
  const onSlideChange = typeof options.onSlideChange === 'function' ? options.onSlideChange : () => {};
  const cleanSlides = (arr) => meta.slides.map((s, i) => {
    const t = arr && typeof arr[i] === 'string' ? arr[i].trim() : '';
    return t || s.default;
  });
  let slides = cleanSlides(options.slides);
  let from = typeof options.from === 'string' ? options.from.trim() : '';
  const startSlide = clamp(Math.round(Number(options.startSlide) || 0), 0, N - 1);
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reduced = reducedQuery.matches;
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  /* ---------------- DOM + renderer ---------------- */
  const ui = createUI(container, { mode, count: N });
  const canvas = document.createElement('canvas');
  ui.root.insertBefore(canvas, ui.root.firstChild);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0x04030c, 1);
  const floatRT = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');

  let cw = Math.max(1, container.clientWidth);
  let ch = Math.max(1, container.clientHeight);
  const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (coarse && Math.min(window.screen.width, window.screen.height) < 820);
  const quality = {
    mobile,
    hdrType: floatRT ? THREE.HalfFloatType : THREE.UnsignedByteType,
    msaa: mobile ? 0 : 4,
    reflScale: mobile ? 0.4 : 0.5,
    traffic: mobile ? 1300 : 3000,
    rain: mobile ? 4000 : 9000,
    drones: mobile ? 9000 : 20000,
    textRes: mobile ? 1280 : 2048,
    maxPixels: mobile ? 1.9e6 : 5.2e6,
  };
  let renderScale = 1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, cw / ch, 1, 15000);
  camera.layers.enable(1);

  const vec3s = (n) => Array.from({ length: n }, () => new V3());
  const shared = {
    uTime: { value: 0 },
    uPower: { value: 1 },
    uFogDensity: { value: 0.00046 },
    uGlowA: { value: new V3(0.62, 0.07, 0.46) },
    uGlowB: { value: new V3(0.035, 0.25, 0.5) },
    uSkyPulse: { value: 0 },
    uLightPos: { value: vec3s(4) },
    uLightCol: { value: vec3s(4) },
    uLightRange: { value: [1, 1, 1, 1] },
    uPowerRadius: { value: 1e5 },
    uPowerOrigin: { value: new THREE.Vector2(0, 560) },
    uSync: { value: 0 },
    uBeat: { value: 0 },
    uPulse: { value: 0 },
    uPx: { value: 1000 },
    uTrafficGain: { value: 1 },
  };

  /* ---------------- world ---------------- */
  let aspect = cw / ch;
  let poses = computePoses(aspect);
  let rail = createRail(poses);
  const clearance = createClearance();
  const ctx = { renderer, scene, camera, shared, quality, rail, clearance };
  const city = createCity(ctx);
  ctx.glyphTex = city.glyphTex;
  const displays = createDisplays(ctx);
  const rain = createRain(ctx);
  const drones = createDrones(ctx);
  const fireworks = createFireworks(ctx);
  const post = createPost(renderer, quality);
  const audio = createAudio();
  const sign = displays.list[0];
  const finale = displays.list[6];

  /* ---------------- state ---------------- */
  const gateMode = view && startSlide === 0;
  let begun = !gateMode;
  let u = gateMode ? -1 : startSlide;
  const uVel = { v: 0 };
  let target = gateMode ? -1 : startSlide;
  let pendingReveal = -1;
  let destroyed = false;
  let running = false;
  let raf = 0;
  let time = 0;
  let last = 0;
  let lastAction = 0;
  let trauma = 0;
  let flash = 0;
  let glitchPost = 0;
  let powerT = gateMode ? 0 : 1;
  let sync = 0;
  let ringT = 0;
  let roll = 0;
  let nextLightning = 5;
  let lightning = 0;
  let lastBeatInt = -1;
  let encoreAt = -10;
  let broadcasting = false;
  const slots = [];
  for (let i = 0; i < N; i++) {
    const d = displays.list[i];
    const persist = d ? d.persist : false;
    const lit = persist && (!gateMode || i === 0);
    slots.push({ v: lit ? 1 : 0, target: lit ? 1 : 0, glitch: 0, impact: false, wake: 0, time: d ? d.revealTime : 2.0 });
  }
  const pointer = { tx: 0, ty: 0, x: 0, y: 0, energy: 0, active: coarse ? 0 : 1, lx: 0, ly: 0 };

  function applyTexts() {
    displays.list.forEach((d, i) => {
      if (!d) return;
      if (i === 0 && !begun) {
        d.gate = true;
        d.setText('\u0000gate', from);
      } else {
        d.gate = false;
        const t = broadcasting && d.persist && i < 3 ? slides[N - 1] : slides[i];
        d.setText(t, i === N - 1 ? from : '');
      }
    });
    drones.setText(slides[5]);
  }

  function applySlot(i) {
    const s = slots[i];
    const d = displays.list[i];
    if (d) {
      d.setReveal(s.v);
      d.setGlitch(s.glitch);
    } else drones.uniforms.uForm.value = s.v;
  }

  /* ---------------- sizing ---------------- */
  function resize(force) {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    if (!force && w === cw && h === ch) return;
    cw = w;
    ch = h;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(quality.maxPixels / (w * h))) * renderScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    const dw = renderer.domElement.width;
    const dh = renderer.domElement.height;
    post.setSize(dw, dh);
    city.setReflectionSize(dw, dh);
    const a = w / h;
    if (force || Math.abs(a - aspect) > 0.004) {
      aspect = a;
      poses = computePoses(aspect);
      rail = createRail(poses);
      city.props.write(displays.layout(poses));
      drones.setPose(poses[5]);
      drones.setRingPose(poses[6]);
      city.beamUniforms.uSyncTarget.value.copy(poses[6].center);
    }
    camera.aspect = a;
  }

  /* ---------------- navigation ---------------- */
  function startReveal(i) {
    const s = slots[i];
    s.target = 1;
    s.impact = true;
    if (i === N - 1 && !broadcasting) {
      broadcasting = true;
      applyTexts();
      for (let k = 0; k < 3; k++) slots[k].glitch = 1;
    }
  }

  function goTo(index) {
    const i = clamp(Math.round(Number(index) || 0), 0, N - 1);
    if (!begun) {
      begin(i);
      return;
    }
    if (i === target) return;
    const prev = target;
    target = i;
    lastAction = time;
    ui.setIdleHint(false);
    if (prev >= 0) {
      const pd = displays.list[prev];
      if (!pd || !pd.persist) slots[prev].target = 0;
      slots[prev].impact = false;
    }
    if (pendingReveal >= 0 && pendingReveal !== i) {
      const d = displays.list[pendingReveal];
      if (d && d.persist) slots[pendingReveal].target = 1;
    }
    slots[i].target = 0;
    pendingReveal = i;
    if (broadcasting && i !== N - 1) {
      broadcasting = false;
      applyTexts();
    }
    audio.setSlide(i);
    audio.whoosh(2.3, Math.min(1, 0.7 + Math.abs(i - prev) * 0.15));
    ui.setProgress(i);
    onSlideChange(i);
  }

  function begin(i = 0) {
    if (begun) return;
    begun = true;
    if (view) {
      audio.start();
      audio.powerOn();
    }
    target = i;
    pendingReveal = i;
    slots[i].target = 0;
    slots[0].v = 0;
    slots[0].target = i === 0 ? 0 : 1;
    applySlot(0);
    applyTexts();
    sign.redraw();
    // the rest of the city's screens come back on as the power wave reaches them
    for (const [k, delay] of [[1, 1.5], [2, 2.3], [4, 1.0]]) if (k !== i) slots[k].wake = time + delay;
    flash = 0.5;
    trauma = 0.6;
    lastAction = time;
    ui.setGate(false);
    ui.showProgress(true);
    ui.setProgress(i);
    audio.setSlide(i);
    onSlideChange(i);
  }

  function encore() {
    if (time - encoreAt < 0.45) return;
    encoreAt = time;
    lastAction = time;
    const p = poses[N - 1];
    const right = new V3(1, 0, 0).applyQuaternion(p.quat);
    const up = new V3(0, 1, 0).applyQuaternion(p.quat);
    const n = quality.mobile ? 5 : 8;
    for (let k = 0; k < n; k++) {
      const side = k % 2 ? 1 : -1;
      const pos = p.center.clone()
        .addScaledVector(right, side * p.w * (0.12 + Math.random() * 0.5))
        .addScaledVector(up, (k % 3 === 2 ? -0.62 - Math.random() * 0.3 : 0.62 + Math.random() * 0.45) * p.h);
      pos.z -= 150 + Math.random() * 250;
      fireworks.burst(pos, p.h * (0.16 + Math.random() * 0.14), time + k * 0.07, k);
    }
    slots[N - 1].v = 0.34;
    slots[N - 1].target = 1;
    slots[N - 1].impact = true;
    shared.uSkyPulse.value = 1.2;
    flash = reduced ? 0.1 : 0.3;
    trauma = Math.max(trauma, 0.7);
    audio.boom(0.05, 0.3);
    audio.boom(0.35, 0.22);
  }

  function next() {
    if (!begun) {
      begin(0);
      return;
    }
    if (target < N - 1) goTo(target + 1);
    else if (Math.abs(u - target) < 0.2) encore();
  }
  function prev() {
    if (begun && target > 0) goTo(target - 1);
  }

  /* ---------------- input ---------------- */
  const listeners = [];
  const on = (el, type, fn, opts) => {
    el.addEventListener(type, fn, opts);
    listeners.push(() => el.removeEventListener(type, fn, opts));
  };
  const gesture = () => {
    if (view && begun && !audio.started) audio.start();
  };
  const setPointer = (e) => {
    const r = ui.root.getBoundingClientRect();
    pointer.tx = clamp(((e.clientX - r.left) / Math.max(r.width, 1)) * 2 - 1, -1, 1);
    pointer.ty = clamp(-(((e.clientY - r.top) / Math.max(r.height, 1)) * 2 - 1), -1, 1);
  };
  let down = null;
  on(ui.root, 'pointermove', (e) => {
    setPointer(e);
    if (e.pointerType !== 'touch' || down) pointer.active = 1;
  });
  on(ui.root, 'pointerdown', (e) => {
    if (e.target.closest && e.target.closest('.nmc-mute')) return;
    setPointer(e);
    pointer.active = 1;
    pointer.energy = Math.min(pointer.energy + 0.4, 1.5);
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, type: e.pointerType };
  });
  const release = (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    const dt = performance.now() - down.t;
    const dist = Math.hypot(dx, dy);
    const type = down.type;
    down = null;
    if (type === 'touch') pointer.active = 0;
    if (e.type === 'pointercancel') return;
    gesture();
    if (type !== 'mouse' && dist > 46 && dt < 800) {
      if (!begun) begin(0);
      else if (Math.abs(dx) > Math.abs(dy)) (dx < 0 ? next : prev)();
      else (dy < 0 ? next : prev)();
      return;
    }
    if (dist < 14 && dt < 700) {
      if (!begun) begin(0);
      else if (view) next();
    }
  };
  on(ui.root, 'pointerup', release);
  on(ui.root, 'pointercancel', release);
  on(ui.root, 'pointerleave', () => {
    if (!coarse) {
      pointer.tx *= 0.5;
      pointer.ty *= 0.5;
    }
  });
  on(ui.mute, 'click', (e) => {
    e.stopPropagation();
    if (!audio.started && begun) audio.start();
    audio.setMuted(!audio.muted);
    ui.setMuted(audio.muted);
  });
  on(window, 'keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const k = e.key;
    const isNext = k === ' ' || k === 'Enter' || k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown';
    const isPrev = k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp';
    if (!isNext && !isPrev) return;
    if (t && t.closest && t.closest('.nmc-mute') && (k === ' ' || k === 'Enter')) return;
    e.preventDefault();
    if (e.repeat) return;
    gesture();
    if (isNext) next();
    else prev();
  });
  let wheelLock = 0;
  let wheelAcc = 0;
  on(ui.root, 'wheel', (e) => {
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLock) {
      wheelLock = Math.max(wheelLock, now + 160);
      return;
    }
    wheelAcc += e.deltaY + e.deltaX;
    if (Math.abs(wheelAcc) > 40) {
      if (begun) (wheelAcc > 0 ? next : prev)();
      wheelAcc = 0;
      wheelLock = now + 900;
    }
  }, { passive: false });
  on(ui.root, 'contextmenu', (e) => e.preventDefault());

  /* ---------------- frame ---------------- */
  const P = new V3();
  const D = new V3();
  const right = new V3();
  const upv = new V3();
  const lookP = new V3();
  const prevCam = new V3();
  const camVel = new V3();
  const prevDir = new V3(0, 0, -1);
  const rayD = new V3();
  const tmp = new V3();
  const tmp2 = new V3();
  const WORLD_UP = new V3(0, 1, 0);
  const lightCands = [];
  let firstFrame = true;
  let perfAcc = 0;
  let perfN = 0;
  let perfBad = 0;
  const beamOrigins = [
    new V3(26, 78, W.sign.z + 40),
    new V3(-W.wall.flankX, W.wall.flankH + 110, W.wall.z),
    new V3(W.mega.x - 210, 30, W.mega.z + 150),
    new V3(W.roof.x - 34, W.roof.h + 46, W.roof.z - 26),
    new V3(W.tunnel.x, W.tunnel.y, W.tunnel.stationZ),
    new V3(W.tunnel.x + 21, 30, W.tunnel.mouthB + 4),
    new V3(W.tunnel.x + 21, 30, W.tunnel.mouthB + 4),
  ];
  const beamOrigin = beamOrigins[0].clone();

  function update(dt) {
    time += dt;
    shared.uTime.value = time;
    const moving = Math.abs(u - target);

    // --- rail
    const hops = Math.max(1, Math.abs(target - Math.round(u)));
    u = smoothDamp(u, target, uVel, 0.92 + Math.min(hops - 1, 3) * 0.12, dt);
    if (Math.abs(u - target) < 0.0004 && Math.abs(uVel.v) < 0.0005) {
      u = target;
      uVel.v = 0;
    }
    if (pendingReveal >= 0 && pendingReveal === target && Math.abs(u - target) < 0.16) {
      startReveal(pendingReveal);
      pendingReveal = -1;
    }
    if (firstFrame) {
      firstFrame = false;
      if (!gateMode) {
        if (view) {
          slots[startSlide].v = 0;
          pendingReveal = startSlide;
        } else {
          slots[startSlide].v = slots[startSlide].target = 1;
        }
      }
    }

    // --- display reveals
    for (let i = 0; i < N; i++) {
      const s = slots[i];
      if (s.wake && time >= s.wake) {
        s.wake = 0;
        if (target !== i) s.target = 1;
      }
      if (s.v !== s.target) {
        const sp = s.target > s.v ? 1 / s.time : 3.0;
        const before = s.v;
        s.v = s.target > s.v ? Math.min(s.target, s.v + sp * dt) : Math.max(s.target, s.v - sp * dt);
        if (s.impact && before < IMPACT_AT[i] && s.v >= IMPACT_AT[i]) {
          s.impact = false;
          audio.impact(i === N - 1 ? 1 : 0.8);
          flash = Math.max(flash, reduced ? 0.04 : 0.16);
          trauma = Math.max(trauma, 0.55);
        }
      }
      s.glitch = Math.max(0, s.glitch - dt * 3.2);
      applySlot(i);
    }

    // --- pointer
    const pk = pointer.active ? 1 : 0;
    const ptx = pointer.tx * pk;
    const pty = pointer.ty * pk;
    pointer.energy = Math.min(1.5, pointer.energy + Math.hypot(pointer.tx - pointer.lx, pointer.ty - pointer.ly) * 2.2);
    pointer.lx = pointer.tx;
    pointer.ly = pointer.ty;
    pointer.energy *= Math.exp(-dt * 2.2);
    pointer.x = damp(pointer.x, ptx, 4.5, dt);
    pointer.y = damp(pointer.y, pty, 4.5, dt);

    // --- camera
    rail.evaluate(u, P, D);
    const focus = rail.focus(u);
    const speed = Math.abs(uVel.v);
    const calm = reduced ? 0.35 : 1;
    right.crossVectors(D, WORLD_UP).normalize();
    upv.crossVectors(right, D).normalize();
    const amp = focus * 0.034;
    const underground = P.y < 0;
    const breatheX = Math.sin(time * 0.23) * 0.35 + Math.sin(time * 0.51 + 1.7) * 0.15;
    const breatheY = Math.sin(time * 0.31 + 0.6) * 0.3 + Math.sin(time * 0.47) * 0.12;
    const ox = (pointer.x + breatheX * 0.22 * calm) * amp;
    const oy = (pointer.y * 0.6 + breatheY * 0.22 * calm) * amp;
    camera.position.copy(P).addScaledVector(right, ox).addScaledVector(upv, oy);
    if (!underground && camera.position.y < 1.3) camera.position.y = 1.3;
    lookP.copy(P).addScaledVector(D, focus)
      .addScaledVector(right, pointer.x * focus * 0.016)
      .addScaledVector(upv, pointer.y * focus * 0.012);
    // bank into turns
    tmp.crossVectors(prevDir, D);
    const yawRate = dt > 0 ? tmp.y / dt : 0;
    prevDir.copy(D);
    roll = damp(roll, clamp(yawRate * 0.28, -0.42, 0.42) * calm, 3.5, dt);
    camera.up.copy(WORLD_UP).applyAxisAngle(D, roll);
    camera.lookAt(lookP);
    trauma = Math.max(0, trauma - dt * 1.6);
    if (trauma > 0 && !reduced) {
      const sh = trauma * trauma * 0.006;
      camera.rotateX(Math.sin(time * 91.7) * sh);
      camera.rotateY(Math.sin(time * 77.3 + 2) * sh);
      camera.rotateZ(Math.sin(time * 63.1 + 4) * sh * 0.6);
    }
    const fov = rail.vfov(u) + Math.min(speed * 7, 14) * calm;
    if (Math.abs(camera.fov - fov) > 0.001) camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    shared.uPx.value = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));

    camVel.copy(camera.position).sub(prevCam).divideScalar(Math.max(dt, 1e-3));
    if (camVel.length() > 900) camVel.setLength(900);
    prevCam.copy(camera.position);

    // --- pointer ray
    const tV = Math.tan((camera.fov * Math.PI) / 360);
    tmp.set(pointer.x * tV * camera.aspect, pointer.y * tV, -1).normalize();
    rain.uniforms.uPtr.value.set(tmp.x, tmp.y, tmp.z, pointer.active ? Math.min(0.45 + pointer.energy * 1.2, 1.6) : pointer.energy);
    rayD.copy(tmp).applyQuaternion(camera.quaternion);
    rain.uniforms.uCamVel.value.copy(camVel);
    rain.uniforms.uRainGain.value = smoothstep(-10, 3, camera.position.y);
    rain.mesh.visible = camera.position.y > -12;

    // --- current display reacts to the pointer
    const cur = clamp(Math.round(u), 0, N - 1);
    for (let i = 0; i < N; i++) {
      const d = displays.list[i];
      if (!d) continue;
      if (i !== cur) {
        d.setPointer(0.5, 0.5, 0);
        continue;
      }
      const pose = poses[i];
      tmp.set(0, 0, 1).applyQuaternion(pose.quat);
      const denom = rayD.dot(tmp);
      let str = 0;
      let pu = 0.5;
      let pv = 0.5;
      if (Math.abs(denom) > 1e-4) {
        const t = tmp2.copy(pose.center).sub(camera.position).dot(tmp) / denom;
        if (t > 0) {
          tmp2.copy(camera.position).addScaledVector(rayD, t).sub(pose.center);
          tmp.set(1, 0, 0).applyQuaternion(pose.quat);
          pu = tmp2.dot(tmp) / pose.w + 0.5;
          tmp.set(0, 1, 0).applyQuaternion(pose.quat);
          pv = tmp2.dot(tmp) / pose.h + 0.5;
          str = pointer.active ? Math.min(0.22 + pointer.energy * 0.9, 1.2) : pointer.energy * 0.6;
        }
      }
      d.setPointer(pu, pv, str * (moving < 0.2 ? 1 : 0));
    }
    drones.uniforms.uPtrO.value.copy(camera.position);
    drones.uniforms.uPtrD.value.copy(rayD);
    drones.uniforms.uPtrStr.value = pointer.active ? Math.min(0.35 + pointer.energy, 1.4) : pointer.energy;

    // --- pointer searchlight + street spot
    {
      const bi = clamp(Math.round(u), 0, N - 1);
      beamOrigin.lerp(beamOrigins[bi], 1 - Math.exp(-dt * 3));
      const reach = bi === 0 ? 110 : focus * 1.05;
      tmp.copy(camera.position).addScaledVector(rayD, reach);
      let spot = 0;
      if (bi === 0 && rayD.y < -0.02) {
        const t = Math.min(-camera.position.y / rayD.y, 190);
        tmp.copy(camera.position).addScaledVector(rayD, t);
        spot = t < 189 ? 1 : 0;
      }
      const gain = (bi === 4 ? 0 : 1) * (1 - smoothstep(0.12, 0.4, moving)) * (begun ? 1 : 0.6) * (pointer.active ? 1 : 0.35);
      const len = tmp.distanceTo(beamOrigin) * 1.08;
      city.setPointerBeam(beamOrigin, tmp, gain * 1.6, len);
      const sp = city.groundUniforms.uSpot.value;
      sp.set(tmp.x, tmp.z, 11, damp(sp.w, spot * gain * 26, 6, dt));
    }

    // --- power-on cascade
    if (begun && powerT < 1) powerT = Math.min(1, powerT + dt / 3.4);
    if (gateMode) {
      shared.uPowerRadius.value = begun ? 40 + powerT * powerT * 6200 : 0;
      shared.uPower.value = begun ? smoothstep(0, 1, powerT) : 0;
      sign.mat.uniforms.uOn.value = damp(sign.mat.uniforms.uOn.value, begun ? 1 : 0.12, 3, dt);
      sign.mat.uniforms.uStandby.value = begun ? 0 : 1;
      shared.uTrafficGain.value = begun ? smoothstep(0.15, 0.8, powerT) : 0.12;
    }

    // --- finale sync + beat
    const bp = audio.beatPhase();
    const beat = bp === null ? time / BEAT : bp;
    shared.uBeat.value = beat;
    shared.uPulse.value = Math.exp(-(beat - Math.floor(beat)) * 4.5);
    const atFinale = target === N - 1 && slots[N - 1].v > 0.5;
    sync = damp(sync, atFinale ? 1 : 0, atFinale ? 1.2 : 3, dt);
    shared.uSync.value = sync;
    shared.uSkyPulse.value = Math.max(shared.uSkyPulse.value * Math.exp(-dt * 2.5), sync * shared.uPulse.value * 0.5);
    city.beamUniforms.uBeamGain.value = 0.15 + sync * 0.5;
    ringT = damp(ringT, target === N - 1 && u > N - 1.6 ? 1 : 0, 1.1, dt);
    drones.uniforms.uRing.value = ringT;
    drones.uniforms.uDroneGain.value = smoothstep(4.25, 4.7, u);
    const bi = Math.floor(beat);
    if (bi !== lastBeatInt) {
      lastBeatInt = bi;
      if (sync > 0.6 && bi % (quality.mobile ? 2 : 1) === 0) {
        const p = poses[N - 1];
        tmp.set(1, 0, 0).applyQuaternion(p.quat);
        tmp2.set(0, 1, 0).applyQuaternion(p.quat);
        const side = bi % 2 ? 1 : -1;
        const pos = p.center.clone()
          .addScaledVector(tmp, side * p.w * (0.3 + Math.random() * 0.32))
          .addScaledVector(tmp2, (Math.random() < 0.5 ? 0.62 + Math.random() * 0.4 : -0.6 - Math.random() * 0.3) * p.h);
        pos.z -= 180 + Math.random() * 300;
        fireworks.burst(pos, p.h * (0.12 + Math.random() * 0.12), time, bi);
        if (bi % 2 === 0) audio.boom(0.1, 0.1);
      }
    }

    // --- lights from the displays
    lightCands.length = 0;
    for (let i = 0; i < N; i++) {
      const d = displays.list[i];
      let pos;
      let col;
      let inten;
      let range;
      if (d) {
        if (slots[i].v < 0.02 || d.light.intensity <= 0) continue;
        pos = poses[i].center;
        col = d.light.color;
        inten = d.light.intensity * slots[i].v * (i === 0 && !begun ? 0.45 : 1);
        range = d.light.range;
      } else {
        if (slots[i].v < 0.05) continue;
        pos = poses[i].center;
        col = DRONE_LIGHT;
        inten = 0.3 * slots[i].v;
        range = 1700;
      }
      const dist = pos.distanceTo(camera.position);
      lightCands.push({ pos, col, inten, range, score: (inten * range) / (dist + range * 0.3) });
    }
    lightCands.sort((a, b) => b.score - a.score);
    for (let k = 0; k < 4; k++) {
      const c = lightCands[k];
      if (c) {
        shared.uLightPos.value[k].copy(c.pos);
        shared.uLightPos.value[k].z += c.range * 0.04;
        shared.uLightCol.value[k].set(c.col.r, c.col.g, c.col.b).multiplyScalar(c.inten * (0.94 + 0.06 * Math.sin(time * 31 + k)));
        shared.uLightRange.value[k] = c.range;
      } else {
        shared.uLightCol.value[k].set(0, 0, 0);
        shared.uLightRange.value[k] = 1;
      }
    }

    // --- weather
    nextLightning -= dt;
    if (nextLightning <= 0 && !underground) {
      nextLightning = (begun ? 11 : 6) + Math.random() * (begun ? 14 : 5);
      lightning = 1;
      const a = Math.atan2(D.x, -D.z) + (Math.random() - 0.5) * 1.6;
      city.skyUniforms.uFlashDir.value.set(Math.sin(a) * 0.8, -Math.cos(a) * 0.8);
      if (view) audio.thunder();
    }
    lightning = Math.max(0, lightning - dt * 2.4);
    const lf = reduced ? lightning * 0.35 : lightning * (0.55 + 0.45 * Math.sin(time * 47));
    city.skyUniforms.uFlash.value = lf * lf * 2.2;

    // --- lazy text redraws (one per frame)
    for (let i = 0; i < N; i++) {
      const d = displays.list[i];
      if (d && d.dirty) {
        d.redraw();
        break;
      }
    }
    if (drones.dirty) drones.refresh();

    // --- post
    const pu = post.uniforms;
    pu.uTime.value = time;
    flash = Math.max(0, flash - dt * 2.6);
    glitchPost = Math.max(0, glitchPost - dt * 3);
    pu.uFlash.value = flash;
    pu.uWarp.value = damp(pu.uWarp.value, clamp(speed * 0.75, 0, 1) * calm, 8, dt);
    pu.uGlitch.value = glitchPost;
    pu.uBloom.value = 0.42 + sync * shared.uPulse.value * 0.12;

    // --- idle hint
    if (view && begun) ui.setIdleHint(target < N - 1 && moving < 0.02 && time - lastAction > 5.5);
  }

  function render() {
    city.renderReflection(renderer, camera);
    post.render(scene, camera);
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    last = now;
    resize(false);
    // long frames (slow device, throttled tab) are integrated in several short steps so the
    // journey keeps real-time pace instead of dropping into slow motion
    let remain = clamp(rawDt, 0.001, 0.4);
    while (remain > 1e-4) {
      const dt = Math.min(remain, 0.05);
      update(dt);
      remain -= dt;
    }
    render();
    // adaptive resolution
    if (rawDt < 0.1 && time > 3) {
      perfAcc += rawDt;
      perfN++;
      if (perfN >= 50) {
        const avg = perfAcc / perfN;
        perfAcc = 0;
        perfN = 0;
        perfBad = avg > 0.024 ? perfBad + 1 : 0;
        if (perfBad >= 2 && renderScale > 0.5) {
          perfBad = 0;
          renderScale = Math.max(0.5, renderScale * 0.82);
          if (renderScale < 0.85) post.setSamples(0);
          resize(true);
        }
      }
    }
  }
  let ctxLost = false;
  let everLost = false;
  function startLoop() {
    if (running || destroyed || ctxLost) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stopLoop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  let booted = false;
  on(document, 'visibilitychange', () => {
    if (!booted) return;
    if (document.hidden) {
      stopLoop();
      audio.setPaused(true);
    } else {
      startLoop();
      audio.setPaused(false);
    }
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    ctxLost = true;
    everLost = true;
    stopLoop();
  });
  on(canvas, 'webglcontextrestored', () => {
    ctxLost = false;
    post.dropTargets();
    city.dropReflection();
    post.setSize(renderer.domElement.width, renderer.domElement.height);
    city.setReflectionSize(renderer.domElement.width, renderer.domElement.height);
    if (!document.hidden) startLoop();
  });
  const onReduced = () => {
    reduced = reducedQuery.matches;
  };
  if (reducedQuery.addEventListener) {
    reducedQuery.addEventListener('change', onReduced);
    listeners.push(() => reducedQuery.removeEventListener('change', onReduced));
  }
  const ro = new ResizeObserver(() => {
    if (!destroyed) resize(false);
  });
  ro.observe(container);

  /* ---------------- boot ---------------- */
  const fonts = loadFonts();
  await Promise.race([fonts, new Promise((r) => setTimeout(r, 1400))]);
  if (destroyed) return controller();
  applyTexts();
  resize(true);
  for (const d of displays.list) if (d) d.redraw();
  drones.refresh();
  fonts.then((ok) => {
    if (!ok || destroyed) return;
    for (const d of displays.list) if (d) d.dirty = true;
    drones.setText('');
    drones.setText(slides[5]);
  });
  for (let i = 0; i < N; i++) applySlot(i);
  if (gateMode) {
    ui.setGate(true);
  } else {
    ui.showProgress(true);
    ui.setProgress(startSlide);
    audio.setSlide(startSlide);
  }
  // warm up: one hidden frame compiles every program before the veil lifts
  update(0.016);
  prevCam.copy(camera.position);
  camVel.set(0, 0, 0);
  try {
    renderer.compile(scene, camera);
  } catch (e) { /* compile is only an optimisation */ }
  update(0.016);
  render();
  booted = true;
  if (!document.hidden) startLoop();
  if (!gateMode) onSlideChange(startSlide);

  function controller() {
    return {
      goTo,
      // test hook: advance the simulation without waiting for animation frames; returns ms for one synced render
      __advance(seconds = 0, step = 1 / 30) {
        if (destroyed || ctxLost) return 0;
        let t = seconds;
        while (t > 1e-6) {
          const d = Math.min(step, t);
          update(d);
          t -= d;
        }
        const a = performance.now();
        render();
        renderer.getContext().finish();
        return performance.now() - a;
      },
      setSlides(newSlides, newFrom) {
        if (destroyed) return;
        slides = cleanSlides(newSlides);
        from = typeof newFrom === 'string' ? newFrom.trim() : '';
        applyTexts();
        const cur = clamp(Math.round(u), 0, N - 1);
        const d = displays.list[cur];
        if (d && d.dirty) {
          d.redraw();
          slots[cur].glitch = Math.max(slots[cur].glitch, 0.22);
        }
        if (cur === 5 && drones.dirty) drones.refresh();
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        stopLoop();
        ro.disconnect();
        for (const off of listeners) off();
        audio.close();
        // objects from a context that was lost earlier cannot be deleted; dropping the context frees them
        if (!everLost) {
          displays.dispose();
          rain.dispose();
          drones.dispose();
          fireworks.dispose();
          city.dispose();
          post.dispose();
          renderer.dispose();
        }
        try {
          renderer.forceContextLoss();
        } catch (e) { /* context already gone */ }
        ui.destroy();
      },
    };
  }
  return controller();
}

const DRONE_LIGHT = new THREE.Color(0.4, 0.7, 1);
