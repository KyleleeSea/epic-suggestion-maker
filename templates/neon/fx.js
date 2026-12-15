// Particle systems: rain that the pointer blows apart, the drone swarm that writes slide 5 in the
// sky (and rings the finale), and the finale fireworks.
import * as THREE from 'three';
import { GLSL_ATMOS, mulberry32 } from './common.js';
import { fitText, drawBlock } from './text.js';

const V3 = THREE.Vector3;

/* ------------------------------------------------------------------ rain */

const RAIN_VERT = /* glsl */ `
attribute vec3 aOffset; attribute float aSeed;
uniform float uTime; uniform vec3 uBox; uniform vec3 uFall; uniform vec3 uCamVel; uniform float uShutter;
uniform vec4 uPtr; uniform float uRainGain;
varying float vA; varying float vV;
void main(){
  vec3 fall=uFall*(.75+aSeed*.5);
  vec3 p=aOffset*uBox+fall*uTime;
  p=mod(p-cameraPosition+uBox*.5,uBox)-uBox*.5;
  vec3 vel=fall-uCamVel;
  vec3 head=(viewMatrix*vec4(cameraPosition+p,1.)).xyz;
  vec3 tail=(viewMatrix*vec4(cameraPosition+p-vel*uShutter,1.)).xyz;
  vec3 pv=mix(head,tail,position.y);
  // pointer wake: push streaks away from the pointer ray
  vec3 rd=normalize(uPtr.xyz);
  vec3 perp=pv-rd*dot(pv,rd);
  float pd=length(perp);
  float rad=.16*max(-pv.z,1.)+.25;
  float push=exp(-pd*pd/(rad*rad))*uPtr.w;
  pv+=perp/max(pd,1e-3)*push*rad*1.6;
  vec2 dir=normalize(head.xy-tail.xy+vec2(1e-5));
  vec2 side=vec2(-dir.y,dir.x);
  float depth=max(-pv.z,.1);
  float wd=.006+depth*.0008;
  pv.xy+=side*position.x*wd;
  float edge=length(p/(uBox*.5));
  vA=smoothstep(1.,.75,edge)*smoothstep(.6,2.2,depth)*(.55+.45*aSeed)*uRainGain*(1.-push*.6);
  vV=position.y;
  gl_Position=projectionMatrix*vec4(pv,1.);
}`;
const RAIN_FRAG = /* glsl */ `
precision highp float;
varying float vA; varying float vV;
uniform vec3 uRainTint;
void main(){
  float v=clamp(vV,0.,1.);
  float a=max(vA,0.)*(1.-v)*(.35+.65*smoothstep(0.,.12,v));
  gl_FragColor=vec4(uRainTint*a,1.);
}`;

export function createRain(ctx) {
  const { scene, shared, quality } = ctx;
  const rng = mulberry32(4242);
  const N = quality.rain;
  const off = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    off.set([rng(), rng(), rng()], i * 3);
    seed[i] = rng();
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
  geo.instanceCount = N;
  const uniforms = {
    ...shared,
    uBox: { value: new V3(40, 30, 40) },
    uFall: { value: new V3(2.5, -23, -1.5) },
    uCamVel: { value: new V3() },
    uShutter: { value: 0.022 },
    uPtr: { value: new THREE.Vector4(0, 0, -1, 0) },
    uRainGain: { value: 1 },
    uRainTint: { value: new V3(0.10, 0.13, 0.20) },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: RAIN_VERT, fragmentShader: RAIN_FRAG, uniforms,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  mesh.renderOrder = 30;
  scene.add(mesh);
  return {
    uniforms,
    mesh,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------------ drones */

const DRONE_VERT = /* glsl */ `
attribute vec3 aTarget; attribute vec4 aSeed; attribute vec3 aCol;
uniform float uTime; uniform float uPx; uniform float uForm; uniform float uRing;
uniform vec3 uCenter; uniform vec3 uRight; uniform vec3 uUp; uniform vec2 uSizeD; uniform float uDot;
uniform vec3 uRingCenter; uniform vec3 uRingRight; uniform vec3 uRingUp; uniform vec2 uRingSize;
uniform vec3 uHome; uniform vec3 uPtrO; uniform vec3 uPtrD; uniform float uPtrStr; uniform float uDroneGain; uniform float uPulse;
varying vec3 vCol; varying float vI;
${GLSL_ATMOS}
void main(){
  float a=aSeed.x*6.2831+uTime*(.05+aSeed.y*.07);
  float rr=240.+aSeed.z*560.;
  vec3 sw=uHome+vec3(cos(a)*rr,70.+aSeed.w*240.+sin(uTime*.4+aSeed.x*30.)*26.,sin(a)*rr*.5);
  sw+=vec3(sin(uTime*.7+aSeed.y*50.),cos(uTime*.6+aSeed.z*50.),sin(uTime*.5+aSeed.w*50.))*16.;
  vec3 nrm=cross(uRight,uUp);
  vec3 tp=uCenter+uRight*aTarget.x*uSizeD.x+uUp*aTarget.y*uSizeD.y+nrm*aTarget.z;
  tp+=vec3(sin(uTime*1.3+aSeed.x*40.),cos(uTime*1.1+aSeed.y*40.),0.)*uDot*.10;
  float f=smoothstep(aSeed.w*.5,aSeed.w*.5+.5,uForm);
  float fe=f*f*(3.-2.*f);
  vec3 p=mix(sw,tp,fe);
  float bell=sin(f*3.1416);
  p+=vec3(sin(aSeed.x*90.+uTime*2.),cos(aSeed.y*90.+uTime*1.7),sin(aSeed.z*90.+uTime*2.3))*70.*bell;
  // finale rings
  float ri=floor(aSeed.y*3.);
  float ra=aSeed.x*6.2831+uTime*(.10+ri*.03)*(mod(ri,2.)<.5?1.:-1.);
  vec3 rp=uRingCenter+uRingRight*cos(ra)*uRingSize.x*(.58+ri*.045)+uRingUp*sin(ra)*uRingSize.y*(.66+ri*.07);
  rp+=cross(uRingRight,uRingUp)*(aSeed.z-.5)*60.+uRingUp*sin(ra*6.+uTime)*8.;
  float g=smoothstep(aSeed.z*.5,aSeed.z*.5+.5,uRing);
  float ge=g*g*(3.-2.*g);
  p=mix(p,rp,ge);
  p+=vec3(sin(aSeed.z*70.+uTime*1.4),cos(aSeed.w*70.+uTime*1.2),sin(aSeed.x*70.+uTime*1.6))*90.*sin(g*3.1416);
  // pointer scatter
  vec3 rel=p-uPtrO; vec3 perp=rel-uPtrD*dot(rel,uPtrD); float pd=length(perp);
  float rad=.085*max(dot(rel,uPtrD),1.);
  float push=exp(-pd*pd/(rad*rad))*uPtrStr;
  p+=perp/max(pd,1e-3)*push*rad*1.1+vec3(0.,push*rad*.2,0.);
  vec4 mv=viewMatrix*vec4(p,1.);
  float formed=max(fe*(1.-ge),0.);
  float sz=mix(4.5,uDot*1.5,formed);
  gl_PointSize=clamp(uPx*sz/-mv.z,1.8,40.);
  float wv=.5+.5*sin(aTarget.x*5.-uTime*1.2+aTarget.y*2.);
  vec3 pal=mix(vec3(.15,.85,1.),vec3(1.,.15,.65),wv);
  pal=mix(pal,vec3(1.),.35);
  vec3 ringCol=mix(vec3(1.,.15,.65),vec3(.15,.85,1.),step(.5,fract(ri*.5)))*(1.+uPulse*1.2);
  vec3 base=mix(vec3(.35,.75,1.),pal,fe);
  base=mix(base,aCol,step(0.,aCol.r)*formed);
  vCol=mix(base,ringCol,ge);
  float tw=.75+.25*sin(uTime*(3.+aSeed.y*4.)+aSeed.x*50.);
  vI=uDroneGain*tw*(1.-fogAmount(p)*.8)*mix(.8,1.6,formed);
  gl_Position=projectionMatrix*mv;
}`;
const DRONE_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol; varying float vI;
void main(){
  vec2 q=gl_PointCoord-.5; float d=length(q)*2.;
  float core=smoothstep(.62,.30,d); float glow=smoothstep(1.,.0,d);
  gl_FragColor=vec4(vCol*(core*2.2+glow*glow*.55)*vI,1.);
}`;

export function createDrones(ctx) {
  const { scene, shared, quality } = ctx;
  const rng = mulberry32(777);
  const N = quality.drones;
  const target = new Float32Array(N * 3);
  const seed = new Float32Array(N * 4);
  const col = new Float32Array(N * 3).fill(-1);
  for (let i = 0; i < N; i++) seed.set([rng(), rng(), rng(), rng()], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aTarget', new THREE.BufferAttribute(target, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const uniforms = {
    ...shared,
    uForm: { value: 0 }, uRing: { value: 0 },
    uCenter: { value: new V3() }, uRight: { value: new V3(1, 0, 0) }, uUp: { value: new V3(0, 1, 0) },
    uSizeD: { value: new THREE.Vector2(1, 1) }, uDot: { value: 4 },
    uRingCenter: { value: new V3() }, uRingRight: { value: new V3(1, 0, 0) }, uRingUp: { value: new V3(0, 1, 0) },
    uRingSize: { value: new THREE.Vector2(1, 1) },
    uHome: { value: new V3(0, 0, 1350) },
    uPtrO: { value: new V3() }, uPtrD: { value: new V3(0, 0, -1) }, uPtrStr: { value: 0 },
    uDroneGain: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: DRONE_VERT, fragmentShader: DRONE_FRAG, uniforms,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 26;
  scene.add(points);

  const cv = document.createElement('canvas');
  const g = cv.getContext('2d', { willReadFrequently: true });
  let w = 1;
  let h = 1;
  let text = '';
  let dirty = false;

  function sample() {
    dirty = false;
    const ar = w / h;
    const cw = 720;
    const ch = Math.max(48, Math.round(cw / ar));
    cv.width = cw;
    cv.height = ch;
    g.fillStyle = '#000';
    g.fillRect(0, 0, cw, ch);
    const lay = fitText(g, text, cw * 0.97, ch * 0.94, { maxSize: ch * 1.3, weight: 800, lineHeight: 1.04 });
    drawBlock(g, lay, cw / 2, ch / 2, '#fff');
    const data = g.getImageData(0, 0, cw, ch).data;
    const cells = (s, out) => {
      let n = 0;
      const ox = ((cw % s) / 2) + s / 2;
      const oy = ((ch % s) / 2) + s / 2;
      for (let y = oy; y < ch; y += s) {
        for (let x = ox; x < cw; x += s) {
          const k = (Math.floor(y) * cw + Math.floor(x)) * 4;
          const m = Math.max(data[k], data[k + 1], data[k + 2]);
          if (m > 110) {
            if (out) out.push(x, y, data[k], data[k + 1], data[k + 2]);
            n++;
          }
        }
      }
      return n;
    };
    let lo = 1.2;
    let hi = 40;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      if (cells(mid) > N * 0.96) lo = mid;
      else hi = mid;
    }
    const out = [];
    const count = cells(hi, out);
    const step = hi;
    for (let i = 0; i < N; i++) {
      const src = count ? (i < count ? i : Math.floor(rng() * count)) : -1;
      if (src < 0) {
        target.set([rng() - 0.5, rng() - 0.5, 0], i * 3);
        continue;
      }
      const jitter = i < count ? 0 : 0.5;
      const x = out[src * 5] + (rng() - 0.5) * step * jitter * 2;
      const y = out[src * 5 + 1] + (rng() - 0.5) * step * jitter * 2;
      target.set([x / cw - 0.5, 0.5 - y / ch, (rng() - 0.5) * 6], i * 3);
      const r = out[src * 5 + 2] / 255;
      const gg = out[src * 5 + 3] / 255;
      const b = out[src * 5 + 4] / 255;
      const sat = Math.max(r, gg, b) - Math.min(r, gg, b);
      if (sat > 0.22) col.set([r * r * 1.3, gg * gg * 1.3, b * b * 1.3], i * 3);
      else col.set([-1, -1, -1], i * 3);
    }
    geo.attributes.aTarget.needsUpdate = true;
    geo.attributes.aCol.needsUpdate = true;
    uniforms.uDot.value = (step / cw) * w;
  }

  return {
    uniforms,
    setPose(pose) {
      uniforms.uCenter.value.copy(pose.center);
      uniforms.uRight.value.set(1, 0, 0).applyQuaternion(pose.quat);
      uniforms.uUp.value.set(0, 1, 0).applyQuaternion(pose.quat);
      uniforms.uSizeD.value.set(pose.w, pose.h);
      if (Math.abs(pose.w - w) > 0.5 || Math.abs(pose.h - h) > 0.5) dirty = true;
      w = pose.w;
      h = pose.h;
    },
    setRingPose(pose) {
      uniforms.uRingCenter.value.copy(pose.center);
      uniforms.uRingRight.value.set(1, 0, 0).applyQuaternion(pose.quat);
      uniforms.uRingUp.value.set(0, 1, 0).applyQuaternion(pose.quat);
      uniforms.uRingSize.value.set(pose.w, pose.h);
    },
    setText(t) {
      if (t !== text) {
        text = t;
        dirty = true;
      }
    },
    get dirty() {
      return dirty;
    },
    refresh() {
      if (dirty) sample();
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/* ------------------------------------------------------------------ fireworks */

const BURSTS = 12;
const FW_VERT = /* glsl */ `
attribute vec3 aDir; attribute vec2 aInfo;
uniform float uTime; uniform float uPx;
uniform vec3 uBurstPos[${BURSTS}]; uniform vec3 uBurstCol[${BURSTS}]; uniform vec2 uBurstT[${BURSTS}];
varying vec3 vCol;
void main(){
  int b=int(aInfo.x+.5);
  float age=uTime-uBurstT[b].x;
  float life=2.4+aInfo.y*1.1;
  if(age<0.||age>life){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; vCol=vec3(0.); return; }
  float size=uBurstT[b].y;
  float k=(1.-exp(-age*1.7))/1.7;
  vec3 p=uBurstPos[b]+aDir*size*k*1.7+vec3(0.,-size*.045*age*age,0.);
  vec4 mv=viewMatrix*vec4(p,1.);
  float fade=pow(clamp(1.-age/life,0.,1.),1.4);
  float tw=.6+.4*sin(uTime*(18.+aInfo.y*20.)+aInfo.y*90.);
  vec3 c=mix(vec3(1.),uBurstCol[b],smoothstep(0.,.35,age));
  vCol=c*fade*tw*(4.+10.*exp(-age*4.));
  gl_PointSize=clamp(uPx*size*.075/-mv.z,3.5,34.)*(.55+.45*fade);
  gl_Position=projectionMatrix*mv;
}`;
const FW_FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main(){ float d=length(gl_PointCoord-.5)*2.; float a=clamp(1.-d,0.,1.); float core=clamp(1.-d*2.6,0.,1.); gl_FragColor=vec4(vCol*(core*core*1.6+a*a*a*.35),1.); }`;

export function createFireworks(ctx) {
  const { scene, shared, quality } = ctx;
  const rng = mulberry32(31337);
  const PER = quality.mobile ? 260 : 520;
  const N = BURSTS * PER;
  const dir = new Float32Array(N * 3);
  const info = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const z = rng() * 2 - 1;
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    const sp = 0.72 + rng() * 0.28;
    dir.set([r * Math.cos(a) * sp, z * sp, r * Math.sin(a) * sp], i * 3);
    info.set([Math.floor(i / PER), rng()], i * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 2));
  const uniforms = {
    ...shared,
    uBurstPos: { value: Array.from({ length: BURSTS }, () => new V3()) },
    uBurstCol: { value: Array.from({ length: BURSTS }, () => new V3(1, 1, 1)) },
    uBurstT: { value: Array.from({ length: BURSTS }, () => new THREE.Vector2(-100, 1)) },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: FW_VERT, fragmentShader: FW_FRAG, uniforms,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 27;
  scene.add(points);
  let next = 0;
  const palette = [[1, 0.15, 0.65], [0.15, 0.85, 1], [0.75, 1, 0.2], [1, 0.85, 0.95], [0.45, 0.4, 1]];
  return {
    burst(pos, size, time, colorIndex) {
      const b = next;
      next = (next + 1) % BURSTS;
      uniforms.uBurstPos.value[b].copy(pos);
      const ci = Number.isFinite(colorIndex) ? Math.floor(colorIndex) : Math.floor(Math.random() * palette.length);
      const c = palette[((ci % palette.length) + palette.length) % palette.length];
      uniforms.uBurstCol.value[b].set(c[0], c[1], c[2]);
      uniforms.uBurstT.value[b].set(time, size);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
