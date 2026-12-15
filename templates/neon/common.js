// Shared maths helpers and GLSL chunks for the Neon Megacity template.

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, lambda, dt) => lerp(cur, target, 1 - Math.exp(-lambda * dt));

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GLSL_NOISE = /* glsl */ `
float hash11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float hash21(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec2 hash22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1.,0.)),f.x),mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vnoise(p);p=p*2.03+vec2(17.1,3.7);a*=.5;}return s;}
`;

// Sky gradient + fog shared by every world material so silhouettes melt into the same haze.
export const GLSL_ATMOS = /* glsl */ `
uniform float uPower;
uniform float uFogDensity;
uniform vec3 uGlowA;
uniform vec3 uGlowB;
uniform float uSkyPulse;
vec3 skyBase(vec3 d){
  float h=max(d.y,0.);
  float az=clamp(d.x*.7-d.z*.3,-1.,1.)*.5+.5;
  vec3 glow=mix(uGlowB,uGlowA,smoothstep(.1,.9,az));
  float band=exp(-h*8.), wide=exp(-h*2.2);
  vec3 c=vec3(.0030,.0042,.014)+vec3(.004,.006,.022)*wide;
  c+=glow*(band*.075+wide*.014)*(.10+.90*uPower)*(1.+uSkyPulse);
  return c;
}
vec3 applyFog(vec3 col, vec3 wpos){
  vec3 v=wpos-cameraPosition; float dist=length(v);
  float hAvg=max((wpos.y+cameraPosition.y)*.5,0.);
  float f=1.-exp(-dist*uFogDensity*(.32+exp(-hAvg*.0016)));
  vec3 fd=normalize(vec3(v.x,abs(v.y)*.25+.06*dist,v.z));
  return mix(col,skyBase(fd)*.8,clamp(f,0.,1.));
}
float fogAmount(vec3 wpos){
  vec3 v=wpos-cameraPosition; float dist=length(v);
  float hAvg=max((wpos.y+cameraPosition.y)*.5,0.);
  return clamp(1.-exp(-dist*uFogDensity*(.32+exp(-hAvg*.0016))),0.,1.);
}
`;

export const GLSL_LIGHTS = /* glsl */ `
uniform vec3 uLightPos[4];
uniform vec3 uLightCol[4];
uniform float uLightRange[4];
`;
