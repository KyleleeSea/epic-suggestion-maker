// The in-world display surfaces. Each slide's text is rendered to a canvas and shown on a different
// kind of screen: neon marquee, LED megawall, CRT facade, skyline hologram, dot-matrix board and a
// light-sculpture finale (the drone swarm of slide 5 lives in fx.js).
import * as THREE from 'three';
import { GLSL_NOISE, GLSL_ATMOS } from './common.js';
import { fitText, drawBlock } from './text.js';
import { W } from './world.js';

const V3 = THREE.Vector3;

const VERT = /* glsl */ `
varying vec2 vUv; varying vec3 vW;
void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;

const PRELUDE = /* glsl */ `
precision highp float;
varying vec2 vUv; varying vec3 vW;
uniform sampler2D tText; uniform float uReveal; uniform float uTime; uniform vec2 uSize; uniform vec3 uPointer;
uniform float uGlitch; uniform float uSeed; uniform vec2 uTexSize;
${GLSL_NOISE}
${GLSL_ATMOS}
float lum(vec3 c){return max(c.r,max(c.g,c.b));}
vec3 T(vec2 uv){return texture2D(tText,uv).rgb;}
vec3 Tb(vec2 uv,float l){return textureLod(tText,uv,l).rgb;}
vec3 inkCol(vec3 t,vec3 tint){float m=lum(t);float sat=m-min(t.r,min(t.g,t.b));return mix(tint*m,pow(t,vec3(2.2))*.85,smoothstep(.10,.32,sat));}
vec2 glitchUV(vec2 uv,float amt){
  float tt=floor(uTime*22.);
  float band=floor(uv.y*mix(5.,28.,hash11(tt*.37+uSeed)));
  float n=hash21(vec2(band,tt));
  float on=step(1.-amt*.9,hash21(vec2(band*2.3,tt+7.)));
  uv.x+=(n-.5)*.35*amt*on;
  uv.y+=(hash11(tt*1.7)-.5)*.04*amt*step(.7,hash11(tt));
  return uv;
}
vec2 pointerWarp(vec2 uv){
  vec2 d=(uv-uPointer.xy)*vec2(uSize.x/uSize.y,1.); float r=length(d);
  float w=exp(-r*r*14.)*uPointer.z;
  uv+=normalize(d+1e-5)*sin(r*42.-uTime*9.)*.0045*w;
  uv.x+=(hash11(floor(uv.y*70.)+floor(uTime*30.))-.5)*.014*w*step(.55,hash11(floor(uv.y*24.)+floor(uTime*14.)));
  return uv;
}
float sdBox(vec2 p,vec2 b){vec2 d=abs(p)-b;return length(max(d,0.))+min(max(d.x,d.y),0.);}
`;

const FRAG = {};

FRAG.neon = /* glsl */ `
uniform float uOn; uniform float uStandby;
void main(){
  vec2 q=(vUv-.5)*uSize; vec2 hs=uSize*.5;
  float r=uReveal;
  float ft=floor(uTime*24.);
  float strike=smoothstep(vUv.x*.7,vUv.x*.7+.12,r*1.05);
  float stut=mix(step(.45,hash11(ft+floor(vUv.x*7.)*3.1)),1.,smoothstep(.6,1.,r));
  float on=strike*stut;
  float hum=.95+.05*sin(uTime*52.+vUv.x*9.);
  float dipT=floor(uTime*9.);
  float dip=1.-.4*step(.975,hash11(dipT+3.))*step(.5,hash11(dipT*1.3+ft));
  float breath=mix(1.,.55+.45*sin(uTime*2.6),uStandby);
  vec2 uv=glitchUV(pointerWarp(vUv),uGlitch);
  vec3 t0=T(uv); float a0=lum(t0);
  float a1=lum(Tb(uv,2.2)); float a3=lum(Tb(uv,4.2)); float a5=lum(Tb(uv,6.2));
  vec3 pink=mix(vec3(1.,.07,.56),vec3(.1,.85,1.),uStandby);
  vec3 tube=inkCol(t0,pink)*1.5;
  float core=smoothstep(.60,.95,a1)*a0;
  float lvl=on*hum*dip*breath;
  vec3 text=(tube+mix(vec3(1.,.80,.93),vec3(.85,.97,1.),uStandby)*core*1.3)*lvl;
  float farFade=1.-.8*smoothstep(260.,800.,length(cameraPosition-vW));
  lvl*=farFade;
  vec3 halo=pink*(a3*.34+a5*.10)*lvl;
  float meshp=step(.5,fract(q.x*1.5))*step(.5,fract(q.y*1.5));
  float mfade=1.-smoothstep(.15,.6,fwidth(q.x*1.5));
  vec3 panel=vec3(.010,.011,.020)*(1.+(.6*meshp-.3)*mfade);
  panel+=halo*(.35+.25*meshp*mfade);
  float d1=sdBox(q,hs-vec2(2.1))-.5;
  float t1=smoothstep(.17,.05,abs(d1))+exp(-abs(d1)*2.6)*.30;
  float d2=sdBox(q,hs-vec2(.85));
  float pc=(abs(q.x)/hs.x>abs(q.y)/hs.y)?q.y*sign(q.x):-q.x*sign(q.y);
  float bi=floor(pc/1.3);
  float bulb=smoothstep(.26,.12,length(vec2(d2,fract(pc/1.3)*1.3-.65)));
  float chaseOn=step(.5,fract(bi*.25-uTime*1.6));
  vec3 border=vec3(.08,.85,1.)*t1*1.6*(.22+.78*uOn)*(.92+.08*sin(uTime*37.))+vec3(.72,1.,.15)*bulb*(.10+1.9*chaseOn*uOn);
  vec3 col=panel+text+halo*.25+border;
  col=mix(col,applyFog(col,vW),.5);
  gl_FragColor=vec4(col,1.);
}`;

FRAG.led = /* glsl */ `
#define LS(o) mix(texture2D(tText,uvS+o).rgb,textureLod(tText,uvC+o,lodLED).rgb,gridMix)
void main(){
  vec2 cells=floor(uSize/1.15);
  vec2 g=vUv*cells; vec2 ci=floor(g); vec2 cf=fract(g);
  vec2 cuv=(ci+.5)/cells;
  float px=1./max(fwidth(g.x),fwidth(g.y));
  float gridMix=smoothstep(2.2,5.,px);
  float lodLED=max(log2(uTexSize.x/cells.x)-.3,0.);
  float r=uReveal;
  vec2 tile=floor(vUv*max(floor(uSize/27.),vec2(2.)));
  float th=hash21(tile+uSeed);
  float boot=step(th*.5,r)*step(.001,r);
  float bootFlash=exp(-max(r-th*.5,0.)*16.)*boot;
  float lock=smoothstep(.52,.64,r);
  float gl=(1.-smoothstep(.62,1.,r))*.85*boot+uGlitch;
  vec2 uvS=glitchUV(pointerWarp(vUv),gl);
  vec2 uvC=uvS+(cuv-vUv);
  float ca=.0007+gl*.012;
  vec3 tg=LS(vec2(0.)); vec3 tr=LS(vec2(ca,0.)); vec3 tb=LS(vec2(-ca,0.));
  float a=lum(tg);
  float sat=a-min(tg.r,min(tg.g,tg.b));
  vec3 white=vec3(lum(tr),a,lum(tb));
  vec3 text=mix(white*vec3(1.,.98,.94),pow(tg,vec3(2.2))*.8,smoothstep(.10,.32,sat));
  vec2 suv=mix(vUv,cuv,gridMix);
  vec2 m=suv*uSize;
  float stripes=.5+.5*sin((m.x+m.y)*.21-uTime*.9);
  vec3 bg=mix(vec3(.0,.035,.20),vec3(.12,.0,.17),suv.y)*(.35+.65*stripes*stripes);
  vec2 e=min(suv,1.-suv)*uSize; float em=min(e.x,e.y);
  float fr=smoothstep(2.,2.6,em)*smoothstep(5.2,4.6,em);
  vec3 frame=mix(vec3(1.,.1,.62),vec3(.05,.85,1.),.5+.5*sin((suv.x-suv.y)*12.+uTime*2.))*fr*1.5;
  float stat=hash21(ci+floor(uTime*30.))*(1.-lock)*.55;
  vec3 content=bg*(1.-a*.9)*(.3+.7*lock)+frame*lock+text*1.9*lock+vec3(.5,.6,.9)*stat;
  content*=1.+.22*exp(-abs(fract(suv.y-uTime*.06)-.5)*46.);
  content=content*boot+vec3(.6,.8,1.)*bootFlash*.9;
  vec2 dq=abs(cf-.5); float dotm=smoothstep(.49,.30,max(dq.x,dq.y));
  vec3 sub=vec3(smoothstep(.02,.14,cf.x)*smoothstep(.40,.30,cf.x),smoothstep(.30,.42,cf.x)*smoothstep(.72,.60,cf.x),smoothstep(.60,.72,cf.x)*smoothstep(.98,.86,cf.x))*2.7;
  float subMix=smoothstep(8.,16.,px);
  vec3 mask=mix(vec3(1.),mix(vec3(dotm*1.4),sub*dotm,subMix),gridMix);
  vec3 col=content*mask+vec3(.004,.004,.009);
  col=mix(col,applyFog(col,vW),.5);
  gl_FragColor=vec4(col,1.);
}`;

FRAG.facade = /* glsl */ `
void main(){
  float r=uReveal;
  float roll=1.-smoothstep(0.,.8,r); roll=roll*roll*2.;
  vec2 uv=pointerWarp(vUv);
  uv.y=fract(uv.y+roll);
  float gl=(1.-smoothstep(.5,1.,r))*.6+uGlitch;
  uv=glitchUV(uv,gl);
  float ca=.0009+gl*.01;
  vec3 tg=T(uv); float a=lum(tg); float ar_=lum(T(uv+vec2(ca,0.))); float ab=lum(T(uv-vec2(ca,0.)));
  float lines=floor(uSize.y*.85);
  float px=1./fwidth(vUv.y*lines);
  float sl=mix(1.,.60+.40*smoothstep(.0,.55,1.-abs(fract(vUv.y*lines)-.5)*2.),smoothstep(2.5,5.,px));
  vec2 m=vUv*uSize;
  vec3 bg=mix(vec3(.10,.0,.12),vec3(.02,.0,.10),vUv.y);
  bg+=vec3(.10,.01,.10)*pow(.5+.5*sin(m.x*.35),8.)*.6;
  bg+=vec3(.25,.03,.22)*exp(-abs(fract(vUv.y+uTime*.11)-.5)*18.)*.5;
  vec2 e=min(vUv,1.-vUv)*uSize; float em=min(e.x,e.y);
  float fr=smoothstep(1.6,2.,em)*smoothstep(3.4,3.,em);
  float sat=a-min(tg.r,min(tg.g,tg.b));
  vec3 white=vec3(1.,.86,.96)*a*1.6+vec3(1.,.08,.6)*ar_*.35+vec3(.08,.8,1.)*ab*.35;
  vec3 text=mix(white,pow(tg,vec3(2.2))*1.2,smoothstep(.10,.32,sat));
  float on=smoothstep(.0,.18,r);
  vec3 col=(bg*(1.-a*.85)+text+vec3(1.,.15,.65)*fr*1.3)*sl*on;
  col*=.96+.04*sin(uTime*60.);
  col+=vec3(.004,.003,.008);
  col=mix(col,applyFog(col,vW),.5);
  gl_FragColor=vec4(col,1.);
}`;

FRAG.ticker = /* glsl */ `
uniform sampler2D tGlyph; uniform float uSpeed; uniform vec3 uColA;
void main(){
  float cellW=uSize.y*.9;
  float xs=vUv.x*uSize.x/cellW;
  float x=xs+uTime*uSpeed;
  float gi=floor(x); vec2 gf=vec2(fract(x),vUv.y);
  float gidx=floor(hash11(gi*1.31+uSeed)*63.99);
  float px=1./fwidth(xs);
  vec2 auv=(vec2(mod(gidx,8.),floor(gidx/8.))+vec2(gf.x*.8+.1,(1.-gf.y)*.7+.15))/8.;
  float gl=textureLod(tGlyph,vec2(auv.x,1.-auv.y),clamp(log2(64./max(px,1.)),0.,5.)).r;
  float sep=step(.84,hash11(gi*.77+uSeed));
  float bar=step(.2,gf.x)*step(gf.x,.8)*step(.3,gf.y)*step(gf.y,.7);
  float v=mix(gl,bar,sep);
  v=mix(.22,v,smoothstep(3.,9.,px));
  vec3 col=uColA*(v*2.1+.05)*(.92+.08*sin(uTime*50.+vUv.y*20.))*uReveal;
  col=mix(col,applyFog(col,vW),.5);
  gl_FragColor=vec4(col,1.);
}`;

FRAG.holo = /* glsl */ `
uniform float uLayer;
void main(){
  float r=uReveal;
  vec2 uv=(vUv-.5)*(1.-uLayer*.035)+.5;
  uv=pointerWarp(uv);
  float gl=(1.-smoothstep(.6,1.,r))*.45+uGlitch;
  uv=glitchUV(uv,gl);
  vec3 t=mix(T(uv),Tb(uv,uLayer*3.2),step(.01,uLayer));
  float sweepY=vUv.y*.82; float sweep=smoothstep(sweepY,sweepY+.05,r);
  float edge=exp(-abs(sweepY-r)*70.)*step(.001,r)*step(r,.97);
  float lines=uSize.y*.5; float px=1./fwidth(vUv.y*lines);
  float sl=mix(1.,.74+.26*sin(vUv.y*lines*6.2831-uTime*5.),smoothstep(2.5,5.,px));
  float flick=.94+.06*hash11(floor(uTime*30.)+uSeed);
  vec3 cyan=vec3(.20,.88,1.);
  vec3 front=mix(cyan,vec3(1.),.62)*2.0;
  vec3 back=mix(cyan,vec3(.45,.28,1.),uLayer)*.5;
  vec3 col=inkCol(t,mix(front,back,step(.01,uLayer)))*sweep*sl*flick;
  if(uLayer<.01){ col+=vec3(1.,.1,.6)*lum(T(uv+vec2(.0035,0.)))*.28*sweep; }
  if(uLayer>.99){
    vec2 m=(vUv-.5)*uSize; vec2 c=uSize*.5-abs(m);
    float L=min(uSize.x,uSize.y)*.11; float th=uSize.y*.005;
    float br=step(c.x,th)*step(c.y,L)+step(c.y,th)*step(c.x,L);
    float step_=uSize.y*.125;
    float rule=smoothstep(th*.7,0.,abs(mod(m.y+step_*.5,step_)-step_*.5))*.05;
    float tick=step(c.y,th*5.)*step(.5,fract(m.x/(uSize.x*.02)))*step(c.x,uSize.x*.3)*.5;
    col+=cyan*((br*1.3+tick)*smoothstep(0.,.3,r)+rule*sweep)*flick;
    col+=cyan*edge*1.5;
  }
  col*=1.-fogAmount(vW)*.55;
  gl_FragColor=vec4(col,1.);
}`;

FRAG.veil = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform float uReveal; uniform float uVeil;
void main(){ vec2 d=abs(vUv-.5)*2.; float a=smoothstep(1.,.5,d.x)*smoothstep(1.,.45,d.y); gl_FragColor=vec4(0.,0.,.003,a*uVeil*smoothstep(0.,.5,uReveal)); }`;

FRAG.board = /* glsl */ `
void main(){
  float r=uReveal;
  vec2 cells=floor(uSize/.105);
  vec2 g=vUv*cells; vec2 ci=floor(g); vec2 cf=fract(g); vec2 cuv=(ci+.5)/cells;
  float px=1./max(fwidth(g.x),fwidth(g.y));
  float gridMix=smoothstep(2.2,4.5,px);
  float lodD=max(log2(uTexSize.x/cells.x)-.5,0.);
  vec2 uv=glitchUV(pointerWarp(vUv),uGlitch);
  vec3 tc=T(uv); float crisp=lum(tc);
  float dv=lum(textureLod(tText,cuv+(uv-vUv),lodD).rgb);
  float lockT=vUv.x*.62+hash11(ci.y*.37+uSeed)*.12;
  float rr=r*.9;
  float locked=step(lockT,rr);
  float scr=step(.55,hash21(ci+floor(uTime*18.)))*step(lockT-.22,rr)*(1.-locked)*step(.001,r);
  float lit=smoothstep(.22,.55,dv)*locked;
  float dq=length(cf-.5); float dotm=smoothstep(.46,.30,dq);
  vec3 acid=vec3(.74,1.,.13);
  float header=step(.875,vUv.y);
  float hb=step(.5,hash21(vec2(floor(vUv.x*uSize.x/1.1),floor(uTime*1.5+floor(vUv.x*3.)))))*step(.905,vUv.y)*step(vUv.y,.955);
  float rule=step(abs(vUv.y-.875),.004);
  float sat=crisp-min(tc.r,min(tc.g,tc.b));
  vec3 inkc=mix(acid,pow(tc,vec3(2.2))*1.2/max(crisp,.05),smoothstep(.10,.32,sat));
  float val=(1.-header)*(lit+scr*.6);
  vec3 dots=inkc*val*1.9+acid*.030;
  dots+=vec3(.1,.85,1.)*hb*1.2*header*smoothstep(.3,.6,r);
  vec3 smoothTxt=inkc*crisp*locked*(1.-header);
  vec3 col=mix(smoothTxt*1.9,dots*dotm*1.25+smoothTxt*.6,gridMix);
  col+=vec3(.1,.85,1.)*rule*.9;
  col*=.96+.04*sin(uTime*47.);
  float on=smoothstep(0.,.14,r);
  gl_FragColor=vec4(col*on,.94*on);
}`;

FRAG.finale = /* glsl */ `
uniform float uSigY; uniform float uPulse;
void main(){
  float r=uReveal;
  float slam=1.-pow(1.-clamp(r/.55,0.,1.),3.);
  float sc=mix(2.4,1.,slam);
  vec2 uv=(vUv-.5)/sc+.5;
  uv=pointerWarp(uv);
  float gl=(1.-smoothstep(.45,1.,r))*.5+uGlitch;
  uv=glitchUV(uv,gl);
  vec3 t=T(uv); float a=lum(t);
  vec2 c=vec2(.5,.40); vec2 dv=c-uv;
  float jit=hash21(gl_FragCoord.xy+fract(uTime)*91.);
  float rays=0.;
  float rl=.42+.10*uPulse+.06*sin(uTime*.7);
  for(int i=0;i<12;i++){ float k=(float(i)+jit)/12.; rays+=lum(Tb(uv+dv*k*rl,1.5+3.5*k))*(1.-k); }
  rays/=5.;
  float sig=step(vUv.y,uSigY);
  vec3 tint=mix(vec3(1.,.97,.99),vec3(.78,1.,.22),sig);
  vec3 rayCol=mix(vec3(1.,.12,.62),vec3(.08,.8,1.),smoothstep(.15,.85,vUv.x+sin(uTime*.35)*.25));
  float op=smoothstep(0.,.25,r);
  vec3 col=inkCol(t,tint)*2.2;
  col+=vec3(1.,.1,.6)*lum(T(uv+vec2(.0028,0.)))*.22+vec3(.1,.8,1.)*lum(T(uv-vec2(.0028,0.)))*.22;
  col+=rayCol*rays*(.36+.4*uPulse)*smoothstep(.3,.9,r);
  col+=vec3(1.,.8,.95)*exp(-abs(r-.55)*14.)*a*2.*step(.001,r);
  col*=op*(1.-fogAmount(vW)*.5);
  gl_FragColor=vec4(col,1.);
}`;

/* ------------------------------------------------------------------ */

export function createDisplays(ctx) {
  const { scene, shared, quality, glyphTex } = ctx;
  const TEX = quality.textRes;
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const disposables = [planeGeo];
  const maxAniso = ctx.renderer.capabilities.getMaxAnisotropy();

  function makeMaterial(kind, extra = {}, opts = {}) {
    const uniforms = {
      ...shared,
      tText: { value: null },
      uReveal: { value: 1 },
      uSize: { value: new THREE.Vector2(1, 1) },
      uPointer: { value: new V3(0.5, 0.5, 0) },
      uGlitch: { value: 0 },
      uSeed: { value: Math.random() * 10 },
      uTexSize: { value: new THREE.Vector2(TEX, TEX) },
      ...extra,
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: (kind === 'veil' ? '' : PRELUDE) + FRAG[kind],
      uniforms,
      ...opts,
    });
    disposables.push(mat);
    return mat;
  }

  function makeDisplay(kind, cfg) {
    const group = new THREE.Group();
    scene.add(group);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const d = {
      kind, group, canvas, g: canvas.getContext('2d'), tex: null,
      w: 1, h: 1, text: '', from: '', gate: false, reveal: 1, pointer: new V3(0.5, 0.5, 0),
      materials: [], meshes: [],
      light: cfg.light,
      persist: cfg.persist,
      revealTime: cfg.revealTime ?? 1.3,
      draw: cfg.draw,
      dirty: false,
    };
    const addLayer = (mat, z = 0, scale = 1, order = 0) => {
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.z = z;
      mesh.userData.scale = scale;
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      group.add(mesh);
      d.meshes.push(mesh);
      if (mat.uniforms.tText) d.materials.push(mat);
      return mesh;
    };
    cfg.build(d, addLayer);

    d.resize = (w, h) => {
      d.w = w;
      d.h = h;
      for (const m of d.meshes) {
        if (m.userData.fixed) continue;
        m.scale.set(w * m.userData.scale, h * m.userData.scale, 1);
      }
      for (const m of d.materials) m.uniforms.uSize.value.set(w, h);
      const ar = w / h;
      const cw = Math.max(64, Math.round((ar >= 1 ? TEX : TEX * ar) / 4) * 4);
      const ch = Math.max(64, Math.round((ar >= 1 ? TEX / ar : TEX) / 4) * 4);
      if (cw !== canvas.width || ch !== canvas.height || !d.tex) {
        canvas.width = cw;
        canvas.height = ch;
        if (d.tex) d.tex.dispose();
        d.tex = new THREE.CanvasTexture(canvas);
        d.tex.generateMipmaps = true;
        d.tex.minFilter = THREE.LinearMipmapLinearFilter;
        d.tex.magFilter = THREE.LinearFilter;
        d.tex.anisotropy = Math.min(8, maxAniso);
        for (const m of d.materials) {
          m.uniforms.tText.value = d.tex;
          m.uniforms.uTexSize.value.set(cw, ch);
        }
        d.dirty = true;
      }
      if (cfg.layout) cfg.layout(d);
    };
    d.redraw = () => {
      const g = d.g;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#000';
      g.fillRect(0, 0, canvas.width, canvas.height);
      d.draw(d, g, canvas.width, canvas.height);
      d.tex.needsUpdate = true;
      d.dirty = false;
    };
    d.setText = (text, from = '') => {
      if (text === d.text && from === d.from) return;
      d.text = text;
      d.from = from;
      d.dirty = true;
    };
    d.setReveal = (v) => {
      d.reveal = v;
      for (const m of d.materials) m.uniforms.uReveal.value = v;
      if (d.veil) d.veil.uniforms.uReveal.value = v;
    };
    d.setGlitch = (v) => {
      for (const m of d.materials) m.uniforms.uGlitch.value = v;
    };
    d.setPointer = (u, v, s) => {
      for (const m of d.materials) m.uniforms.uPointer.value.set(u, v, s);
    };
    d.dispose = () => {
      if (d.tex) d.tex.dispose();
    };
    return d;
  }

  const simpleDraw = (mx, my, opts = {}) => (d, g, cw, ch) => {
    const bw = cw * (1 - 2 * mx(d));
    const bh = ch * (1 - 2 * my(d));
    const lay = fitText(g, d.text, bw, bh * (opts.fill ?? 0.9), { maxSize: bh * (opts.maxSize ?? 1.1), weight: opts.weight ?? 800, lineHeight: opts.lineHeight ?? 1.06 });
    drawBlock(g, lay, cw / 2, ch * (opts.cy ?? 0.5), '#fff');
  };

  const list = [];

  // 0 — neon marquee (also hosts the begin-gate standby card)
  list.push(makeDisplay('neon', {
    persist: true,
    revealTime: 1.5,
    light: { color: new THREE.Color(1, 0.1, 0.58), intensity: 2.2, range: 170 },
    build(d, add) {
      d.mat = makeMaterial('neon', { uOn: { value: 1 }, uStandby: { value: 0 } });
      add(d.mat);
    },
    draw(d, g, cw, ch) {
      const mx = 3.5 / d.w;
      const my = 3.3 / d.h;
      const bw = cw * (1 - 2 * mx);
      const bh = ch * (1 - 2 * my);
      if (!d.gate) {
        const lay = fitText(g, d.text, bw, bh * 0.86, { maxSize: bh * 1.1, weight: 800, lineHeight: 1.04 });
        drawBlock(g, lay, cw / 2, ch / 2, '#fff');
        return;
      }
      // standby card: a broadcast ring and one line of copy
      const s = Math.min(bw, bh);
      const cy = ch / 2 - s * 0.14;
      const R = s * 0.2;
      g.strokeStyle = '#fff';
      g.lineCap = 'round';
      g.lineWidth = s * 0.028;
      g.beginPath();
      g.arc(cw / 2, cy, R, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = s * 0.016;
      for (const k of [1.42, 1.78]) {
        for (const side of [0, Math.PI]) {
          g.beginPath();
          g.arc(cw / 2, cy, R * k, side - 0.55, side + 0.55);
          g.stroke();
        }
      }
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(cw / 2 - R * 0.3, cy - R * 0.42);
      g.lineTo(cw / 2 + R * 0.48, cy);
      g.lineTo(cw / 2 - R * 0.3, cy + R * 0.42);
      g.closePath();
      g.fill();
      const l1 = fitText(g, 'INCOMING TRANSMISSION', bw * 0.92, s * 0.15, { weight: 700 });
      drawBlock(g, l1, cw / 2, cy + R * 1.78 + s * 0.16, '#fff');
      if (d.from) {
        const l2 = fitText(g, 'FROM ' + d.from, bw * 0.9, s * 0.11, { weight: 700 });
        drawBlock(g, l2, cw / 2, cy + R * 1.78 + s * 0.30, '#fff');
      }
    },
  }));

  // 1 — LED megawall
  list.push(makeDisplay('led', {
    persist: true,
    revealTime: 1.5,
    light: { color: new THREE.Color(0.75, 0.35, 1), intensity: 1.5, range: 950 },
    build(d, add) {
      d.mat = makeMaterial('led');
      add(d.mat);
    },
    draw: simpleDraw((d) => 13 / d.w, (d) => 12 / d.h, { maxSize: 1.0 }),
  }));

  // 2 — megatower facade screen with glyph tickers above and below
  list.push(makeDisplay('facade', {
    persist: true,
    revealTime: 1.4,
    light: { color: new THREE.Color(1, 0.2, 0.7), intensity: 1.2, range: 620 },
    build(d, add) {
      d.mat = makeMaterial('facade');
      add(d.mat);
      d.tickers = [];
      const cols = [[1, 0.12, 0.62], [0.08, 0.85, 1], [0.72, 1, 0.14], [1, 0.12, 0.62], [0.08, 0.85, 1], [0.35, 0.32, 1]];
      for (let i = 0; i < 6; i++) {
        const mat = makeMaterial('ticker', {
          tGlyph: { value: glyphTex },
          uSpeed: { value: (i % 2 ? -1 : 1) * (0.5 + (i % 3) * 0.35) },
          uColA: { value: new V3(...cols[i]) },
        });
        const mesh = add(mat);
        mesh.userData.fixed = true;
        d.tickers.push({ mesh, mat });
      }
    },
    layout(d) {
      // bands hug the screen: three above, three below, spanning the tower's width
      const bw = W.mega.w - 16;
      const sizes = [9, 5, 14];
      let off = d.h / 2 + 5;
      sizes.forEach((bh, k) => {
        for (const s of [1, -1]) {
          const t = d.tickers[k * 2 + (s > 0 ? 0 : 1)];
          t.mesh.scale.set(bw, bh, 1);
          t.mesh.position.set(0, s * (off + bh / 2), 0);
          t.mat.uniforms.uSize.value.set(bw, bh);
        }
        off += bh + 5;
      });
    },
    draw: simpleDraw((d) => 9 / d.w, (d) => 9 / d.h, { maxSize: 1.0 }),
  }));

  // 3 — skyline hologram (four depth slices + dark veil)
  list.push(makeDisplay('holo', {
    persist: false,
    revealTime: 1.7,
    light: { color: new THREE.Color(0.2, 0.8, 1), intensity: 0.0, range: 10 },
    build(d, add) {
      d.veil = makeMaterial('veil', { uVeil: { value: 0.55 } }, { transparent: true, depthWrite: false });
      add(d.veil, -90, 1.3, 20);
      const n = quality.mobile ? 3 : 4;
      for (let i = n - 1; i >= 0; i--) {
        const layer = i / (n - 1);
        const mat = makeMaterial('holo', { uLayer: { value: layer } }, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
        add(mat, -layer * 70, 1, 21 + (n - i));
      }
    },
    draw: simpleDraw(() => 0.07, () => 0.15, { maxSize: 0.95 }),
  }));

  // 4 — dot-matrix departure board
  list.push(makeDisplay('board', {
    persist: true,
    revealTime: 1.5,
    light: { color: new THREE.Color(0.72, 1, 0.15), intensity: 1.6, range: 85 },
    build(d, add) {
      d.mat = makeMaterial('board', {}, {
        transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      add(d.mat, 0, 1, 20);
    },
    draw: simpleDraw(() => 0.055, () => 0.1, { maxSize: 0.95, cy: 0.56 }),
  }));

  // 5 — placeholder: the drone swarm is driven from fx.js
  list.push(null);

  // 6 — finale light sculpture
  list.push(makeDisplay('finale', {
    persist: false,
    revealTime: 1.6,
    light: { color: new THREE.Color(1, 0.6, 0.9), intensity: 0.5, range: 3800 },
    build(d, add) {
      d.veil = makeMaterial('veil', { uVeil: { value: 0.6 } }, { transparent: true, depthWrite: false });
      add(d.veil, -120, 1.35, 20);
      d.mat = makeMaterial('finale', { uSigY: { value: 0 } }, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      add(d.mat, 0, 1, 24);
    },
    draw(d, g, cw, ch) {
      const hasSig = !!d.from;
      const bw = cw * 0.88;
      const top = ch * 0.1;
      const mainH = ch * (hasSig ? 0.6 : 0.74);
      const lay = fitText(g, d.text, bw, mainH * 0.9, { maxSize: mainH * 1.1, weight: 800, lineHeight: 1.06 });
      drawBlock(g, lay, cw / 2, top + mainH / 2, '#fff');
      d.mat.uniforms.uSigY.value = 0;
      if (hasSig) {
        const sy = top + mainH + ch * 0.03;
        const sh = ch * 0.13;
        const sl = fitText(g, '— from ' + d.from, bw * 0.8, sh, { maxSize: Math.min(sh, lay.size * 0.5), weight: 700 });
        drawBlock(g, sl, cw / 2, sy + sh / 2, '#fff');
        d.mat.uniforms.uSigY.value = 1 - (sy - ch * 0.01) / ch;
      }
    },
  }));

  /* ---------------- layout: place displays + their supporting structures ---------------- */
  const propsList = [];
  function layout(poses) {
    propsList.length = 0;
    const prop = (pos, size, quat, style, hue = 0.6, kind = 0.5) => {
      const m = new THREE.Matrix4().compose(pos, quat || new THREE.Quaternion(), size);
      propsList.push({ matrix: m, seed: [Math.abs(Math.sin(pos.x * 12.9 + pos.y * 3.1 + pos.z)) % 1, style + kind, hue, 0], taper: 1 });
    };
    list.forEach((d, i) => {
      if (!d) return;
      const p = poses[i];
      d.group.position.copy(p.center);
      d.group.quaternion.copy(p.quat);
      d.resize(p.w, p.h);
    });
    // marquee: pylons + header beam
    {
      const p = poses[0];
      const top = p.center.y + p.h / 2 + 2.4;
      for (const s of [-1, 1]) {
        const x = s * (p.w / 2 + 1.4);
        prop(new V3(x, 0, W.sign.z - 2.4), new V3(1.8, top, 1.8), null, 1);
        prop(new V3(x, 0, W.sign.z - 1.3), new V3(0.35, top, 0.35), null, 3, s < 0 ? 0.6 : 0.1, 0.7);
      }
      prop(new V3(0, top - 1.6, W.sign.z - 2.4), new V3(p.w + 6.4, 1.6, 1.8), null, 1);
      prop(new V3(0, p.center.y - p.h / 2 - 1.9, W.sign.z - 2.6), new V3(p.w + 2.8, 0.9, 1.2), null, 1);
    }
    // megawall: back frame, edge blades, trusses to the flank towers
    {
      const p = poses[1];
      const c = p.center;
      prop(new V3(c.x, c.y - p.h / 2 - 9, c.z - 20), new V3(p.w + 18, p.h + 18, 18), null, 1);
      for (const s of [-1, 1]) {
        prop(new V3(c.x, c.y + s * (p.h / 2 + 3.5) - 1.2, c.z - 9), new V3(p.w + 10, 2.4, 2.4), null, 3, s > 0 ? 0.1 : 0.6, 0.2);
        prop(new V3(c.x + s * (p.w / 2 + 4), c.y - p.h / 2 - 3, c.z - 9), new V3(2.4, p.h + 6, 2.4), null, 3, 0.6, 0.6);
        const x0 = p.w / 2 + 9;
        const x1 = W.wall.flankX - W.wall.flankW / 2;
        if (x1 > x0 + 2) {
          for (const fy of [-0.32, 0.0, 0.32]) {
            prop(new V3(s * (x0 + x1) / 2, c.y + fy * p.h - 3.5, c.z - 20), new V3(x1 - x0 + 4, 7, 7), null, 1);
          }
        }
      }
    }
    // board: frame and hangers
    {
      const p = poses[4];
      const c = p.center;
      const q = p.quat;
      const t = 0.5;
      prop(new V3(c.x, c.y + p.h / 2 + 0.15, c.z + 0.2), new V3(p.w + 1.6, t, 0.9), q, 1);
      prop(new V3(c.x, c.y - p.h / 2 - 0.15 - t, c.z + 0.2), new V3(p.w + 1.6, t, 0.9), q, 1);
      for (const s of [-1, 1]) {
        prop(new V3(c.x + s * (p.w / 2 + 0.55), c.y - p.h / 2 - 0.15 - t, c.z + 0.2), new V3(t, p.h + 0.3 + 2 * t, 0.9), q, 1);
        prop(new V3(c.x + s * (p.w / 2 + 0.55), c.y - p.h / 2, c.z - 0.3), new V3(0.12, p.h, 0.12), q, 3, s < 0 ? 0.1 : 0.6, 0.9);
        const hx = s * p.w * 0.3;
        const topY = c.y + p.h / 2 + 0.6;
        const ceil = W.tunnel.y + Math.sqrt(Math.max(W.tunnel.r * W.tunnel.r - hx * hx, 1)) - 0.4;
        prop(new V3(c.x + hx, topY, c.z + 0.3), new V3(0.3, Math.max(ceil - topY, 0.5), 0.3), q, 1);
      }
    }
    return propsList;
  }

  return {
    list,
    layout,
    dispose() {
      for (const d of list) if (d) d.dispose();
      for (const x of disposables) x.dispose();
    },
  };
}
