// The megacity: instanced towers with shader-generated windows, wet ground with a real planar
// reflection, sky, flying traffic, searchlights, beacons and the maglev tunnel.
import * as THREE from 'three';
import { GLSL_NOISE, GLSL_ATMOS, GLSL_LIGHTS, mulberry32, clamp, lerp, smoothstep } from './common.js';
import { W } from './world.js';

const V3 = THREE.Vector3;

/* ------------------------------------------------------------------ glyph atlas */

// 64 original abstract signage glyphs (strokes on a 3x3 lattice) so the city's own signs
// never compete with the maker's words and never pretend to be a real script.
function makeGlyphAtlas(rng) {
  const S = 512;
  const C = S / 8;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineCap = 'square';
  g.lineJoin = 'miter';
  for (let n = 0; n < 64; n++) {
    const ox = (n % 8) * C;
    const oy = Math.floor(n / 8) * C;
    const pad = 12;
    const step = (C - pad * 2) / 2;
    const pt = (i, j) => [ox + pad + i * step, oy + pad + j * step];
    g.lineWidth = 5.5;
    const strokes = 2 + Math.floor(rng() * 3);
    let ci = Math.floor(rng() * 3);
    let cj = Math.floor(rng() * 3);
    for (let s = 0; s < strokes; s++) {
      let ni = ci;
      let nj = cj;
      if (rng() < 0.5) ni = Math.floor(rng() * 3);
      else nj = Math.floor(rng() * 3);
      if (ni === ci && nj === cj) ni = (ci + 1 + Math.floor(rng() * 2)) % 3;
      g.beginPath();
      g.moveTo(...pt(ci, cj));
      g.lineTo(...pt(ni, nj));
      g.stroke();
      if (rng() < 0.55) {
        ci = ni;
        cj = nj;
      } else {
        ci = Math.floor(rng() * 3);
        cj = Math.floor(rng() * 3);
      }
    }
    const extra = rng();
    if (extra < 0.3) {
      const [x, y] = pt(Math.floor(rng() * 3), Math.floor(rng() * 3));
      g.fillRect(x - 5, y - 5, 10, 10);
    } else if (extra < 0.5) {
      const [x, y] = pt(1, 1);
      g.beginPath();
      g.arc(x, y, step * (0.5 + rng() * 0.45), rng() * 6, rng() * 6 + 2.4);
      g.stroke();
    } else if (extra < 0.62) {
      const [x, y] = pt(0, 2);
      g.fillRect(x - 3, y + 2, step * 2 + 6, 4);
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

/* ------------------------------------------------------------------ towers */

const TOWER_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute float aTaper;
varying vec3 vObj; varying vec3 vScale; varying vec3 vN; varying vec3 vWN; varying vec3 vW; varying vec4 vSeed;
void main(){
  vec3 p=position;
  p.xz*=mix(1.,aTaper,p.y);
  vObj=p; vSeed=aSeed; vN=normal;
  vScale=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
  vWN=normalize(mat3(instanceMatrix)*(normal/vScale));
  vec4 wp=instanceMatrix*vec4(p,1.);
  vW=wp.xyz;
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;

const TOWER_FRAG = /* glsl */ `
precision highp float;
varying vec3 vObj; varying vec3 vScale; varying vec3 vN; varying vec3 vWN; varying vec3 vW; varying vec4 vSeed;
uniform float uTime; uniform sampler2D tGlyph;
uniform float uPowerRadius; uniform vec2 uPowerOrigin; uniform float uSync; uniform float uBeat; uniform float uPulse;
${GLSL_NOISE}
${GLSL_ATMOS}
${GLSL_LIGHTS}
vec3 pal(float r){
  if(r<.42) return vec3(1.,.10,.62);
  if(r<.78) return vec3(.05,.85,1.);
  if(r<.92) return vec3(.70,1.,.12);
  return vec3(.32,.30,1.);
}
vec3 wpal(float r){
  if(r<.60) return vec3(.55,.76,1.);
  if(r<.80) return vec3(1.,.90,.76);
  if(r<.90) return vec3(.12,.92,1.);
  if(r<.96) return vec3(1.,.16,.60);
  return vec3(.72,1.,.18);
}
void main(){
  vec3 N=normalize(vWN);
  vec3 toC=cameraPosition-vW; float dist=length(toC); vec3 V=toC/dist;
  float rnd=vSeed.x; float styleI=floor(vSeed.y+.001); float kind=fract(vSeed.y); float hue=vSeed.z; float flags=vSeed.w;
  float fCorner=mod(flags,2.); float fBand=mod(floor(flags/2.),2.); float fAd=mod(floor(flags/4.),2.);
  vec3 accent=pal(hue);
  float H=vScale.y; float y=vObj.y*H;
  float isRoof=step(.5,abs(vN.y));
  float pd=length(vW.xz-uPowerOrigin);
  float power=1.-smoothstep(uPowerRadius-260.,uPowerRadius,pd+(hash11(rnd*91.)-.5)*300.);
  vec3 albedo=mix(vec3(.020,.024,.040),vec3(.040,.034,.056),hash11(rnd*3.7));
  vec3 emis=vec3(0.);
  float glass=0.;
  float wave=.5+.5*sin(pd*.006-uBeat*6.2831);
  float pulse=1.+uSync*(uPulse*1.7*wave+.25);
  if(styleI<.5){
    if(isRoof>.5){
      vec2 r=vObj.xz*vScale.xz;
      float ex=min(vScale.x*.5-abs(r.x),vScale.z*.5-abs(r.y));
      emis+=accent*smoothstep(1.6,.2,ex)*fCorner*.9*power;
      albedo*=.7;
    } else {
      float fw; vec2 fuv;
      if(abs(vN.x)>.5){ fw=vScale.z; fuv=vec2(vObj.z*vScale.z+fw*.5,y); }
      else { fw=vScale.x; fuv=vec2(vObj.x*vScale.x+fw*.5,y); }
      float s1=hash11(rnd*17.3), s2=hash11(rnd*29.1), s3=hash11(rnd*43.7);
      vec2 cell=vec2(mix(2.6,5.2,s1),mix(3.4,4.4,s2));
      if(kind>.8) cell.x=mix(1.6,2.6,s1);
      vec2 g=fuv/cell; vec2 id=floor(g); vec2 f=fract(g);
      vec2 gid=id;
      if(kind>.8) gid.y=floor(id.y/6.); else if(kind>.55) gid.x=floor(id.x/4.);
      float wr=hash21(gid+rnd*113.);
      float fr=hash11(id.y*1.37+rnd*51.);
      float litP=mix(.10,.44,s3*s3);
      if(kind<=.8){ litP=mix(litP,.95,step(.90,fr)); litP=mix(litP,.03,step(fr,.10)); }
      litP=mix(litP,.94,uSync*.85);
      float tog=step(.992,hash21(gid*1.7+floor(uTime*.2+wr*8.)));
      float lit=abs(step(1.-litP,wr)-tog);
      float wx=smoothstep(.06,.14,f.x)*smoothstep(.06,.14,1.-f.x);
      float wy=smoothstep(.16,.26,f.y)*smoothstep(.08,.16,1.-f.y);
      if(kind>.8) wy=1.; else if(kind>.55) wx=1.;
      else {
        float blind=mix(1.,step(f.y,.42+.5*hash21(gid+2.2)),step(.6,hash21(gid+4.4)));
        wy*=blind;
        float pk=floor(mix(4.,8.,s2));
        lit*=step(.5,mod(id.x,pk))+step(s2,.35);
      }
      lit=min(lit,1.)*step(.5,mod(id.y,floor(mix(14.,26.,s1))));
      float hb=hash21(gid+7.7+rnd); float b=.16+1.4*hb*hb;
      vec3 wbase=wpal(hash11(rnd*61.));
      vec3 wc=mix(wbase*mix(vec3(1.),vec3(1.12,.94,.82),hash21(gid+5.5)),wpal(hash21(gid+3.3)),step(.94,hash21(gid+9.1)));
      wc=mix(wc,mix(vec3(1.,.2,.7),vec3(.1,.9,1.),wave),uSync*.55);
      float lod=max(fwidth(g.x),fwidth(g.y));
      float far=smoothstep(.25,.8,lod);
      float win=mix(wx*wy*lit*b,litP*.30,far);
      emis+=mix(wc,wbase,far)*win*.95*power*pulse;
      glass=wx*wy*(1.-lit)*(1.-far);
      float fy=fwidth(y);
      if(fBand>.5){
        float period=cell.y*floor(mix(6.,16.,s2));
        float bl=1.-smoothstep(.3,.7,fract(y/period)*period);
        bl=mix(bl,.5/period,smoothstep(.25,.9,fy));
        emis+=accent*bl*1.5*power*pulse;
      }
      if(fCorner>.5){
        float ex=min(fuv.x,fw-fuv.x);
        float st=1.-smoothstep(.25,.85,ex);
        st=mix(st,.035,smoothstep(.2,.9,fwidth(fuv.x)));
        emis+=accent*st*2.1*power*pulse;
        emis+=accent*(1.-smoothstep(.4,1.1,H-y))*(1.-smoothstep(.3,1.,fy))*1.2*power;
      }
      if(fAd>.5&&H>70.&&fw>26.){
        vec2 pc=vec2(fw*.5,H*mix(.5,.82,s1));
        vec2 ps=vec2(fw*.40,min(H*.13,fw*mix(.25,.6,s2)));
        vec2 q=(fuv-pc)/ps;
        if(abs(q.x)<1.&&abs(q.y)<1.){
          vec2 pu=q*.5+.5;
          float rows=floor(mix(1.,3.,hash11(rnd*5.1))+.5);
          float cols=max(1.,floor(rows*ps.x/ps.y+.5));
          vec2 gg=pu*vec2(cols,rows); vec2 gi=floor(gg); vec2 gf=fract(gg);
          float gidx=floor(hash21(gi+rnd*31.+floor(uTime*.35+hash21(gi)*4.))*63.99);
          vec2 auv=(vec2(mod(gidx,8.),floor(gidx/8.))+gf*.84+.08)/8.;
          float gl=textureLod(tGlyph,vec2(auv.x,1.-auv.y),1.).r;
          gl=mix(gl,.22,far);
          vec3 c2=pal(fract(hue+.37));
          float scan=.75+.25*sin(pu.y*ps.y*3.-uTime*3.);
          float border=smoothstep(.9,.97,max(abs(q.x),abs(q.y)));
          vec3 panel=accent*(.10+.08*sin(pu.x*6.+uTime*.7+rnd*9.))+mix(c2,vec3(1.),.35)*gl*1.7*scan+accent*border*1.2;
          float flick=.85+.15*step(.08,hash11(floor(uTime*12.)+rnd*7.));
          emis=panel*flick*power*1.25*pulse; glass=0.;
        }
      }
    }
  } else if(styleI<1.5){
    albedo*=.45;
  } else if(styleI<2.5){
    float blink=.35+.65*step(.5,fract(uTime*.45+rnd*7.));
    emis+=vec3(1.,.07,.22)*smoothstep(.90,.99,vObj.y)*blink*2.5*power;
    albedo*=.7;
  } else {
    float run=.55+.45*sin(y*.045-uTime*(1.4+kind*2.)+rnd*20.);
    emis+=accent*(.9+1.3*run*run)*(.25+.75*power)*pulse;
  }
  vec3 R=reflect(-V,N);
  float fres=pow(clamp(1.-dot(N,V),0.,1.),4.);
  vec3 col=albedo*(skyBase(normalize(N+vec3(0.,.35,0.)))*3.+vec3(.004,.005,.012));
  col+=skyBase(vec3(R.x,abs(R.y),R.z))*(.10+.9*fres)*(.35+.65*glass);
  for(int i=0;i<4;i++){
    vec3 Lv=uLightPos[i]-vW; float d=length(Lv); Lv/=max(d,.001);
    float att=clamp(1.-d/uLightRange[i],0.,1.); att*=att;
    float nl=max(dot(N,Lv),0.);
    float sp=pow(clamp(dot(N,normalize(Lv+V)),0.,1.),28.);
    col+=uLightCol[i]*att*(albedo*3.*nl+(sp*.9+nl*.08)*(.3+.7*glass));
  }
  col+=emis;
  col=applyFog(col,vW);
  gl_FragColor=vec4(col,1.);
}`;

function heightAt(x, z, rng) {
  const dx = x / 1150;
  const dz = (z - W.core.z) / 1350;
  const core = Math.exp(-(dx * dx + dz * dz) * 1.5);
  let h = 46 + 330 * core;
  const inland = smoothstep(W.WATERFRONT, 150, z);
  h = lerp(58, h, inland);
  if (Math.abs(x) < 170 && z < 250 && z > -880) h = Math.max(h, 230 + 130 * core);
  return h * (0.42 + rng() * 0.95);
}

function generateTowers(rng, clearance, quality) {
  const inst = [];
  const tops = [];
  const add = (x, y, z, sx, sy, sz, o = {}) => {
    inst.push({
      x, y, z, sx, sy, sz,
      rot: o.rot || 0,
      taper: o.taper ?? 1,
      seed: [o.rnd ?? rng(), (o.style ?? 0) + (o.kind ?? rng() * 0.999), o.hue ?? rng(), o.flags ?? 0],
    });
  };
  const M = W.mega;
  const reserved = (bx, bz) => {
    if (Math.abs(bx) < 330 && bz > W.wall.z - 70 && bz < W.wall.z + 70) return true; // megawall + flanks
    if (Math.abs(bx - M.x) < 210 && Math.abs(bz - M.z) < 130) return true; // megatower
    if (bx > 30 && bx < 140 && bz > 330 && bz < 440) return true; // rooftop tower
    if (bx < -150 && bx > -300 && bz > 450) return true; // tunnel plaza
    return false;
  };
  const capFor = (cx, cz, w, d) => {
    let c = 1e5;
    for (const [ox, oz] of [[0, 0], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0.5], [0, -0.5], [0.5, 0], [-0.5, 0]]) {
      c = Math.min(c, clearance(cx + ox * w, cz + oz * d));
    }
    const dm = Math.hypot(cx - M.x, cz - M.z);
    if (dm < 520) c = Math.min(c, 110 + dm * 0.22);
    return c;
  };
  const tower = (cx, cz, w, d) => {
    let h = Math.min(heightAt(cx, cz, rng), 470);
    h = Math.min(h, capFor(cx, cz, w, d));
    if (h < 16) return;
    const rnd = rng();
    const hue = rng();
    const kind = rng() * 0.999;
    const flags = (rng() < 0.34 ? 1 : 0) + (rng() < 0.28 ? 2 : 0) + (rng() < 0.3 ? 4 : 0);
    let y = 0;
    let tw = w;
    let td = d;
    if (h > 90 && rng() < 0.4) {
      const ph = 10 + rng() * 20;
      add(cx, 0, cz, tw, ph, td, { rnd, hue, kind: 0.6 + rng() * 0.15, flags: flags & 1 });
      y = ph;
      tw *= 0.78 + rng() * 0.16;
      td *= 0.78 + rng() * 0.16;
    }
    const tiers = h > 150 ? 1 + (rng() < 0.6 ? 1 : 0) + (rng() < 0.25 ? 1 : 0) : rng() < 0.3 ? 2 : 1;
    let rem = h - y;
    let ox = 0;
    let oz = 0;
    for (let t = 0; t < tiers; t++) {
      const last = t === tiers - 1;
      const th = last ? rem : rem * (0.45 + rng() * 0.25);
      const taper = last && tiers > 1 && rng() < 0.22 ? 0.5 + rng() * 0.3 : 1;
      add(cx + ox, y, cz + oz, tw, th, td, { rnd, hue, kind, flags, taper });
      y += th;
      rem -= th;
      const nw = tw * (0.6 + rng() * 0.24);
      const nd = td * (0.6 + rng() * 0.24);
      ox += (rng() - 0.5) * (tw - nw) * 0.6;
      oz += (rng() - 0.5) * (td - nd) * 0.6;
      tw = nw;
      td = nd;
    }
    if (h > 170 && rng() < 0.5 && y + 60 < capFor(cx, cz, 4, 4)) {
      const sh = 18 + rng() * 60;
      add(cx + ox, y, cz + oz, 2.6, sh, 2.6, { style: 2, taper: 0.25, kind: 0.5 });
      tops.push([cx + ox, y + sh, cz + oz, h]);
    } else {
      tops.push([cx + ox, y, cz + oz, h]);
    }
  };

  const colMax = quality.mobile ? 11 : 15;
  const rowMin = quality.mobile ? -3 : -6;
  for (const side of [-1, 1]) {
    for (let j = 0; j <= colMax; j++) {
      for (let i = rowMin; i < W.ROWS; i++) {
        const bx = side * (W.AVE + j * W.PITCH + W.BLOCK / 2);
        const bz = W.ROW0 + i * W.PITCH + W.BLOCK / 2;
        if (reserved(bx, bz)) continue;
        const far = Math.hypot(bx / 1450, (bz + 800) / 1650);
        if (far > 1 && rng() < (far - 1) * 1.6) continue;
        const r = rng();
        const B = W.BLOCK;
        const q = B / 4;
        if (r < 0.14) {
          tower(bx, bz, B - 8 - rng() * 14, B - 8 - rng() * 14);
        } else if (r < 0.5) {
          const alongX = rng() < 0.5;
          for (const s of [-1, 1]) {
            if (alongX) tower(bx + s * q, bz, B / 2 - 6 - rng() * 8, B - 8 - rng() * 20);
            else tower(bx, bz + s * q, B - 8 - rng() * 20, B / 2 - 6 - rng() * 8);
          }
        } else {
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              if (rng() < 0.12) continue;
              tower(bx + sx * q, bz + sz * q, B / 2 - 6 - rng() * 10, B / 2 - 6 - rng() * 10);
            }
          }
        }
      }
    }
  }

  // --- hero structures ---
  // megatower slab with fins, crown and twin masts
  add(M.x, 0, M.z, M.w, M.h, M.d, { rnd: 0.137, hue: 0.1, kind: 0.9, flags: 3 });
  add(M.x, M.h, M.z, M.w * 0.72, 46, M.d * 0.7, { rnd: 0.137, hue: 0.1, kind: 0.9, flags: 3, taper: 0.8 });
  for (const s of [-1, 1]) {
    add(M.x + s * (M.w / 2 + 5), 0, M.z, 5, M.h * 0.94, M.d + 16, { style: 3, hue: s < 0 ? 0.1 : 0.6, kind: 0.3 });
    add(M.x + s * 60, M.h + 46, M.z, 4, 120, 4, { style: 2, taper: 0.2, kind: 0.5 });
  }
  add(M.x, 0, M.z, M.w + 60, 24, M.d + 70, { rnd: 0.3, hue: 0.6, kind: 0.65, flags: 1 });
  tops.push([M.x - 60, M.h + 166, M.z, 900]);
  // megawall flank towers
  for (const s of [-1, 1]) {
    const fx = s * W.wall.flankX;
    add(fx, 0, W.wall.z, W.wall.flankW, W.wall.flankH, W.wall.flankW, { rnd: 0.61 + s * 0.1, hue: s < 0 ? 0.6 : 0.15, kind: 0.3, flags: 3 });
    add(fx, W.wall.flankH, W.wall.z, 80, 40, 80, { rnd: 0.2, hue: 0.6, kind: 0.7, flags: 1, taper: 0.7 });
    add(fx, W.wall.flankH + 40, W.wall.z, 3, 70, 3, { style: 2, taper: 0.25, kind: 0.5 });
    add(fx - s * (W.wall.flankW / 2 + 2), 0, W.wall.z + W.wall.flankW / 2 + 2, 4, W.wall.flankH, 4, { style: 3, hue: s < 0 ? 0.6 : 0.1, kind: 0.6 });
    tops.push([fx, W.wall.flankH + 110, W.wall.z, 600]);
  }
  // rooftop tower (slide 3 vantage) and its roof furniture
  {
    const R = W.roof;
    add(R.x, 0, R.z, R.w, R.h, R.w, { rnd: 0.42, hue: 0.6, kind: 0.2, flags: 3 });
    const top = R.h;
    const e = R.w / 2;
    // parapet
    add(R.x, top, R.z - e + 0.6, R.w, 1.3, 1.2, { style: 1 });
    add(R.x, top, R.z + e - 0.6, R.w, 1.3, 1.2, { style: 1 });
    add(R.x - e + 0.6, top, R.z, 1.2, 1.3, R.w, { style: 1 });
    add(R.x + e - 0.6, top, R.z, 1.2, 1.3, R.w, { style: 1 });
    add(R.x, top + 1.3, R.z - e + 0.6, R.w, 0.18, 0.3, { style: 3, hue: 0.6, kind: 0.1 });
    add(R.x - e + 0.6, top + 1.3, R.z, 0.3, 0.18, R.w, { style: 3, hue: 0.1, kind: 0.1 });
    add(R.x + e - 0.6, top + 1.3, R.z, 0.3, 0.18, R.w, { style: 3, hue: 0.1, kind: 0.1 });
    // plant, ducts and masts framing the vista
    add(R.x - 29, top, R.z - 33, 12, 6.5, 9, { style: 1 });
    add(R.x - 29, top + 6.5, R.z - 33, 11.4, 0.25, 8.4, { style: 3, hue: 0.6, kind: 0.2 });
    add(R.x + 31, top, R.z - 34, 8, 9, 7, { style: 1 });
    add(R.x + 31, top + 9, R.z - 34, 7.4, 0.25, 6.4, { style: 3, hue: 0.1, kind: 0.2 });
    add(R.x - 34, top, R.z - 26, 1.0, 46, 1.0, { style: 2, taper: 0.3, kind: 0.5 });
    add(R.x - 37, top, R.z - 38, 0.6, 24, 0.6, { style: 2, taper: 0.3, kind: 0.5 });
    add(R.x + 36, top, R.z - 27, 0.8, 34, 0.8, { style: 2, taper: 0.3, kind: 0.5 });
    add(R.x + 20, top, R.z - 37, 0.5, 15, 0.5, { style: 2, taper: 0.3, kind: 0.5 });
    add(R.x - 6, top, R.z - 39, 24, 0.6, 1.6, { style: 1 });
    add(R.x + 27, top, R.z + 6, 10, 4, 16, { style: 1 });
  }
  // distant needles for the skyline silhouette
  for (const [nx, nz, nh, hue] of [[-900, -1500, 600, 0.1], [-560, -350, 540, 0.6], [1250, -1900, 580, 0.6], [-1300, -640, 500, 0.85], [420, -1750, 610, 0.1]]) {
    add(nx, 0, nz, 70, nh * 0.55, 70, { rnd: rng(), hue, kind: 0.9, flags: 3, taper: 0.7 });
    add(nx, nh * 0.55, nz, 49, nh * 0.33, 49, { rnd: rng(), hue, kind: 0.9, flags: 1, taper: 0.45 });
    add(nx, nh * 0.88, nz, 5, nh * 0.34, 5, { style: 2, taper: 0.2, kind: 0.5 });
    add(nx, nh * 0.5, nz, 84, 5, 84, { style: 3, hue, kind: 0.5 });
    tops.push([nx, nh * 1.22, nz, nh]);
  }
  // tunnel mouth collars (city plaza + bay launch ring)
  const T = W.tunnel;
  for (const [mz, s] of [[T.mouthA, -1], [T.mouthB, 1]]) {
    for (const sx of [-1, 1]) {
      add(T.x + sx * (T.r + 5), 0, mz + s * 4, 3, 30, 3, { style: 3, hue: sx < 0 ? 0.1 : 0.6, kind: 0.8 });
      add(T.x + sx * (T.r + 5), 0, mz - s * 34, 2.4, 14, 2.4, { style: 3, hue: 0.85, kind: 0.8 });
    }
    add(T.x, 30, mz + s * 4, T.r * 2 + 16, 2.4, 3, { style: 3, hue: 0.85, kind: 0.2 });
  }
  return { inst, tops };
}

/* ------------------------------------------------------------------ ground */

const GROUND_VERT = /* glsl */ `
uniform mat4 uReflMatrix;
varying vec3 vW; varying vec4 vRefl;
void main(){
  vec4 wp=modelMatrix*vec4(position,1.);
  vW=wp.xyz; vRefl=uReflMatrix*wp;
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;

const GROUND_FRAG = /* glsl */ `
precision highp float;
varying vec3 vW; varying vec4 vRefl;
uniform sampler2D tRefl; uniform float uTime; uniform float uReflOn;
uniform vec4 uHoleA; uniform vec4 uHoleB; uniform vec4 uSpot; uniform vec3 uSpotCol;
uniform float uPowerRadius; uniform vec2 uPowerOrigin; uniform float uSync; uniform float uPulse;
${GLSL_NOISE}
${GLSL_ATMOS}
${GLSL_LIGHTS}
vec2 rings(vec2 p,float s,float t){
  vec2 c=floor(p/s); vec2 f=p/s-c; vec2 acc=vec2(0.);
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 o=vec2(float(i),float(j)); vec2 h=hash22(c+o);
    float ph=fract(t*(.7+h.x*.6)+h.y*7.);
    vec2 d=f-o-h; float r=length(d);
    float w=sin((r-ph*.85)*46.)*smoothstep(.07,0.,abs(r-ph*.85))*(1.-ph);
    acc+=d/(r+1e-4)*w;
  }
  return acc;
}
void main(){
  vec2 p=vW.xz;
  vec2 ha=(p-uHoleA.xy)/uHoleA.zw; vec2 hb=(p-uHoleB.xy)/uHoleB.zw;
  if(dot(ha,ha)<1.||dot(hb,hb)<1.) discard;
  vec3 toC=cameraPosition-vW; float dist=length(toC); vec3 V=toC/dist;
  float ax=abs(p.x);
  float bay=smoothstep(${W.WATERFRONT.toFixed(1)},${(W.WATERFRONT + 5).toFixed(1)},p.y);
  float canal=1.-smoothstep(${(W.CANAL - 1).toFixed(1)},${(W.CANAL + 0.5).toFixed(1)},ax);
  float water=max(bay,canal);
  float sx=abs(mod(ax-146.+60.,120.)-60.); if(ax<86.) sx=100.;
  float sz=abs(mod(p.y+2314.+60.,120.)-60.);
  float sd=min(sx,sz);
  float pd=length(p-uPowerOrigin);
  float power=1.-smoothstep(uPowerRadius-260.,uPowerRadius,pd);
  float nearF=exp(-dist*.010);
  vec2 n=vec2(0.);
  if(dist<150.){
    float rf=nearF*nearF*smoothstep(150.,90.,dist);
    n+=rings(p,1.7,uTime)*.55*rf;
    n+=rings(p+vec2(3.3,7.1),4.3,uTime*.8)*.8*rf;
  }
  float waveFade=.2+.8*exp(-dist*.0016);
  vec2 wv=vec2(fbm(p*.06+vec2(uTime*.22,uTime*.10))-.5,fbm(p*.06+vec2(31.,17.)-uTime*.16)-.5);
  n+=wv*water*.75*waveFade;
  float puddle=smoothstep(.40,.62,vnoise(p*.11)*.62+vnoise(p*.031)*.5);
  float mirror=max(water,puddle*.85);
  n+=(vec2(vnoise(p*2.9),vnoise(p*2.9+9.3))-.5)*.5*(1.-mirror)*nearF;
  vec2 ruv=vRefl.xy/vRefl.w;
  float persp=clamp(24./(dist+12.),.05,1.);
  vec2 off=n*vec2(.10,.20)*(.25+.75*persp);
  float sp=mix(.030,.007,mirror)*(.35+.65*persp)+.004;
  vec3 refl=vec3(0.);
  refl+=texture2D(tRefl,ruv+off+vec2(0.,-2.*sp)).rgb*.10;
  refl+=texture2D(tRefl,ruv+off+vec2(0.,-sp)).rgb*.22;
  refl+=texture2D(tRefl,ruv+off).rgb*.36;
  refl+=texture2D(tRefl,ruv+off+vec2(0.,sp)).rgb*.22;
  refl+=texture2D(tRefl,ruv+off+vec2(0.,2.*sp)).rgb*.10;
  refl=mix(skyBase(vec3(-V.x,abs(V.y)+.05,-V.z)),refl,uReflOn);
  float fres=pow(clamp(1.-V.y,0.,1.),4.);
  float refK=clamp(mix(.10,.50,mirror)+fres*mix(.30,.55,mirror),0.,1.);
  vec3 base=mix(vec3(.011,.012,.018),vec3(.003,.005,.011),water);
  base*=.6+.6*vnoise(p*.9);
  vec3 emis=vec3(0.);
  // canal edge light rails + promenade kerb
  float city=1.-bay;
  float rail=(1.-smoothstep(.0,.55,abs(ax-${(W.CANAL + 1.2).toFixed(1)})))*city;
  float chase=.45+.55*pow(.5+.5*sin(p.y*.05+uTime*1.6),6.);
  emis+=vec3(.05,.85,1.)*rail*2.2*chase;
  float kerb=(1.-smoothstep(.0,.4,abs(ax-${(W.AVE - 1.5).toFixed(1)})))*city*step(.5,fract(p.y*.125));
  emis+=vec3(1.,.12,.62)*kerb*1.3;
  // street centre guides and lamp pools
  float street=max(1.-smoothstep(12.5,14.,sd),step(ax,40.)*(1.-canal));
  float guide=(1.-smoothstep(.12,.42,sd))*step(.45,fract((sx<sz?p.y:p.x)*.06-uTime*.25))*city*step(86.,ax);
  emis+=vec3(.05,.7,1.)*guide*.9;
  vec2 lp=vec2(mod(p.x+20.,40.)-20.,mod(p.y+20.,40.)-20.);
  float lamp=exp(-dot(lp,lp)*.012)*street*city*step(40.,ax);
  vec3 lampCol=mix(vec3(.10,.55,1.),vec3(1.,.15,.6),step(.5,hash21(floor((p+20.)/40.))));
  base+=lampCol*lamp*.05;
  vec3 sglow=mix(vec3(.04,.30,.85),vec3(.85,.08,.55),smoothstep(.35,.65,vnoise(p*.0035+3.)))*street*city*(.012+.03*vnoise(p*.021))*power;
  emis*=(.15+.85*power)*(1.+uSync*uPulse*1.5);
  vec3 col=base*(skyBase(vec3(0.,1.,0.))*8.+vec3(.25))*.5;
  for(int i=0;i<4;i++){
    vec3 Lv=uLightPos[i]-vW; float d=length(Lv); Lv/=max(d,.001);
    float att=clamp(1.-d/uLightRange[i],0.,1.); att*=att;
    col+=uLightCol[i]*att*max(Lv.y,0.)*(.035+.03*(1.-mirror));
  }
  vec2 sd2=p-uSpot.xy; float spot=exp(-dot(sd2,sd2)/(uSpot.z*uSpot.z))*uSpot.w;
  col+=uSpotCol*spot*(.05+.10*(1.-mirror));
  col+=emis+sglow+refl*refK;
  col=applyFog(col,vW);
  gl_FragColor=vec4(col,1.);
}`;

/* ------------------------------------------------------------------ sky */

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main(){ vDir=position; vec4 mv=viewMatrix*vec4(position+cameraPosition,1.); gl_Position=projectionMatrix*mv; gl_Position.z=gl_Position.w*.9999; }`;

const SKY_FRAG = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform float uTime; uniform float uFlash; uniform vec2 uFlashDir;
${GLSL_NOISE}
${GLSL_ATMOS}
void main(){
  vec3 d=normalize(vDir);
  vec3 c=skyBase(vec3(d.x,abs(d.y),d.z));
  float up=max(abs(d.y),.02);
  vec2 cuv=d.xz/(up+.14);
  float cl=fbm(cuv*1.15+vec2(uTime*.008,uTime*.004));
  float cm=smoothstep(.34,.78,cl);
  float az=clamp(-d.z*.8+d.x*.2,-1.,1.)*.5+.5;
  vec3 under=mix(uGlowB,uGlowA,smoothstep(.1,.9,az))*(.10+.90*uPower)*(1.+uSkyPulse);
  c+=cm*under*.045*exp(-up*2.4)+cm*vec3(.004,.006,.016);
  float fl=uFlash*smoothstep(.25,.9,cl)*exp(-length(d.xz-uFlashDir)*1.6)*exp(-up*1.2);
  c+=vec3(.55,.65,1.)*fl*.9;
  gl_FragColor=vec4(c,1.);
}`;

/* ------------------------------------------------------------------ traffic */

const TRAFFIC_VERT = /* glsl */ `
attribute vec4 aLane; attribute vec4 aInfo; attribute vec2 aRange;
uniform float uTime; uniform float uSync; uniform float uTrafficGain;
varying vec2 vQ; varying vec3 vCol; varying float vFade;
${GLSL_ATMOS}
void main(){
  float span=aRange.y-aRange.x;
  float sp=aLane.w*(1.+uSync*.8);
  float s=mod(aInfo.x*span+uTime*sp,span)+aRange.x;
  float dirS=sign(aLane.w);
  float bob=sin(uTime*.6+aInfo.x*40.)*2.;
  vec3 head; vec3 dv;
  if(aLane.z<.5){ head=vec3(aLane.x,aLane.y+bob,s); dv=vec3(0.,0.,dirS); }
  else { head=vec3(s,aLane.y+bob,aLane.x); dv=vec3(dirS,0.,0.); }
  vec3 p=head-dv*position.x*aInfo.y;
  vec3 toC=cameraPosition-p; float dist=length(toC); toC/=dist;
  vec3 side=cross(dv,toC); float sl=length(side); side=sl>1e-3?side/sl:vec3(0.,1.,0.);
  float appr=dot(dv,toC);
  float wd=aInfo.w*(1.+dist*.0022);
  p+=side*position.y*wd;
  vec3 cool=mix(vec3(.75,.92,1.),vec3(.2,.9,1.),aInfo.z);
  vec3 hot=mix(vec3(1.,.08,.45),vec3(1.,.25,.75),aInfo.z);
  vCol=mix(hot,cool,smoothstep(-.25,.25,appr))*uTrafficGain;
  vQ=position.xy;
  vFade=(1.-fogAmount(p))*smoothstep(0.,.04,min(s-aRange.x,aRange.y-s)/span)*mix(1.,.3,smoothstep(250.,1400.,dist))*(1.-.92*smoothstep(.93,.995,abs(appr))*smoothstep(150.,700.,dist));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const TRAFFIC_FRAG = /* glsl */ `
precision highp float;
varying vec2 vQ; varying vec3 vCol; varying float vFade;
void main(){
  float tail=pow(clamp(1.-vQ.x,0.,1.),2.2);
  float edge=clamp(1.-abs(vQ.y)*2.,0.,1.); edge*=edge;
  float headGlow=exp(-clamp(vQ.x,0.,1.)*26.)*2.2;
  gl_FragColor=vec4(vCol*(tail*edge*1.1+headGlow*edge)*vFade,1.);
}`;

/* ------------------------------------------------------------------ beams */

const BEAM_VERT = /* glsl */ `
attribute vec3 aOrigin; attribute vec4 aParams; attribute vec3 aCol; attribute vec2 aSize;
uniform float uTime; uniform float uSync; uniform float uBeat; uniform vec3 uSyncTarget;
uniform vec3 uPointerTarget; uniform float uPointerBeam;
varying vec3 vNw; varying vec3 vP; varying float vY; varying vec3 vCol;
void main(){
  float t=uTime*aParams.y+aParams.w;
  float yaw=aParams.x+sin(t)*.9;
  float tilt=aParams.z+sin(t*.73+1.3)*.22;
  vec3 dir=vec3(sin(yaw)*sin(tilt),cos(tilt),cos(yaw)*sin(tilt));
  float sideS=aOrigin.x>=uSyncTarget.x?1.:-1.;
  float sw=sin(uBeat*1.5708+aParams.w)*.28;
  vec3 fan=normalize(vec3(sideS*(.75+sw+.25*sin(aParams.w*3.)),1.,-.1));
  dir=normalize(mix(dir,fan,uSync*.92));
  float isPtr=step(9.,aParams.y);
  dir=normalize(mix(dir,normalize(uPointerTarget-aOrigin),isPtr));
  vec3 X=normalize(cross(vec3(0.,1.,.001),dir));
  vec3 Z=cross(X,dir);
  float L=aSize.x*(1.+uSync*.35); float R=aSize.y;
  vec3 p=aOrigin+X*position.x*R+Z*position.z*R+dir*position.y*L;
  vNw=normalize(X*normal.x+Z*normal.z+dir*normal.y*.05);
  vP=p; vY=position.y;
  vCol=aCol*mix(1.,uPointerBeam,isPtr);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const BEAM_FRAG = /* glsl */ `
precision highp float;
varying vec3 vNw; varying vec3 vP; varying float vY; varying vec3 vCol;
uniform float uBeamGain; uniform float uPower;
void main(){
  vec3 V=normalize(cameraPosition-vP);
  float f=abs(dot(normalize(vNw),V));
  float i=pow(clamp(f,0.,1.),2.4)*pow(clamp(1.-vY,0.,1.),1.5)*smoothstep(0.,.03,vY);
  float dist=length(cameraPosition-vP);
  gl_FragColor=vec4(vCol*i*uBeamGain*uPower*exp(-dist*.00022),1.);
}`;

/* ------------------------------------------------------------------ beacons */

const BEACON_VERT = /* glsl */ `
attribute float aPhase;
uniform float uTime; uniform float uPx;
varying float vI;
${GLSL_ATMOS}
void main(){
  vec4 mv=viewMatrix*vec4(position,1.);
  float blink=smoothstep(.0,.08,fract(uTime*.42+aPhase))*smoothstep(.5,.3,fract(uTime*.42+aPhase));
  vI=(.25+blink*1.5)*(1.-fogAmount(position)*.92)*(.5+.5*uPower);
  gl_PointSize=clamp(uPx*5./-mv.z,1.6,9.);
  gl_Position=projectionMatrix*mv;
}`;
const BEACON_FRAG = /* glsl */ `
precision highp float;
varying float vI;
void main(){ vec2 q=gl_PointCoord-.5; float d=length(q); float a=smoothstep(.5,.0,d); gl_FragColor=vec4(vec3(1.,.06,.2)*a*a*vI*3.2,1.); }`;

/* ------------------------------------------------------------------ tunnel */

const TUNNEL_VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vW; varying vec3 vNw;
void main(){ vUv=uv; vNw=normal; vec4 wp=modelMatrix*vec4(position,1.); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;

const TUNNEL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vW; varying vec3 vNw;
uniform float uTime; uniform float uLen; uniform float uStationS; uniform sampler2D tGlyph;
${GLSL_NOISE}
${GLSL_ATMOS}
${GLSL_LIGHTS}
void main(){
  float s=vUv.x*uLen;
  vec3 n=normalize(vNw);
  float a=atan(n.x,-n.y);
  float aa=abs(a);
  vec3 toC=cameraPosition-vW; float dist=length(toC); vec3 V=toC/dist;
  float station=1.-smoothstep(40.,120.,abs(s-uStationS));
  // lining: bevelled panels, ribs, cable trays
  vec2 pg=vec2(s/4.,(a+3.1416)/.2618);
  vec2 pid=floor(pg); vec2 pf=fract(pg);
  float lod=max(fwidth(pg.x),fwidth(pg.y));
  float bev=smoothstep(0.,.05,pf.x)*smoothstep(0.,.05,1.-pf.x)*smoothstep(0.,.07,pf.y)*smoothstep(0.,.07,1.-pf.y);
  bev=mix(bev,.8,smoothstep(.15,.6,lod));
  float pv=hash21(pid);
  vec3 col=vec3(.008,.010,.020)*(.5+.9*pv)*(.25+.75*bev);
  float ribd=abs(mod(s,16.)-8.);
  float rib=smoothstep(.75,.45,ribd);
  col*=1.-rib*.55;
  float tray=smoothstep(2.72,2.80,aa);
  col*=1.-tray*.6*step(.5,fract(a*9.));
  float bed=1.-smoothstep(.48,.56,aa);
  col=mix(col,vec3(.004,.005,.010)*(.6+.4*step(.5,fract(s/1.5))),bed);
  vec3 emis=vec3(0.);
  vec3 wash=vec3(0.);
  float chase=exp(-fract(s/380.-uTime*.6)*8.);
  float chase2=exp(-fract(-s/300.-uTime*.45+.5)*8.);
  // strip lights (with soft wash on the lining around them)
  float gap=step(.06,fract(s/16.+.5));
  float dUp=abs(aa-2.30);
  emis+=vec3(.55,.85,1.)*smoothstep(.026,.010,dUp)*gap*(1.1+3.*chase);
  wash+=vec3(.25,.55,1.)*exp(-dUp*7.)*(.10+.30*chase);
  float dLo=abs(aa-1.05);
  emis+=vec3(1.,.10,.62)*smoothstep(.020,.008,dLo)*(.9+3.*chase2);
  wash+=vec3(1.,.10,.62)*exp(-dLo*8.)*(.07+.25*chase2);
  float dTop=abs(aa-3.1416);
  emis+=vec3(.2,.9,1.)*smoothstep(.018,.006,dTop)*step(.5,fract(s/8.))*.9;
  // rib ring lights
  emis+=vec3(.08,.85,1.)*smoothstep(.10,.03,ribd)*(.18+2.8*chase)*(1.-bed);
  // guideway
  float tr=smoothstep(.014,.004,abs(aa-.20))+smoothstep(.010,.003,abs(aa-.36));
  emis+=vec3(.72,1.,.14)*tr*(.35+.65*station)*(.55+.45*sin(s*.7-uTime*10.));
  wash+=vec3(.72,1.,.14)*exp(-abs(aa-.28)*9.)*.05*(.4+.6*station);
  // passing maglev trains: rows of lit windows racing along the side walls
  for(int k=0;k<2;k++){
    float sideSel=k==0?1.:-1.;
    float speed=k==0?175.:-210.;
    float cycle=uLen+1700.;
    float head=mod(uTime*speed+float(k)*900.,cycle)-450.;
    float x=(s-head)*sign(speed);
    float inTrain=step(-320.,x)*step(x,0.);
    float da=a*sideSel-1.58;
    float band=smoothstep(.085,.06,abs(da));
    float win=step(.26,fract(x/5.5))*(.55+.45*hash11(floor(x/5.5)));
    vec3 wc=mix(vec3(.85,.93,1.),vec3(1.,.3,.7),step(.9,hash11(floor(x/5.5)+3.)));
    emis+=wc*inTrain*band*win*2.2;
    emis+=vec3(.2,.9,1.)*inTrain*(smoothstep(.012,.004,abs(abs(da)-.11)))*1.6;
    emis+=vec3(.6,.95,1.)*step(-5.,x)*step(x,0.)*smoothstep(.12,.06,abs(da))*4.;
    wash+=wc*inTrain*exp(-abs(da)*5.)*.10;
  }
  // station plates: small wayfinding glyph panels between the ribs
  float pz=mod(s,16.)-8.;
  vec2 pl=vec2(pz/2.6,(aa-1.42)/.10);
  if(abs(pl.x)<1.&&abs(pl.y)<1.&&station>.01){
    vec2 q=pl*.5+.5;
    float cells=3.;
    float gi=floor(q.x*cells);
    float gidx=floor(hash21(vec2(floor(s/16.),gi+sign(a)*5.))*63.99);
    vec2 gf=vec2(fract(q.x*cells),q.y);
    if(a<0.) gf.x=1.-gf.x;
    vec2 auv=(vec2(mod(gidx,8.),floor(gidx/8.))+gf*.8+.1)/8.;
    float gl=textureLod(tGlyph,vec2(auv.x,1.-auv.y),1.).r;
    float border=smoothstep(.86,.94,max(abs(pl.x),abs(pl.y)));
    emis=mix(emis,vec3(.72,1.,.14)*(gl*1.5+border*.8+.03),station);
  }
  col+=wash*(.4+.6*bev);
  for(int i=0;i<4;i++){
    vec3 Lv=uLightPos[i]-vW; float d=length(Lv); Lv/=max(d,.001);
    float att=clamp(1.-d/uLightRange[i],0.,1.); att*=att;
    float nl=max(dot(-n,Lv),0.);
    float sp=pow(clamp(dot(-n,normalize(Lv+V)),0.,1.),18.);
    col+=uLightCol[i]*att*(nl*.012*(.4+.6*bev)+sp*.05*(.3+.7*bed));
  }
  col+=emis;
  float f=1.-exp(-dist*.0048);
  col=mix(col,vec3(.004,.007,.020)+emis*.22,f);
  gl_FragColor=vec4(col,1.);
}`;

/* ------------------------------------------------------------------ blade signs */

const SIGN_VERT = /* glsl */ `
attribute vec4 aSeed;
varying vec2 vUv; varying vec4 vSeed; varying vec3 vW; varying vec2 vSize;
void main(){
  vUv=uv; vSeed=aSeed;
  vSize=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
  vec4 wp=instanceMatrix*vec4(position,1.); vW=wp.xyz;
  gl_Position=projectionMatrix*viewMatrix*wp;
}`;
const SIGN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec4 vSeed; varying vec3 vW; varying vec2 vSize;
uniform float uTime; uniform sampler2D tGlyph; uniform float uPowerRadius; uniform vec2 uPowerOrigin; uniform float uSync; uniform float uPulse;
${GLSL_NOISE}
${GLSL_ATMOS}
vec3 pal(float r){ if(r<.42) return vec3(1.,.10,.62); if(r<.78) return vec3(.05,.85,1.); if(r<.92) return vec3(.70,1.,.12); return vec3(.32,.30,1.); }
void main(){
  float rnd=vSeed.x;
  vec3 c1=pal(vSeed.y); vec3 c2=pal(fract(vSeed.y+.41));
  float vertical=step(vSize.x,vSize.y);
  vec2 uv=vUv;
  float n=max(1.,floor((vertical>.5?vSize.y/vSize.x:vSize.x/vSize.y)+.5));
  vec2 gg=vertical>.5?vec2(uv.x,uv.y*n):vec2(uv.x*n,uv.y);
  vec2 gi=floor(gg); vec2 gf=fract(gg);
  float gidx=floor(hash21(gi+rnd*57.)*63.99);
  vec2 auv=(vec2(mod(gidx,8.),floor(gidx/8.))+gf*.78+.11)/8.;
  float gl=texture2D(tGlyph,vec2(auv.x,1.-auv.y)).r;
  vec2 e=min(uv,1.-uv)*vSize;
  float border=1.-smoothstep(.12,.32,min(e.x,e.y));
  float pd=length(vW.xz-uPowerOrigin);
  float power=1.-smoothstep(uPowerRadius-260.,uPowerRadius,pd+(rnd-.5)*300.);
  float fl=hash11(floor(uTime*(8.+rnd*10.))+rnd*31.);
  float flick=mix(1.,step(.35,fl),step(.86,vSeed.z))*(.9+.1*sin(uTime*40.+rnd*60.));
  vec3 col=c1*.05+c2*border*1.6+mix(c1,vec3(1.),.3)*gl*2.2;
  col*=flick*power*(1.+uSync*uPulse*1.5);
  col=applyFog(col,vW);
  gl_FragColor=vec4(col,1.);
}`;

/* ------------------------------------------------------------------ build */

export function createCity(ctx) {
  const { scene, shared, quality, rail, clearance } = ctx;
  const rng = mulberry32(20771);
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };

  const glyphTex = track(makeGlyphAtlas(mulberry32(909)));

  // ---- towers
  const { inst, tops } = generateTowers(rng, clearance, quality);
  const boxGeo = track(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const PROP_CAP = 96;

  const towerUniforms = {
    ...shared,
    tGlyph: { value: glyphTex },
  };
  const towerMat = track(new THREE.ShaderMaterial({ vertexShader: TOWER_VERT, fragmentShader: TOWER_FRAG, uniforms: towerUniforms }));

  function makeInstanced(list, capacity) {
    const count = capacity ?? list.length;
    const geo = track(boxGeo.clone());
    const seeds = new Float32Array(count * 4);
    const tapers = new Float32Array(count).fill(1);
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.setAttribute('aTaper', new THREE.InstancedBufferAttribute(tapers, 1));
    const mesh = new THREE.InstancedMesh(geo, towerMat, count);
    mesh.frustumCulled = false;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new V3();
    const p = new V3();
    const Y = new V3(0, 1, 0);
    const write = (items) => {
      items.forEach((it, i) => {
        if (it.matrix) m.copy(it.matrix);
        else {
          q.setFromAxisAngle(Y, it.rot || 0);
          m.compose(p.set(it.x, it.y, it.z), q, s.set(it.sx, it.sy, it.sz));
        }
        mesh.setMatrixAt(i, m);
        seeds.set(it.seed, i * 4);
        tapers[i] = it.taper ?? 1;
      });
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      geo.attributes.aSeed.needsUpdate = true;
      geo.attributes.aTaper.needsUpdate = true;
    };
    write(list);
    return { mesh, write };
  }
  const towers = makeInstanced(inst);
  scene.add(towers.mesh);
  const props = makeInstanced([], PROP_CAP);
  scene.add(props.mesh);

  // ---- blade signs along the avenue and scattered through the core
  {
    const signs = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const addSign = (x, y, z, w, h, ry) => {
      q.setFromEuler(e.set(0, ry, 0));
      m.compose(new V3(x, y, z), q, new V3(w, h, 1));
      signs.push({ matrix: m.clone(), seed: [rng(), rng(), rng(), 0] });
    };
    for (let z = 600; z > -840; z -= 13 + rng() * 22) {
      if (Math.abs(z - W.sign.z) < 10) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const tall = rng() < 0.6;
      const y = 7 + rng() * rng() * 150;
      if (tall) addSign(side * (W.AVE - 0.5 - rng() * 4), y + 6, z, 2.2 + rng() * 1.6, 9 + rng() * 14, (rng() - 0.5) * 0.3);
      else addSign(side * (W.AVE + 3.4), y, z, 8 + rng() * 10, 2.6 + rng() * 2, (side * Math.PI) / 2 * -1);
    }
    const n = quality.mobile ? 220 : 520;
    for (let i = 0; i < n; i++) {
      const j = 1 + Math.floor(rng() * 9);
      const side = rng() < 0.5 ? -1 : 1;
      const sx = side * (26 + j * 120);
      const z = -1900 + rng() * 2500;
      const y = 8 + rng() * rng() * 220;
      addSign(sx + (rng() < 0.5 ? -1 : 1) * 12.2, y, z, 2.4 + rng() * 2.5, 8 + rng() * 18, (rng() - 0.5) * 0.3);
    }
    const geo = track(new THREE.PlaneGeometry(1, 1));
    const seeds = new Float32Array(signs.length * 4);
    signs.forEach((s, i) => seeds.set(s.seed, i * 4));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const mat = track(new THREE.ShaderMaterial({
      vertexShader: SIGN_VERT, fragmentShader: SIGN_FRAG, side: THREE.DoubleSide,
      uniforms: { ...shared, tGlyph: { value: glyphTex } },
    }));
    const mesh = new THREE.InstancedMesh(geo, mat, signs.length);
    signs.forEach((s, i) => mesh.setMatrixAt(i, s.matrix));
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  // ---- ground + planar reflection
  const reflCam = new THREE.PerspectiveCamera();
  reflCam.layers.set(0);
  const reflMatrix = new THREE.Matrix4();
  let reflRT = null;
  const groundUniforms = {
    ...shared,
    tRefl: { value: null },
    uReflMatrix: { value: reflMatrix },
    uReflOn: { value: 1 },
    uHoleA: { value: new THREE.Vector4(0, 0, 1, 1) },
    uHoleB: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSpot: { value: new THREE.Vector4(0, 0, 30, 0) },
    uSpotCol: { value: new THREE.Color(0.6, 0.85, 1) },
  };
  const groundGeo = track(new THREE.PlaneGeometry(16000, 16000).rotateX(-Math.PI / 2));
  const groundMat = track(new THREE.ShaderMaterial({ vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, uniforms: groundUniforms }));
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.layers.set(1);
  ground.frustumCulled = false;
  scene.add(ground);

  // ---- sky
  const skyUniforms = { ...shared, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2(0, -1) } };
  const skyMat = track(new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, depthTest: true,
  }));
  const sky = new THREE.Mesh(track(new THREE.SphereGeometry(100, 32, 16)), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);

  // ---- traffic
  {
    const lanes = [];
    for (const k of [-30, -18, -6, 6, 18, 30]) lanes.push({ axis: 0, c: k, a0: 55, a1: 128, r0: -2300, r1: 720, wt: 4 });
    for (const side of [-1, 1]) {
      for (let j = 1; j <= 11; j++) lanes.push({ axis: 0, c: side * (26 + j * 120), a0: 28, a1: 300, r0: -2400, r1: 740, wt: j < 6 ? 1.4 : 0.8 });
    }
    for (let i = 0; i < W.ROWS; i++) {
      const z = -2314 + i * 120;
      const low = z > -980 && z < -520;
      lanes.push({ axis: 1, c: z, a0: 28, a1: low ? 118 : 300, r0: -1500, r1: 1500, wt: 1.2 });
    }
    const total = lanes.reduce((s, l) => s + l.wt, 0);
    const N = quality.traffic;
    const lane = new Float32Array(N * 4);
    const info = new Float32Array(N * 4);
    const range = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      let r = rng() * total;
      let l = lanes[0];
      for (const c of lanes) {
        r -= c.wt;
        if (r <= 0) {
          l = c;
          break;
        }
      }
      const dir = rng() < 0.5 ? -1 : 1;
      const band = Math.floor(rng() * 6) / 6;
      const alt = lerp(l.a0, l.a1, clamp(band * band + rng() * 0.12, 0, 1));
      lane.set([l.c + (dir > 0 ? 3.2 : -3.2) + (rng() - 0.5) * 3, alt + dir * 4, l.axis, dir * (38 + rng() * 85)], i * 4);
      info.set([rng(), 16 + rng() * 38, rng(), 0.55 + rng() * 0.5], i * 4);
      range.set([l.r0, l.r1], i * 2);
    }
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('aLane', new THREE.InstancedBufferAttribute(lane, 4));
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    geo.setAttribute('aRange', new THREE.InstancedBufferAttribute(range, 2));
    geo.instanceCount = N;
    const mat = track(new THREE.ShaderMaterial({
      vertexShader: TRAFFIC_VERT, fragmentShader: TRAFFIC_FRAG, uniforms: { ...shared, uTrafficGain: shared.uTrafficGain },
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    scene.add(mesh);
  }

  // ---- searchlight beams (the last one is steered by the pointer)
  const beamUniforms = {
    ...shared,
    uBeamGain: { value: 0.15 },
    uSyncTarget: { value: new V3(0, 900, -400) },
    uPointerTarget: { value: new V3(0, 800, -900) },
    uPointerBeam: { value: 1 },
  };
  let pointerOrigin;
  {
    const sorted = tops.filter((t) => t[3] > 200 && t[2] < 300).sort((a, b) => b[3] - a[3]);
    const picks = [];
    for (const t of sorted) {
      if (picks.length >= (quality.mobile ? 10 : 18)) break;
      if (picks.every((p) => Math.hypot(p[0] - t[0], p[2] - t[2]) > 330)) picks.push(t);
    }
    const N = picks.length + 1;
    const origin = new Float32Array(N * 3);
    const params = new Float32Array(N * 4);
    const col = new Float32Array(N * 3);
    const size = new Float32Array(N * 2);
    const cols = [[1, 0.25, 0.8], [0.25, 0.85, 1], [0.8, 0.9, 1], [0.75, 1, 0.3]];
    picks.forEach((t, i) => {
      origin.set([t[0], t[1], t[2]], i * 3);
      params.set([rng() * 6.28, 0.12 + rng() * 0.16, 0.45 + rng() * 0.45, rng() * 6.28], i * 4);
      col.set(cols[i % cols.length], i * 3);
      size.set([900 + rng() * 700, 20 + rng() * 18], i * 2);
    });
    const pi = N - 1;
    origin.set([0, 0, 0], pi * 3);
    params.set([0, 10, 0.5, 0], pi * 4);
    col.set([0.75, 0.9, 1], pi * 3);
    size.set([1200, 46], pi * 2);
    const base = new THREE.CylinderGeometry(1, 0.012, 1, 28, 1, true).translate(0, 0.5, 0);
    const geo = track(new THREE.InstancedBufferGeometry());
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('normal', base.attributes.normal);
    base.dispose();
    geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 3));
    geo.setAttribute('aParams', new THREE.InstancedBufferAttribute(params, 4));
    geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 2));
    geo.instanceCount = N;
    pointerOrigin = { attr: geo.attributes.aOrigin, index: pi, size: geo.attributes.aSize };
    const mat = track(new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: beamUniforms,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    mesh.layers.set(1);
    scene.add(mesh);
  }

  // ---- beacons
  {
    const pts = tops.filter((t) => t[3] > 110);
    const pos = new Float32Array(pts.length * 3);
    const ph = new Float32Array(pts.length);
    pts.forEach((t, i) => {
      pos.set([t[0], t[1] + 1.5, t[2]], i * 3);
      ph[i] = rng();
    });
    const geo = track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    const mat = track(new THREE.ShaderMaterial({
      vertexShader: BEACON_VERT, fragmentShader: BEACON_FRAG, uniforms: { ...shared },
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    const mesh = new THREE.Points(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    scene.add(mesh);
  }

  // ---- maglev tunnel, built along the camera rail itself
  {
    const pts = [];
    const p = new V3();
    const d = new V3();
    for (let u = 3.3; u <= 4.7; u += 0.004) {
      rail.evaluate(u, p, d);
      if (p.y < 20 && Math.abs(p.x - W.tunnel.x) < 2) pts.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const geo = track(new THREE.TubeGeometry(curve, 360, W.tunnel.r, 40, false));
    const stationS = (() => {
      let best = 0;
      let bd = 1e9;
      for (let i = 0; i <= 400; i++) {
        const q = curve.getPointAt(i / 400);
        const dd = Math.abs(q.z - W.tunnel.stationZ);
        if (dd < bd) {
          bd = dd;
          best = i / 400;
        }
      }
      return best * len;
    })();
    const mat = track(new THREE.ShaderMaterial({
      vertexShader: TUNNEL_VERT, fragmentShader: TUNNEL_FRAG, side: THREE.BackSide,
      uniforms: { ...shared, uLen: { value: len }, uStationS: { value: stationS }, tGlyph: { value: glyphTex } },
    }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.layers.set(1);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    scene.add(mesh);
    // holes in the ground where the tube breaks the surface (slanted cylinder ∩ plane = ellipse)
    const holeFor = (target) => {
      let prev = pts[0];
      for (let i = 1; i < pts.length; i++) {
        const cur = pts[i];
        if ((prev.y - 0) * (cur.y - 0) <= 0 && Math.abs(cur.z - target) < 120) {
          const t = prev.y / (prev.y - cur.y);
          const z = lerp(prev.z, cur.z, t);
          const slope = Math.abs(Math.atan2(cur.y - prev.y, cur.z - prev.z));
          const s = Math.max(Math.sin(slope), 0.2);
          return new THREE.Vector4(W.tunnel.x, z, W.tunnel.r * 0.985, (W.tunnel.r * 0.985) / s);
        }
        prev = cur;
      }
      return new THREE.Vector4(W.tunnel.x, target, W.tunnel.r, W.tunnel.r * 2);
    };
    groundUniforms.uHoleA.value.copy(holeFor(W.tunnel.mouthA));
    groundUniforms.uHoleB.value.copy(holeFor(W.tunnel.mouthB));
  }

  /* ---------------- per-frame ---------------- */
  const tmpUp = new V3();
  const tmpF = new V3();
  const tmpT = new V3();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

  function setReflectionSize(w, h) {
    const rw = Math.max(64, Math.round(w * quality.reflScale));
    const rh = Math.max(64, Math.round(h * quality.reflScale));
    if (reflRT) reflRT.dispose();
    reflRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: quality.hdrType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true,
    });
    groundUniforms.tRefl.value = reflRT.texture;
  }

  function renderReflection(renderer, camera) {
    const on = camera.position.y > 0.4;
    groundUniforms.uReflOn.value = on ? 1 : 0;
    if (!on || !reflRT) return;
    camera.getWorldDirection(tmpF);
    tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    reflCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
    reflCam.up.set(tmpUp.x, -tmpUp.y, tmpUp.z);
    tmpT.copy(camera.position).add(tmpF);
    tmpT.y = -tmpT.y;
    reflCam.lookAt(tmpT);
    reflCam.projectionMatrix.copy(camera.projectionMatrix);
    reflCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    reflCam.updateMatrixWorld(true);
    reflMatrix.copy(bias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
    renderer.setRenderTarget(reflRT);
    renderer.clear();
    renderer.render(scene, reflCam);
  }

  return {
    props,
    glyphTex,
    groundUniforms,
    skyUniforms,
    beamUniforms,
    setReflectionSize,
    dropReflection() {
      reflRT = null;
    },
    renderReflection,
    setPointerBeam(origin, target, gain, length) {
      pointerOrigin.attr.setXYZ(pointerOrigin.index, origin.x, origin.y, origin.z);
      pointerOrigin.attr.needsUpdate = true;
      pointerOrigin.size.setXY(pointerOrigin.index, length, length * 0.022);
      pointerOrigin.size.needsUpdate = true;
      beamUniforms.uPointerTarget.value.copy(target);
      beamUniforms.uPointerBeam.value = gain;
    },
    dispose() {
      for (const d of disposables) d.dispose();
      if (reflRT) reflRT.dispose();
    },
  };
}
