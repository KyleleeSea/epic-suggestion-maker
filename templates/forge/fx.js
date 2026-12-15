// Titan's Forge — particle and energy systems: embers/ash, sparks, lightning, mist, eruption.
import * as THREE from 'three';
import { COMMON, NOISE } from './glsl.js';

// ---------------------------------------------------------------- embers & ash (GPU, wraps around the camera)
export class Embers {
  constructor(G, count, pxScale) {
    const geo = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.u = {
      ...G,
      uBox: { value: new THREE.Vector3(520, 300, 520) },
      uPx: { value: pxScale },
      uDensity: { value: 1 },
      uPtrO: { value: new THREE.Vector3() }, uPtrD: { value: new THREE.Vector3(0, 0, -1) }, uPtrPow: { value: 0 },
      uWind: { value: new THREE.Vector3(3, 0, 1.5) },
      uSuck: { value: new THREE.Vector4(0, 0, 0, 0) },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 aSeed;
        uniform float uTime; uniform vec3 uBox; uniform float uPx; uniform float uDensity; uniform float uAbove;
        uniform vec3 uPtrO; uniform vec3 uPtrD; uniform float uPtrPow; uniform vec3 uWind; uniform vec4 uSuck;
        varying vec4 vCol;
        void main(){
          float kind = step(0.78, aSeed.w);
          float r1 = fract(aSeed.w*7.31), r2 = fract(aSeed.w*13.7), r3 = fract(aSeed.w*29.3);
          vec3 p = aSeed.xyz * uBox;
          float rise = mix(mix(5.0, 20.0, r1), -4.0, kind);
          p.y += uTime * rise;
          p.xz += uWind.xz * uTime * (0.5 + r2);
          p.x += sin(uTime*0.35 + aSeed.y*40.0)*9.0;
          p.z += cos(uTime*0.28 + aSeed.x*40.0)*9.0;
          vec3 rel = mod(p - cameraPosition + uBox*0.5, uBox) - uBox*0.5;
          vec3 wp = rel + cameraPosition;
          wp += vec3(sin(wp.y*0.06 + uTime*1.4 + r1*30.0), sin(uTime*0.9 + r2*20.0)*0.6, cos(wp.y*0.05 + uTime*1.1 + r3*50.0)) * 2.6;
          // the pointer's heat stirs a vortex along its ray
          vec3 pr = wp - uPtrO; float along = dot(pr, uPtrD); vec3 rad = pr - uPtrD*along; float rd = length(rad);
          float infl = uPtrPow * exp(-rd*rd/700.0) * smoothstep(0.0, 30.0, along);
          float ang = infl * 2.6;
          vec3 tang = cross(uPtrD, rad);
          rad = rad*cos(ang) + tang*sin(ang);
          wp = uPtrO + uPtrD*along + rad*(1.0 - 0.4*infl);
          // charge / implosion point
          vec3 sv = uSuck.xyz - wp; float sd = length(sv);
          wp += sv * uSuck.w * exp(-sd/90.0) * 0.85;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = -mv.z;
          float flick = 0.55 + 0.45*sin(uTime*(3.0 + r2*9.0) + r3*60.0);
          float size = mix(mix(0.10, 0.42, r3*r3), mix(0.2, 0.55, r3), kind);
          float px = size * uPx / max(dist, 1.0);
          float alt = smoothstep(430.0, 250.0, wp.y);
          float temp = r1 * flick;
          vec3 ember = mix(vec3(1.5,0.22,0.02), vec3(3.4,1.5,0.35), temp);
          ember *= 0.5 + 1.3*infl + uSuck.w*1.5*exp(-sd/60.0);
          vec3 ash = vec3(0.16,0.12,0.11) * (0.6 + 0.4*flick) + vec3(0.5,0.12,0.02)*0.25*alt;
          vec3 frost = vec3(0.5,0.65,0.95) * (0.35 + 0.8*flick*r1);
          vec3 c = mix(ember*alt, ash, kind);
          c = mix(c, frost, uAbove*(1.0 - alt*0.3));
          float fade = smoothstep(2.5, 14.0, dist) * (1.0 - smoothstep(uBox.x*0.36, uBox.x*0.5, length(rel)));
          float show = step(fract(aSeed.w*91.7), uDensity);
          float a = fade * show * clamp(px, 0.0, 1.0) * (1.0 - 0.75*smoothstep(10.0, 34.0, px));
          gl_PointSize = clamp(px*2.4, 1.5, 70.0) * show;
          vCol = vec4(c, a);
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vCol;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          float a = exp(-r*46.0) + 0.22*exp(-r*11.0) - 0.014;
          if (a <= 0.0) discard;
          gl_FragColor = vec4(vCol.rgb * a * vCol.a, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  dispose() { this.points.geometry.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- sparks (CPU pool, velocity-stretched streaks)
export class Sparks {
  constructor(max) {
    this.max = max;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max * 2);  // remaining, total
    this.aux = new Float32Array(max * 2);   // heat tint, size
    this.cursor = 0; this.alive = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.aLife = new THREE.InstancedBufferAttribute(this.life, 2).setUsage(THREE.DynamicDrawUsage);
    this.aAux = new THREE.InstancedBufferAttribute(this.aux, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos); geo.setAttribute('iVel', this.aVel);
    geo.setAttribute('iLife', this.aLife); geo.setAttribute('iAux', this.aAux);
    geo.instanceCount = max;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec3 iVel; attribute vec2 iLife; attribute vec2 iAux;
        varying vec2 vQ; varying vec3 vCol;
        void main(){
          float k = clamp(iLife.x / max(iLife.y, 1e-3), 0.0, 1.0);
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          vec3 vv = mat3(viewMatrix) * iVel;
          float sp = length(vv.xy);
          vec2 dir = sp > 1e-3 ? vv.xy/sp : vec2(0.0, 1.0);
          float w = iAux.y * (0.35 + 0.65*k) * max(1.0, -mv.z*0.0022);
          float len = w + min(length(iVel)*0.05, 9.0) * (0.4 + 0.6*k);
          vec2 off = dir*position.y*len + vec2(-dir.y, dir.x)*position.x*w;
          mv.xy += off * step(0.0001, iLife.x);
          gl_Position = projectionMatrix * mv;
          vQ = position.xy*2.0;
          vec3 hot = mix(vec3(2.2,0.35,0.03), vec3(5.0,2.6,0.8), k*k);
          vec3 cold = vec3(1.6,2.4,5.0);
          vCol = mix(hot, cold, iAux.x) * (0.25 + 0.75*k) * step(0.0001, iLife.x);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying vec3 vCol;
        void main(){
          float a = exp(-vQ.x*vQ.x*5.0) * (1.0 - smoothstep(0.5, 1.0, abs(vQ.y)));
          gl_FragColor = vec4(vCol*a, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.geo = geo; this.base = base;
    this.floorY = -1e9;
  }

  emit(x, y, z, vx, vy, vz, life, cold = 0, size = 0.28) {
    const i = this.cursor; this.cursor = (i + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i * 2] = life; this.life[i * 2 + 1] = life;
    this.aux[i * 2] = cold; this.aux[i * 2 + 1] = size;
    this.alive = Math.max(this.alive, 1);
  }

  burst(origin, count, speed, opts = {}) {
    const { dir = null, spread = 1, life = 1.6, cold = 0, size = 0.28, up = 0.35 } = opts;
    for (let n = 0; n < count; n++) {
      let x = Math.random() * 2 - 1, y = Math.random() * 2 - 1, z = Math.random() * 2 - 1;
      const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      if (dir) { x = dir.x + x * spread; y = dir.y + y * spread; z = dir.z + z * spread; }
      const s = speed * (0.25 + Math.random() * Math.random() * 1.1);
      this.emit(origin.x, origin.y, origin.z, x * s, y * s + speed * up * Math.random(), z * s, life * (0.35 + Math.random() * 0.9), cold, size * (0.6 + Math.random() * 0.9));
    }
  }

  update(dt) {
    if (!this.alive) return;
    const { pos, vel, life } = this; let any = 0;
    const drag = Math.exp(-dt * 0.9), g = 62 * dt;
    for (let i = 0; i < this.max; i++) {
      if (life[i * 2] <= 0) continue;
      life[i * 2] -= dt;
      if (life[i * 2] <= 0) { life[i * 2] = 0; continue; }
      any = 1;
      const j = i * 3;
      vel[j] *= drag; vel[j + 1] = vel[j + 1] * drag - g; vel[j + 2] *= drag;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < this.floorY) { pos[j + 1] = this.floorY; vel[j + 1] *= -0.3; vel[j] *= 0.6; vel[j + 2] *= 0.6; }
    }
    this.alive = any;
    this.aPos.needsUpdate = true; this.aVel.needsUpdate = true; this.aLife.needsUpdate = true; this.aAux.needsUpdate = true;
  }

  dispose() { this.geo.dispose(); this.base.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- lightning
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

class Bolt {
  constructor(maxSeg) {
    this.maxSeg = maxSeg;
    const n = maxSeg * 4;
    this.start = new Float32Array(n * 3); this.end = new Float32Array(n * 3);
    this.side = new Float32Array(n * 3); // side, endFlag, brightness
    const idx = new Uint16Array(maxSeg * 6);
    for (let i = 0; i < maxSeg; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
      this.side.set([-1, 0, 1, 1, 0, 1, -1, 1, 1, 1, 1, 1], v * 3);
    }
    const geo = new THREE.BufferGeometry();
    this.aStart = new THREE.BufferAttribute(this.start, 3).setUsage(THREE.DynamicDrawUsage);
    this.aEnd = new THREE.BufferAttribute(this.end, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSide = new THREE.BufferAttribute(this.side, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aStart); geo.setAttribute('aEnd', this.aEnd); geo.setAttribute('aSide', this.aSide);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.u = { uPower: { value: 0 }, uWidth: { value: 1 }, uCol: { value: new THREE.Color(0.7, 0.82, 1) } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec3 aEnd; attribute vec3 aSide;
        uniform float uWidth;
        varying float vS; varying float vB;
        void main(){
          vec4 p0 = viewMatrix * vec4(position, 1.0);
          vec4 p1 = viewMatrix * vec4(aEnd, 1.0);
          vec2 d = p1.xy - p0.xy; float l = length(d); d = l > 1e-4 ? d/l : vec2(0.0, 1.0);
          vec4 p = mix(p0, p1, aSide.y);
          float w = uWidth * aSide.z * max(1.0, -p.z*0.0028);
          p.xy += vec2(-d.y, d.x) * aSide.x * w + d * (aSide.y*2.0 - 1.0) * w * 0.5;
          gl_Position = projectionMatrix * p;
          vS = aSide.x; vB = aSide.z;
        }`,
      fragmentShader: /* glsl */`
        uniform float uPower; uniform vec3 uCol;
        varying float vS; varying float vB;
        void main(){
          float core = exp(-vS*vS*18.0);
          float halo = exp(-vS*vS*3.0);
          vec3 c = (vec3(1.0)*core*9.0 + uCol*halo*3.0) * uPower * vB;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 7;
    this.geo = geo;
    this.t = 0; this.life = 0; this.power = 0; this.pts = 0;
    this.pos = new THREE.Vector3();
  }

  _branch(from, to, jitter, depth, bright, out) {
    const pts = [from.clone(), to.clone()];
    for (let d = 0; d < depth; d++) {
      for (let i = pts.length - 2; i >= 0; i--) {
        const a = pts[i], b = pts[i + 1];
        const len = a.distanceTo(b);
        const m = a.clone().lerp(b, 0.4 + Math.random() * 0.2);
        m.x += (Math.random() - 0.5) * len * jitter; m.y += (Math.random() - 0.5) * len * jitter * 0.5; m.z += (Math.random() - 0.5) * len * jitter;
        pts.splice(i + 1, 0, m);
      }
    }
    for (let i = 0; i < pts.length - 1; i++) out.push(pts[i], pts[i + 1], bright);
    return pts;
  }

  fire(from, to, { forks = 3, width = 1.6, life = 0.42, power = 1 } = {}) {
    const segs = [];
    const main = this._branch(from, to, 0.36, 5, 1, segs);
    for (let f = 0; f < forks; f++) {
      const i = 3 + Math.floor(Math.random() * (main.length - 8));
      const a = main[i];
      const dir = _a.copy(to).sub(from).multiplyScalar(0.18 + Math.random() * 0.3);
      const len = dir.length();
      _b.set(Math.random() - 0.5, -Math.random() * 0.3, Math.random() - 0.5).multiplyScalar(len * 1.5);
      const end = _c.copy(a).add(dir).add(_b);
      const sub = this._branch(a, end, 0.42, 3, 0.5, segs);
      if (Math.random() < 0.5) {
        const a2 = sub[4];
        const end2 = a2.clone().add(dir.multiplyScalar(0.5)).add(_b.multiplyScalar(-0.5));
        this._branch(a2, end2, 0.45, 2, 0.3, segs);
      }
    }
    const n = Math.min(this.maxSeg, segs.length / 3);
    for (let i = 0; i < n; i++) {
      const a = segs[i * 3], b = segs[i * 3 + 1], br = segs[i * 3 + 2];
      for (let k = 0; k < 4; k++) {
        const o = (i * 4 + k) * 3;
        this.start[o] = a.x; this.start[o + 1] = a.y; this.start[o + 2] = a.z;
        this.end[o] = b.x; this.end[o + 1] = b.y; this.end[o + 2] = b.z;
        this.side[o + 2] = br;
      }
    }
    this.aStart.needsUpdate = true; this.aEnd.needsUpdate = true; this.aSide.needsUpdate = true;
    this.geo.setDrawRange(0, n * 6);
    this.u.uWidth.value = width;
    this.t = 0; this.life = life; this.power = power;
    this.pos.copy(from).lerp(to, 0.55);
    this.mesh.visible = true;
    this.seed = Math.random() * 10;
  }

  update(dt) {
    if (!this.mesh.visible) return 0;
    this.t += dt;
    const k = this.t / this.life;
    if (k >= 1) { this.mesh.visible = false; this.u.uPower.value = 0; return 0; }
    // strobing restrikes that decay
    const strobe = 0.55 + 0.45 * Math.sin(this.t * 62 + this.seed) * Math.sin(this.t * 23 + this.seed * 2);
    const env = Math.pow(1 - k, 1.6) * (k < 0.06 ? k / 0.06 : 1);
    const p = this.power * env * (0.35 + 0.65 * Math.max(0, strobe));
    this.u.uPower.value = p;
    return p;
  }

  dispose() { this.geo.dispose(); this.mat.dispose(); }
}

export class Lightning {
  constructor(scene, count = 3) {
    this.bolts = [];
    for (let i = 0; i < count; i++) { const b = new Bolt(260); this.bolts.push(b); scene.add(b.mesh); }
    this.flash = 0; this.flashPos = new THREE.Vector3(0, 300, 0);
    this.next = 0;
  }
  strike(from, to, opts) {
    const b = this.bolts[this.next]; this.next = (this.next + 1) % this.bolts.length;
    b.fire(from, to, opts);
    return b;
  }
  update(dt) {
    let best = 0, bp = null;
    for (const b of this.bolts) { const p = b.update(dt); if (p > best) { best = p; bp = b.pos; } }
    this.flash = best;
    if (bp) this.flashPos.copy(bp);
  }
  dispose() { this.bolts.forEach((b) => { b.mesh.removeFromParent(); b.dispose(); }); }
}

// ---------------------------------------------------------------- puffs: mist, smoke, ash plume (instanced soft billboards)
export class Puffs {
  // items: [{x,y,z,size,seed,rise,spin}] in the parent's local space
  constructor(G, items, opts = {}) {
    const { color = [0.5, 0.12, 0.03], dark = [0.02, 0.018, 0.02], opacity = 0.5, loop = 0, additive = false, lit = 1, stretch = 1, top = 0 } = opts;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    const n = items.length;
    const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    items.forEach((it, i) => {
      a.set([it.x, it.y, it.z, it.size], i * 4);
      b.set([it.seed ?? Math.random(), it.rise ?? 0, it.spin ?? (Math.random() - 0.5) * 0.2, it.alpha ?? 1], i * 4);
    });
    geo.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
    geo.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
    geo.instanceCount = n;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.u = {
      ...G,
      uColor: { value: new THREE.Color(...color) }, uDark: { value: new THREE.Color(...dark) },
      uOpacity: { value: opacity }, uLoop: { value: loop }, uLit: { value: lit }, uStretch: { value: stretch },
      uPower: { value: 1 }, uTop: { value: top },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, premultipliedAlpha: !additive,
      vertexShader: /* glsl */`
        attribute vec4 iA; attribute vec4 iB;
        uniform float uTime; uniform float uLoop; uniform float uStretch;
        varying vec2 vQ; varying vec4 vP; varying vec3 vWorld; varying float vAge;
        void main(){
          vec3 c = iA.xyz; float size = iA.w; float age = 0.0;
          if (uLoop > 0.0) {
            age = fract(uTime/uLoop*(0.6 + 0.8*fract(iB.x*7.7)) + iB.x);
            c.y += age * iB.y;
            c.xz += (vec2(fract(iB.x*3.3), fract(iB.x*5.9)) - 0.5) * age * iB.y * 0.45;
            size *= 0.55 + age*1.3;
          } else {
            c.x += sin(uTime*0.05 + iB.x*40.0) * size*0.12;
            c.y += sin(uTime*0.07 + iB.x*17.0) * size*0.03;
          }
          vec4 wc = modelMatrix * vec4(c, 1.0);
          vec4 mv = viewMatrix * wc;
          float ang = iB.x*6.28 + uTime*iB.z;
          vec2 q = position.xy;
          vec2 rq = vec2(q.x*cos(ang) - q.y*sin(ang), q.x*sin(ang) + q.y*cos(ang));
          mv.xy += rq * size * vec2(1.0, uStretch);
          gl_Position = projectionMatrix * mv;
          vQ = q*2.0; vP = vec4(iB.x, iB.w, -mv.z, size); vWorld = wc.xyz; vAge = age;
        }`,
      fragmentShader: /* glsl */`
        ${COMMON}
        uniform vec3 uColor; uniform vec3 uDark; uniform float uOpacity; uniform float uLoop; uniform float uLit; uniform float uPower; uniform float uTop;
        varying vec2 vQ; varying vec4 vP; varying vec3 vWorld; varying float vAge;
        void main(){
          float r = length(vQ);
          if (r > 1.0) discard;
          float n = fbm3(vQ*1.6 + vP.x*31.0 + uTime*0.03);
          float a = smoothstep(1.0, 0.15, r + (n - 0.5)*0.7);
          a *= uOpacity * vP.y * smoothstep(vP.w*0.04 + 3.0, vP.w*0.32 + 20.0, vP.z);
          if (uLoop > 0.0) a *= smoothstep(0.0, 0.12, vAge) * (1.0 - smoothstep(0.55, 1.0, vAge));
          float under = clamp(0.5 - vQ.y*0.5*(1.0 - 2.0*uTop) + (n - 0.5)*0.5, 0.0, 1.0);
          under = mix(under, under*under, uTop);
          vec3 col = mix(uDark, uColor, under*uLit*(uLoop > 0.0 ? (1.0 - vAge*0.75) : 1.0)) * uPower;
          vec3 fd = uFlashPos - vWorld;
          col += uFlashCol * uFlash * (0.25 + n) * 0.5 / (1.0 + dot(fd, fd)*0.00002);
          col = applyFog(col, vWorld);
          #ifdef PUFF_ADD
            gl_FragColor = vec4(col*a, 1.0);
          #else
            gl_FragColor = vec4(col*a, a);
          #endif
        }`,
      defines: additive ? { PUFF_ADD: 1 } : {},
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.geo = geo; this.base = base;
  }
  dispose() { this.geo.dispose(); this.base.dispose(); this.mat.dispose(); }
}

// ---------------------------------------------------------------- eruption fountain (GPU ballistic points)
export class Fountain {
  constructor(G, count, pxScale, opts = {}) {
    const { speed = 150, spread = 0.42, gravity = 46, life = 6, size = 5 } = opts;
    const geo = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.u = {
      ...G,
      uPx: { value: pxScale }, uPower: { value: 0 }, uSpeed: { value: speed }, uSpread: { value: spread },
      uGravity: { value: gravity }, uLife: { value: life }, uSize: { value: size },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 aSeed;
        uniform float uTime; uniform float uPx; uniform float uPower; uniform float uSpeed; uniform float uSpread;
        uniform float uGravity; uniform float uLife; uniform float uSize;
        varying vec4 vCol;
        void main(){
          float life = uLife * (0.55 + 0.45*aSeed.y);
          float ph = fract(uTime/life + aSeed.x);
          float t = ph * life;
          float az = aSeed.z * 6.2832;
          float sp = uSpread * sqrt(aSeed.w) * (0.6 + 0.7*uPower);
          vec3 dir = normalize(vec3(cos(az)*sp, 1.0, sin(az)*sp));
          float v = uSpeed * (0.45 + 0.75*fract(aSeed.w*17.3)) * (0.55 + 0.6*uPower);
          vec3 p = dir*v*t + vec3(0.0, -0.5*uGravity*t*t, 0.0);
          p.xz += vec2(cos(az), sin(az)) * 14.0 * aSeed.y;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vec4 mv = viewMatrix * wp;
          gl_Position = projectionMatrix * mv;
          float cool = 1.0 - ph;
          vec3 c = mix(vec3(1.1,0.1,0.0), vec3(5.0,2.0,0.4), cool*cool);
          float show = step(fract(aSeed.x*53.1), 0.25 + 0.75*uPower);
          float px = uSize * (0.5 + aSeed.y) * uPx / max(-mv.z, 1.0);
          gl_PointSize = max(px, 1.5) * show;
          vCol = vec4(c * (0.3 + 0.9*uPower) * smoothstep(0.0, 0.03, ph) * cool, show);
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vCol;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float a = exp(-dot(d, d)*12.0) - 0.05;
          if (a <= 0.0 || vCol.a < 0.5) discard;
          gl_FragColor = vec4(vCol.rgb*a, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
  dispose() { this.points.geometry.dispose(); this.mat.dispose(); }
}

export { NOISE };
