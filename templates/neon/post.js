// HDR post chain: multi-scale bloom, horizontal anamorphic streaks, chromatic aberration,
// speed warp, glitch, filmic tone-map, grade, vignette and grain.
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main(){ vUv=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

const PREFILTER = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
void main(){
  vec3 c=texture2D(tSrc,vUv+uTexel*vec2(-.5,-.5)).rgb+texture2D(tSrc,vUv+uTexel*vec2(.5,-.5)).rgb
        +texture2D(tSrc,vUv+uTexel*vec2(-.5,.5)).rgb+texture2D(tSrc,vUv+uTexel*vec2(.5,.5)).rgb;
  c*=.25;
  c=min(c,vec3(24.));
  float br=max(c.r,max(c.g,c.b));
  float knee=uThresh*.6;
  float soft=clamp(br-uThresh+knee,0.,2.*knee); soft=soft*soft/(4.*knee+1e-4);
  float k=max(soft,br-uThresh)/max(br,1e-4);
  gl_FragColor=vec4(c*k,1.);
}`;

const DOWN = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
void main(){
  vec3 c=texture2D(tSrc,vUv).rgb*4.;
  c+=texture2D(tSrc,vUv+uTexel*vec2(-1.,-1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,-1.)).rgb
    +texture2D(tSrc,vUv+uTexel*vec2(-1.,1.)).rgb+texture2D(tSrc,vUv+uTexel*vec2(1.,1.)).rgb;
  gl_FragColor=vec4(c/8.,1.);
}`;

const UP = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uW;
void main(){
  vec2 t=uTexel;
  vec3 c=texture2D(tSrc,vUv).rgb*4.;
  c+=(texture2D(tSrc,vUv+vec2(-t.x,0.)).rgb+texture2D(tSrc,vUv+vec2(t.x,0.)).rgb+texture2D(tSrc,vUv+vec2(0.,-t.y)).rgb+texture2D(tSrc,vUv+vec2(0.,t.y)).rgb)*2.;
  c+=texture2D(tSrc,vUv+vec2(-t.x,-t.y)).rgb+texture2D(tSrc,vUv+vec2(t.x,-t.y)).rgb+texture2D(tSrc,vUv+vec2(-t.x,t.y)).rgb+texture2D(tSrc,vUv+vec2(t.x,t.y)).rgb;
  gl_FragColor=vec4(c/16.+texture2D(tBase,vUv).rgb*uW,1.);
}`;

const STREAK = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uStride; uniform float uGain;
void main(){
  vec3 c=vec3(0.); float wsum=0.;
  for(int i=-6;i<=6;i++){
    float fi=float(i); float w=exp(-fi*fi*.07);
    vec3 s=texture2D(tSrc,vUv+vec2(fi*uStride*uTexel.x,0.)).rgb;
    c+=s*w; wsum+=w;
  }
  c/=wsum;
  gl_FragColor=vec4(c*uGain,1.);
}`;

const STREAK_PRE = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform sampler2D tSrc;
void main(){ vec3 c=clamp(texture2D(tSrc,vUv).rgb,0.,40.); float b=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(.9,2.4,b),1.); }`;

const COMPOSITE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tStreak;
uniform float uTime; uniform float uBloom; uniform float uStreak; uniform float uCA; uniform float uWarp; uniform float uGlitch;
uniform float uFlash; uniform float uFade; uniform float uGrain; uniform float uVig; uniform float uExposure; uniform vec2 uRes; uniform vec3 uFlashCol;
float hash(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
  vec2 uv=vUv;
  if(uGlitch>.001){
    float tt=floor(uTime*24.);
    float band=floor(uv.y*mix(6.,30.,hash(vec2(tt,1.))));
    float on=step(1.-uGlitch*.7,hash(vec2(band,tt)));
    uv.x+=(hash(vec2(band*1.7,tt+3.))-.5)*.12*uGlitch*on;
  }
  vec2 c=uv-.5; float r2=dot(c,c);
  vec3 col=vec3(0.);
  float ca=uCA*(1.+uWarp*6.+uGlitch*8.);
  if(uWarp>.004){
    float jit=hash(gl_FragCoord.xy+fract(uTime)*37.);
    float wsum=0.;
    for(int i=0;i<8;i++){
      float k=(float(i)+jit)/8.;
      float sc=1.-uWarp*.22*k*(.25+r2*2.4);
      vec2 u=c*sc+.5;
      float w=1.-k*.6;
      col.r+=texture2D(tScene,(u-.5)*(1.+ca*r2*4.)+.5).r*w;
      col.g+=texture2D(tScene,u).g*w;
      col.b+=texture2D(tScene,(u-.5)*(1.-ca*r2*4.)+.5).b*w;
      wsum+=w;
    }
    col/=wsum;
  } else {
    col.r=texture2D(tScene,c*(1.+ca*r2*4.)+.5).r;
    col.g=texture2D(tScene,uv).g;
    col.b=texture2D(tScene,c*(1.-ca*r2*4.)+.5).b;
  }
  col=clamp(col,0.,60.);
  vec3 bloom=texture2D(tBloom,uv).rgb;
  vec3 streak=texture2D(tStreak,uv).rgb;
  col+=bloom*uBloom;
  col+=streak*uStreak*vec3(.55,.75,1.25);
  col+=uFlashCol*uFlash;
  col*=uExposure;
  // grade: ultramarine shadows, a touch of magenta in the highlights
  float l=dot(col,vec3(.2126,.7152,.0722));
  col+=vec3(.0015,.003,.012)*(1.-smoothstep(0.,.25,l));
  col=max(mix(vec3(l),col,1.12),0.);
  l=min(l,1.);
  col=aces(col);
  col=pow(col,vec3(1./2.2));
  col=mix(col,col*col*(3.-2.*col),.28);
  col*=mix(vec3(1.),vec3(1.03,.99,1.02),smoothstep(.5,1.,l));
  float vig=1.-uVig*smoothstep(.12,.85,r2*1.25);
  col*=vig;
  float g=hash(gl_FragCoord.xy+fract(uTime*7.13)*113.)-.5;
  col+=g*uGrain*(1.1-l*.6);
  col*=1.-uFade;
  gl_FragColor=vec4(col,1.);
}`;

export function createPost(renderer, quality) {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  scene.add(quad);

  const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
  const prefilter = mk(PREFILTER, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThresh: { value: 0.95 } });
  const down = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
  const up = mk(UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uW: { value: 1 } });
  const streakPre = mk(STREAK_PRE, { tSrc: { value: null } });
  const streak = mk(STREAK, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uStride: { value: 1 }, uGain: { value: 1 } });
  const uniforms = {
    tScene: { value: null }, tBloom: { value: null }, tStreak: { value: null },
    uTime: { value: 0 }, uBloom: { value: 0.42 }, uStreak: { value: 0.22 }, uCA: { value: 0.0016 }, uWarp: { value: 0 }, uGlitch: { value: 0 },
    uFlash: { value: 0 }, uFlashCol: { value: new THREE.Vector3(0.8, 0.85, 1) }, uFade: { value: 0 }, uGrain: { value: 0.05 }, uVig: { value: 0.55 }, uExposure: { value: 1.05 },
    uRes: { value: new THREE.Vector2(1, 1) },
  };
  const composite = mk(COMPOSITE, uniforms);

  const LEVELS = quality.mobile ? 5 : 6;
  const WEIGHTS = [0.17, 0.15, 0.14, 0.15, 0.18, 0.21];
  let sceneRT = null;
  let downs = [];
  let ups = [];
  let stA = null;
  let stB = null;
  let samples = quality.msaa;

  const rt = (w, h, opts = {}) => new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
    type: quality.hdrType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...opts,
  });

  function disposeTargets() {
    if (sceneRT) sceneRT.dispose();
    for (const t of downs) t.dispose();
    for (const t of ups) t.dispose();
    if (stA) stA.dispose();
    if (stB) stB.dispose();
    downs = [];
    ups = [];
  }

  function setSize(w, h) {
    disposeTargets();
    sceneRT = rt(w, h, { depthBuffer: true, samples });
    let cw = Math.round(w / 2);
    let ch = Math.round(h / 2);
    for (let i = 0; i < LEVELS; i++) {
      downs.push(rt(cw, ch));
      if (i < LEVELS - 1) ups.push(rt(cw, ch));
      cw = Math.round(cw / 2);
      ch = Math.round(ch / 2);
    }
    stA = rt(downs[2].width, downs[2].height);
    stB = rt(downs[2].width, downs[2].height);
    uniforms.uRes.value.set(w, h);
  }

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, cam);
  }

  function render(worldScene, camera) {
    renderer.setRenderTarget(sceneRT);
    renderer.render(worldScene, camera);
    // bloom
    prefilter.uniforms.tSrc.value = sceneRT.texture;
    prefilter.uniforms.uTexel.value.set(1 / sceneRT.width, 1 / sceneRT.height);
    pass(prefilter, downs[0]);
    for (let i = 1; i < LEVELS; i++) {
      down.uniforms.tSrc.value = downs[i - 1].texture;
      down.uniforms.uTexel.value.set(1 / downs[i - 1].width, 1 / downs[i - 1].height);
      pass(down, downs[i]);
    }
    let src = downs[LEVELS - 1];
    for (let i = LEVELS - 2; i >= 0; i--) {
      up.uniforms.tSrc.value = src.texture;
      up.uniforms.tBase.value = downs[i].texture;
      up.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      up.uniforms.uW.value = WEIGHTS[i];
      pass(up, ups[i]);
      src = ups[i];
    }
    // anamorphic streak from the 1/8 level
    streakPre.uniforms.tSrc.value = downs[2].texture;
    pass(streakPre, stA);
    streak.uniforms.uTexel.value.set(1 / stA.width, 1 / stA.height);
    streak.uniforms.tSrc.value = stA.texture;
    streak.uniforms.uStride.value = 1.4;
    streak.uniforms.uGain.value = 1.0;
    pass(streak, stB);
    streak.uniforms.tSrc.value = stB.texture;
    streak.uniforms.uStride.value = 4.5;
    pass(streak, stA);
    streak.uniforms.tSrc.value = stA.texture;
    streak.uniforms.uStride.value = 11.0;
    pass(streak, stB);
    uniforms.tScene.value = sceneRT.texture;
    uniforms.tBloom.value = ups[0].texture;
    uniforms.tStreak.value = stB.texture;
    pass(composite, null);
  }

  return {
    uniforms,
    setSize,
    render,
    setSamples(n) {
      samples = n;
    },
    // after a context loss the old targets died with the context: forget them, do not delete them
    dropTargets() {
      sceneRT = stA = stB = null;
      downs = [];
      ups = [];
    },
    dispose() {
      disposeTargets();
      tri.dispose();
      for (const m of [prefilter, down, up, streakPre, streak, composite]) m.dispose();
    },
  };
}
