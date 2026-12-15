// Titan's Forge — shared GLSL chunks (noise, fog, lighting) and the material shaders.

export const NOISE = /* glsl */`
float hash11(float p){ p = fract(p*0.1031); p *= p+33.33; p *= p+p; return fract(p); }
float hash21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(0.1031,0.1030,0.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float hash31(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1.0,0.0)), f.x), mix(hash21(i+vec2(0.0,1.0)), hash21(i+vec2(1.0,1.0)), f.x), f.y);
}
float vnoise3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  float a = mix(mix(hash31(i), hash31(i+vec3(1,0,0)), f.x), mix(hash31(i+vec3(0,1,0)), hash31(i+vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(hash31(i+vec3(0,0,1)), hash31(i+vec3(1,0,1)), f.x), mix(hash31(i+vec3(0,1,1)), hash31(i+vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm(vec2 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a*vnoise(p); p = mat2(1.62,1.22,-1.22,1.62)*p + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
float fbm3(vec2 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a*vnoise(p); p = mat2(1.62,1.22,-1.22,1.62)*p + vec2(17.1, 9.2); a *= 0.5; }
  return s;
}
// x: F1, y: F2-F1 (0 on cell borders), z: cell hash
vec3 voronoi(vec2 p){
  vec2 n = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = hash22(n+g);
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; id = hash21(n+g+3.7); }
    else if (d < f2) { f2 = d; }
  }
  f1 = sqrt(f1); f2 = sqrt(f2);
  return vec3(f1, f2-f1, id);
}
vec3 lavaRamp(float h){
  vec3 c = vec3(0.0);
  c = mix(c, vec3(0.30,0.012,0.0), smoothstep(0.04,0.32,h));
  c = mix(c, vec3(1.45,0.22,0.012), smoothstep(0.28,0.66,h));
  c = mix(c, vec3(3.0,1.02,0.12), smoothstep(0.62,1.0,h));
  c = mix(c, vec3(5.2,3.5,1.5), smoothstep(1.0,1.7,h));
  return c;
}
`;

export const COMMON = /* glsl */`
uniform float uTime;
uniform float uFlash; uniform vec3 uFlashPos; uniform vec3 uFlashCol;
uniform vec3 uFogLow; uniform vec3 uFogHigh; uniform float uFogDensity; uniform float uFogBase;
uniform vec3 uGlowDir; uniform vec3 uGlowCol; uniform float uGlow;
uniform float uAbove;
uniform vec3 uKeyDir; uniform vec3 uKeyCol; uniform vec3 uSkyCol; uniform float uLavaLight;
uniform vec3 uPointerPos; uniform float uPointerPow;
${NOISE}
vec3 fogTint(vec3 dir){
  float up = clamp(dir.y*2.4 + 0.22, 0.0, 1.0);
  vec3 c = mix(uFogLow, uFogHigh, smoothstep(0.0, 1.0, up));
  float gd = max(dot(dir, uGlowDir), 0.0);
  c += uGlowCol * uGlow * pow(gd, 10.0) * 0.14 * (1.0 - smoothstep(0.0, 0.45, abs(dir.y)));
  c += uFlashCol * uFlash * 0.05;
  return c;
}
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition; float d = length(v); vec3 dir = v / max(d, 1e-3);
  float H = 150.0;
  float c0 = uFogDensity * exp(-max(cameraPosition.y, 0.0)/H);
  float k = dir.y / H;
  float integ = abs(k*d) < 0.002 ? d : (1.0 - exp(-k*d))/k;
  float amt = c0*integ + uFogBase*d;
  float f = 1.0 - exp(-amt);
  vec3 fc = fogTint(dir);
  fc = mix(fc, uFogHigh*1.5 + uSkyCol*0.25, smoothstep(30.0, 300.0, wp.y)*0.8);
  col = mix(col, fc, f);
  float ceilF = smoothstep(300.0, 430.0, wp.y) * (1.0 - uAbove);
  col = mix(col, vec3(0.02,0.022,0.03) + uFlashCol*uFlash*0.08, ceilF*0.94);
  return col;
}
vec3 shadeSurface(vec3 P, vec3 N, vec3 albedo, float gloss, float lavaY){
  vec3 V = normalize(cameraPosition - P);
  float hgt = max(P.y - lavaY, 0.0);
  float prox = exp(-hgt/95.0);
  float under = clamp(0.5 - N.y*0.5, 0.0, 1.0);
  vec3 lava = vec3(1.0,0.27,0.04) * uLavaLight * prox * (under*under*under*5.2 + 0.13);
  vec3 sky = uSkyCol * 5.0 * (0.15 + 0.85*pow(clamp(N.y*0.5+0.5, 0.0, 1.0), 2.0));
  vec3 key = uKeyCol * 2.5 * max(dot(N, uKeyDir), 0.0);
  vec3 Lf = uFlashPos - P; Lf /= max(length(Lf), 1e-3);
  vec3 fl = uFlashCol * uFlash * (max(dot(N, Lf), 0.0)*0.85 + 0.15);
  vec3 Lp = uPointerPos - P; float dp = length(Lp); Lp /= max(dp, 1e-3);
  float att = uPointerPow / (1.0 + dp*dp*0.006);
  vec3 pc = vec3(1.0,0.52,0.2);
  vec3 ptr = pc * att * max(dot(N, Lp), 0.0) * 1.1;
  vec3 col = albedo * (lava + sky + key + fl + ptr);
  float sp = 36.0*gloss + 4.0;
  float s1 = pow(max(dot(N, normalize(uKeyDir+V)), 0.0), sp);
  float s2 = pow(max(dot(N, normalize(Lf+V)), 0.0), sp);
  float s3 = pow(max(dot(N, normalize(Lp+V)), 0.0), sp*0.7);
  float s4 = pow(max(dot(N, normalize(vec3(0.0,-1.0,0.0)+V)), 0.0), 10.0);
  col += gloss * (uKeyCol*s1*1.1 + uFlashCol*uFlash*s2*0.7 + pc*att*s3*2.2 + vec3(1.0,0.3,0.05)*uLavaLight*prox*s4*0.3);
  float fr = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  col += fr * (uFogLow*0.35 + uSkyCol*1.2) * 0.35;
  return col;
}
`;

// ---------------------------------------------------------------- rock
export const ROCK_VERT = /* glsl */`
varying vec3 vWorld; varying vec3 vLocal;
void main(){
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz; vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const ROCK_FRAG = /* glsl */`
${COMMON}
uniform vec3 uTint; uniform float uGloss; uniform float uLavaY; uniform float uVeins;
uniform float uRivers; uniform float uConeH; uniform float uHotTop;
varying vec3 vWorld; varying vec3 vLocal;
void main(){
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float n1 = vnoise3(vWorld*0.07);
  float n2 = vnoise3(vWorld*0.31 + 7.0);
  vec3 g = vec3(vnoise3(vWorld*0.33 + vec3(3.1,0.0,0.0)), vnoise3(vWorld*0.33 + vec3(0.0,5.7,0.0)), vnoise3(vWorld*0.33 + vec3(0.0,0.0,9.2))) - 0.5;
  N = normalize(N + g*0.42);
  vec3 albedo = uTint * mix(0.55, 1.5, n1) * mix(0.8, 1.2, n2);
  albedo *= 0.82 + 0.36*vnoise(vec2(vWorld.y*0.2 + n1*3.0, 1.0));
  vec3 col = shadeSurface(vWorld, N, albedo, uGloss*(0.35 + n2), uLavaY);
  float hgt = vWorld.y - uLavaY;
  float vm = uVeins * exp(-max(hgt, 0.0)/10.0);
  if (vm > 0.02) {
    vec2 vp = vec2(vWorld.x + vWorld.z*0.7, vWorld.y*1.25 + vWorld.z*0.35) * 0.13;
    vec3 vo = voronoi(vp);
    float patchy = smoothstep(0.35, 0.7, vnoise3(vWorld*0.035 + 4.0));
    float vein = (1.0 - smoothstep(0.0, 0.045, vo.y)) * patchy;
    col += lavaRamp(vein * vm * 1.25 * (0.7 + 0.3*sin(uTime*0.8 + vo.z*20.0)));
  }
  col += vec3(1.2,0.24,0.03) * exp(-max(hgt, 0.0)/6.0) * 0.4 * uLavaLight;
  #ifdef RIVERS
  {
    float ang = atan(vLocal.x, vLocal.z);
    float top = clamp(vLocal.y/uConeH, 0.0, 1.0);
    float wob = vnoise(vec2(vLocal.y*0.012, ang*3.0))*1.6;
    float stream = vnoise(vec2(ang*7.0 + wob, 0.3 + top*0.6));
    stream = smoothstep(0.60, 0.80, stream);
    float flowv = fbm3(vec2(ang*26.0, vLocal.y*0.035 + uTime*0.6));
    float heat = stream * (0.45 + flowv) * mix(0.3, 1.5, top) * uRivers;
    heat += smoothstep(0.86, 1.0, top) * uHotTop * (0.6 + flowv);
    col += lavaRamp(heat);
  }
  #endif
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}`;

// ---------------------------------------------------------------- slab
export const SLAB_VERT = /* glsl */`
uniform vec3 uSize; uniform float uSeed;
varying vec2 vUv; varying float vFront; varying vec3 vWorld; varying vec3 vLocal;
varying vec3 vTx; varying vec3 vTy; varying vec3 vTz;
float h3(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  float a = mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z);
}
void main(){
  vec3 p = position * uSize;
  vec2 e2 = abs(position.xy) * 2.0;
  float edge = smoothstep(0.90, 1.0, max(e2.x, e2.y));
  float back = step(position.z, 0.2);
  float amt = max(edge, back);
  vec3 q = p*0.11 + uSeed;
  vec3 dn = vec3(n3(q), n3(q + 11.3), n3(q + 23.7)) - 0.5;
  vec3 dn2 = vec3(n3(q*3.1), n3(q*3.1 + 5.1), n3(q*3.1 + 9.9)) - 0.5;
  p.xy += (dn.xy*3.4 + dn2.xy*1.1) * amt;
  p.z += (dn.z*2.0 + dn2.z*0.8) * amt - edge*step(0.2, position.z)*(0.6 + dn.z);
  vUv = position.xy + 0.5;
  vFront = step(0.5, normal.z);
  vLocal = vec3(position.xy * uSize.xy, p.z);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  mat3 nm = mat3(modelMatrix);
  vTx = nm[0]; vTy = nm[1]; vTz = nm[2];
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const SLAB_FRAG = /* glsl */`
${COMMON}
uniform sampler2D tText; uniform sampler2D tGlow;
uniform vec3 uSize; uniform float uSeed; uniform vec3 uTint; uniform float uLavaY;
uniform float uTextOn; uniform float uReveal; uniform float uCool; uniform float uFlare; uniform float uMode;
uniform vec2 uPtr; uniform float uPtrPow; uniform vec2 uTexel; uniform vec2 uGTexel; uniform float uDrip;
varying vec2 vUv; varying float vFront; varying vec3 vWorld; varying vec3 vLocal;
varying vec3 vTx; varying vec3 vTy; varying vec3 vTz;
void main(){
  vec3 Ng = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 col;
  if (vFront > 0.5) {
    vec2 sp = vLocal.xy;
    float n = fbm(sp*0.07 + uSeed);
    vec2 r1 = mat2(0.8,-0.6,0.6,0.8)*sp, r2 = mat2(0.28,0.96,-0.96,0.28)*sp;
    float fine = 0.5*(vnoise(r1*1.9 + uSeed*3.0) + vnoise(r2*3.3 - uSeed));
    float pits = smoothstep(0.70, 0.92, vnoise(sp*0.8 - uSeed));
    float chis = vnoise(vec2(sp.x*0.13 + n*2.0, sp.y*2.4));
    vec3 albedo = uTint * (0.5 + 1.0*n) * (0.88 + 0.24*fine) * (1.0 - 0.4*pits) * (0.88 + 0.24*chis);
    vec2 sq = r1*0.2 + uSeed;
    float h0 = fbm3(sq), hx = fbm3(sq + vec2(0.05,0.0)), hy = fbm3(sq + vec2(0.0,0.05));
    vec2 sg = vec2(hx-h0, hy-h0)*2.2 + vec2(0.0, (chis-0.5)*0.12);
    // carved border groove
    vec2 bd = uSize.xy*0.5 - abs(sp);
    float ed = min(bd.x, bd.y);
    float inset = min(uSize.x, uSize.y)*0.05;
    float groove = 1.0 - smoothstep(0.0, 0.26, abs(ed - inset));
    float groove2 = 1.0 - smoothstep(0.0, 0.12, abs(ed - inset*1.32));
    albedo *= 1.0 - 0.6*groove - 0.3*groove2;
    // text
    vec4 tx = texture2D(tText, vUv);
    float m = tx.a * uTextOn;
    vec2 gl = texture2D(tGlow, vUv).rg * uTextOn;
    vec2 tg = vec2(
      texture2D(tGlow, vUv + vec2(uGTexel.x, 0.0)).r - texture2D(tGlow, vUv - vec2(uGTexel.x, 0.0)).r,
      texture2D(tGlow, vUv + vec2(0.0, uGTexel.y)).r - texture2D(tGlow, vUv - vec2(0.0, uGTexel.y)).r) * uTextOn;
    float dm;
    if (uMode < 0.5) dm = length(sp / uSize.xy) * 1.5;
    else if (uMode < 1.5) dm = 1.0 - vUv.y;
    else if (uMode < 2.5) dm = vUv.y;
    else dm = vUv.x;
    float nz = vnoise(sp*0.33 + uSeed*7.0);
    float tl = uReveal - dm*0.8 - nz*0.2;
    float on = smoothstep(0.0, 0.07, tl);
    float white = exp(-max(tl, 0.0)*1.35) * on;
    m *= on; gl *= on; tg *= on;
    vec3 Nt = normalize(vec3(-sg*0.6 + tg*4.5, 1.0));
    vec3 N = normalize(vTx*Nt.x + vTy*Nt.y + vTz*Nt.z);
    vec3 lit = shadeSurface(vWorld, N, albedo, 0.42 + 0.3*n, uLavaY);
    lit *= 1.0 - 0.55*gl.x*(1.0 - m);
    vec2 dpv = sp - uPtr;
    float pf = exp(-dot(dpv, dpv)/(uSize.y*uSize.y*0.06)) * uPtrPow;
    float flow = fbm3(vec2(sp.x*0.30, sp.y*0.30 + uTime*0.55) + uSeed);
    float breathe = 0.5 + 0.5*sin(uTime*0.9 + sp.x*0.05 + sp.y*0.03);
    float heat = 0.74 + 0.2*flow + 0.05*breathe + white*1.2 + uFlare*0.75 + pf*0.45;
    heat = mix(heat, 0.2 + 0.08*flow, uCool);
    float mUp = texture2D(tText, vUv + vec2(0.0, uTexel.y*2.2)).a;
    float wall = m * (1.0 - mUp);
    heat *= 1.0 - 0.42*wall;
    vec3 molten = lavaRamp(heat);
    vec3 tc = tx.rgb / max(tx.a, 0.004);
    float isE = (1.0 - smoothstep(0.72, 0.94, min(tc.r, min(tc.g, tc.b)))) * step(0.3, tx.a);
    vec3 ec = pow(clamp(tc, 0.0, 1.0), vec3(2.2));
    vec3 emojiCol = (ec*2.4 + 0.05) * (0.55 + 0.5*heat) + molten*0.10;
    emojiCol = mix(emojiCol, emojiCol*0.25, uCool);
    molten = mix(molten, emojiCol, isE);
    vec3 emis = molten * m;
    float halo = gl.y * (1.0 - m);
    emis += vec3(1.3,0.25,0.03) * halo*halo * (0.5 + white*2.2 + pf*0.9 + uFlare*1.2) * (1.0 - uCool*0.94);
    float ring = exp(-pow((dm*0.8 - uReveal + 0.04)/0.04, 2.0)) * step(0.0, uReveal) * (1.0 - smoothstep(0.85, 1.25, uReveal));
    emis += vec3(1.5,0.95,0.6) * ring * (0.2 + 0.8*nz) * uTextOn;
    emis += vec3(1.0,0.2,0.025) * groove * (0.10 + 0.5*white*uTextOn + 0.25*pf + 0.3*uFlare);
    // molten sheet draining off (slab rising from the lake)
    float dripN = fbm3(vec2(sp.x*0.35, sp.y*0.08 + uTime*0.7));
    float dr = uDrip * smoothstep(0.25, 0.85, dripN + (0.5 - vUv.y)*0.9*(1.0 - uDrip) + uDrip*0.6 - 0.35);
    emis += lavaRamp(dr*1.3) * (1.0 - m);
    col = lit*(1.0 - m) + emis;
    col = mix(col, applyFog(col, vWorld), 0.3);
  } else {
    float n1 = vnoise3(vWorld*0.09 + uSeed);
    vec3 g = vec3(vnoise3(vWorld*0.4 + vec3(3.1,0.0,0.0)), vnoise3(vWorld*0.4 + vec3(0.0,5.7,0.0)), vnoise3(vWorld*0.4 + vec3(0.0,0.0,9.2))) - 0.5;
    vec3 N = normalize(Ng + g*0.4);
    col = shadeSurface(vWorld, N, uTint*mix(0.5, 1.4, n1), 0.6, uLavaY);
    col += lavaRamp(uDrip*0.9*vnoise(vec2(vWorld.x*0.3, vWorld.y*0.1 + uTime*0.7)));
    col = applyFog(col, vWorld);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- lava
export const LAVA_VERT = /* glsl */`
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const LAVA_FRAG = /* glsl */`
${COMMON}
uniform vec4 uRipples[6];
uniform vec4 uHotZone; uniform float uHotBias; uniform vec2 uPtrLava; uniform float uPtrLavaPow;
varying vec3 vWorld;
void main(){
  vec2 p = vWorld.xz;
  float t = uTime;
  float dist = length(vWorld - cameraPosition);
  vec2 w = vec2(fbm3(p*0.0045 + t*0.012), fbm3(p*0.0045 + 7.3 - t*0.009));
  vec2 q = p*0.027 + (w - 0.5)*2.1 + vec2(t*0.010, t*0.017);
  float fw = fwidth(q.x) + fwidth(q.y);
  vec3 v1 = voronoi(q);
  float river = smoothstep(0.38, 0.72, fbm3(p*0.0034 + vec2(0.0, t*0.004)));
  float hotz = exp(-dot(p - uHotZone.xy, p - uHotZone.xy)/(uHotZone.z*uHotZone.z)) * uHotZone.w;
  float bias = uHotBias + hotz;
  float open = clamp(river + bias*0.8, 0.0, 1.4);
  float sw = 0.022 + 0.10*open*open + fw*1.4;
  float far0 = clamp(fw*3.0, 0.0, 1.0);
  float seam = (1.0 - smoothstep(0.0, sw, v1.y)) * mix(1.0, 0.45, far0);
  float bleed = exp(-v1.y*(11.0 - 6.0*open)) * (0.22 + 0.5*open) * (1.0 - far0*0.5);
  float plate = v1.z;
  float pulse = 0.5 + 0.5*sin(t*0.55 + plate*40.0);
  float hot = smoothstep(0.80 - bias*0.5 - river*0.12, 1.0, plate) * (0.3 + 0.3*pulse);
  float fineFade = 1.0 - clamp(fw*5.0, 0.0, 1.0);
  vec3 v2 = voronoi(q*3.7 + plate*10.0);
  float crack = (1.0 - smoothstep(0.0, 0.05 + fw*4.0, v2.y)) * fineFade * smoothstep(0.55, 0.0, v1.y) * (0.25 + 0.6*open);
  float heat = seam*(0.78 + 0.62*open) + bleed + hot + crack + bias*0.1;
  // ripples
  for (int i = 0; i < 6; i++) {
    vec4 r = uRipples[i];
    float age = t - r.z;
    if (r.w > 0.0 && age > 0.0 && age < 6.0) {
      float d = length(p - r.xy);
      float sp = 55.0 + 60.0*min(r.w, 2.0);
      float wd = 6.0 + age*7.0;
      float x = (d - age*sp)/wd;
      heat += exp(-x*x) * r.w * exp(-age*0.9) * 0.9;
    }
  }
  vec2 dpl = p - uPtrLava;
  float pd = length(dpl);
  heat += uPtrLavaPow * (exp(-pd*pd/900.0)*0.55 + 0.18*exp(-pd/70.0)*(0.5 + 0.5*sin(pd*0.35 - t*5.0)));
  vec3 col = lavaRamp(heat);
  // crust
  float crust = 1.0 - clamp(heat*2.2, 0.0, 1.0);
  float cn = fbm3(q*6.0);
  vec3 N = normalize(vec3((plate - 0.5)*0.5 + (cn - 0.5)*0.5, 1.0, (fract(plate*7.3) - 0.5)*0.5 + (v2.x - 0.3)*0.4));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 cr = vec3(0.018,0.014,0.014) * (0.6 + 0.8*cn);
  cr += uSkyCol * 0.22 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 Lf = normalize(uFlashPos - vWorld);
  cr += uFlashCol * uFlash * (0.03 + 0.5*pow(max(dot(N, normalize(Lf + V)), 0.0), 24.0));
  vec3 Lp = uPointerPos - vWorld; float dpp = length(Lp);
  cr += vec3(1.0,0.5,0.2) * uPointerPow * 0.2 / (1.0 + dpp*dpp*0.003);
  col += cr * crust;
  float far = smoothstep(260.0, 1500.0, dist);
  col = mix(col, vec3(0.42,0.06,0.006)*(0.55 + bias + 0.8*river), far*0.8);
  gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
}`;

// ---------------------------------------------------------------- sky
export const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

export const SKY_FRAG = /* glsl */`
${COMMON}
uniform float uStorm; uniform vec3 uColdDir; uniform float uErupt;
varying vec3 vDir;
float ridge(float x, float s){
  float a = 0.5, r = 0.0;
  for (int i = 0; i < 4; i++) { r += a*abs(vnoise(vec2(x, s + float(i)*7.0))*2.0 - 1.0); x *= 2.13; a *= 0.5; }
  return 1.0 - r;
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  float az = atan(d.x, -d.z);
  vec3 base = fogTint(d);
  vec3 zen = vec3(0.010,0.011,0.016);
  vec3 col = mix(base, zen, smoothstep(0.02, 0.55, h));
  float gd = max(dot(d, uGlowDir), 0.0);
  float band = exp(-max(h, 0.0)*7.0);
  col += uGlowCol * uGlow * (pow(gd, 5.0)*0.16 + pow(gd, 18.0)*0.42 + pow(gd, 80.0)*0.9 + pow(gd, 500.0)*2.6 + band*pow(gd, 3.0)*0.12) * smoothstep(-0.06, 0.02, h);
  // storm ceiling
  float cm = smoothstep(-0.01, 0.14, h) * uStorm;
  if (cm > 0.001) {
    vec2 cuv = d.xz / (h + 0.2);
    cuv = cuv*1.25 + cameraPosition.xz*0.00055;
    float t = uTime*0.014;
    float wv = fbm3(cuv*0.7 - t);
    float n = fbm(cuv + vec2(t, -t*0.6) + wv*0.9);
    float dens = smoothstep(0.36, 0.72, n);
    float n2 = fbm3(cuv*2.9 + 3.1 + t*1.7);
    float nearH = 1.0 - smoothstep(0.0, 0.5, h);
    vec3 warm = (uFogLow*2.6 + vec3(0.30,0.06,0.012)) * (0.25 + 1.2*n2);
    vec3 lit = mix(vec3(0.05,0.03,0.03)*(0.4 + n2), warm, nearH*nearH);
    lit += uGlowCol * uGlow * pow(gd, 4.0) * 0.55 * n2 * nearH;
    lit += vec3(1.4,0.3,0.04) * uErupt * pow(gd, 3.0) * n2;
    vec3 dark = vec3(0.020,0.023,0.033);
    float body = smoothstep(0.25, 0.9, n*(0.5 + 0.75*n2));
    vec3 cc = mix(lit, dark, body);
    // cold silver lining where the cloud thins
    float rim = smoothstep(0.36, 0.5, n) * (1.0 - smoothstep(0.5, 0.72, n));
    cc += vec3(0.07,0.09,0.13) * rim * (0.4 + n2) * smoothstep(0.05, 0.4, h);
    vec3 fd = normalize(uFlashPos - cameraPosition + vec3(0.0, 260.0, 0.0));
    float fl = pow(max(dot(d, fd), 0.0), 2.5);
    cc += uFlashCol * uFlash * (fl*1.5 + 0.10) * (0.25 + n2*1.1);
    col = mix(col, cc, dens*cm);
  }
  // upper sky (above the cloud deck)
  if (uAbove > 0.001) {
    vec3 up = mix(vec3(0.10,0.15,0.24), vec3(0.006,0.010,0.028), smoothstep(-0.02, 0.6, h));
    float cd = max(dot(d, uColdDir), 0.0);
    up += vec3(0.55,0.75,1.0) * (pow(cd, 9.0)*0.35 + pow(cd, 70.0)*1.3 + pow(cd, 900.0)*9.0);
    float ci = fbm(vec2(az*3.0 + uTime*0.004, h*14.0 + fbm3(vec2(az*5.0, h*3.0))*2.0));
    up += vec3(0.20,0.27,0.38) * smoothstep(0.5, 0.85, ci) * smoothstep(0.02, 0.3, h) * (0.35 + pow(cd, 3.0));
    up += uFlashCol * uFlash * 0.05;
    col = mix(col, up, uAbove);
  }
  // far ranges
  float m1 = (ridge(az*2.6 + 1.3, 0.0) - 0.42) * 0.17 + 0.012;
  float m2 = (ridge(az*4.4 + 9.1, 3.0) - 0.5) * 0.12 + 0.004;
  vec3 mc1 = mix(base*0.55, mix(vec3(0.03,0.045,0.08), base, 0.3), uAbove);
  vec3 mc2 = mix(base*0.22 + vec3(0.006,0.004,0.004), vec3(0.012,0.018,0.035), uAbove);
  float aa = fwidth(h)*1.5 + 0.0008;
  col = mix(col, mc1 + uFlashCol*uFlash*0.02, smoothstep(aa, -aa, h - m1));
  col = mix(col, mc2, smoothstep(aa, -aa, h - m2));
  if (h < 0.0) col = mix(col, base*0.5, smoothstep(0.0, -0.05, h));
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- cloud deck (seen from above)
export const DECK_FRAG = /* glsl */`
${COMMON}
uniform vec3 uColdDir;
varying vec3 vWorld;
float deckH(vec2 p, vec2 wv, float t){
  return fbm(p + (wv - 0.5)*1.4 + vec2(t, t*0.4)) + 0.32*fbm3(p*4.3 + wv*2.0 - t*2.0);
}
void main(){
  vec2 p = vWorld.xz*0.0026;
  float t = uTime*0.008;
  vec3 v = vWorld - cameraPosition; float dist = length(v);
  vec2 wv = vec2(fbm3(p*0.7 + t), fbm3(p*0.7 + 5.2 - t));
  float h = deckH(p, wv, t);
  vec2 l = normalize(uColdDir.xz + 1e-4) * 0.03;
  float hl = deckH(p + l, wv, t);
  float lit = clamp((h - hl)*8.0 + 0.42, 0.0, 1.0);
  float top = smoothstep(0.42, 0.92, h);
  vec3 sh = vec3(0.010,0.016,0.032);
  vec3 mid = vec3(0.055,0.078,0.13);
  vec3 hi = vec3(0.50,0.62,0.86);
  vec3 col = mix(sh, mid, top);
  col = mix(col, hi, lit*lit*(0.25 + 0.75*top));
  // the forge still burns far below: ember light bleeding up through the rifts
  float rift = (1.0 - smoothstep(0.38, 0.62, h)) * smoothstep(0.45, 0.8, fbm3(p*0.5 + 4.0 - t*0.5));
  col += vec3(1.0,0.22,0.03) * rift * 0.5;
  vec2 fp = vWorld.xz - uFlashPos.xz;
  float fg = exp(-dot(fp, fp)/(560.0*560.0));
  col += uFlashCol * uFlash * fg * (0.25 + 1.2*(1.0 - top) + 0.5*lit);
  vec3 hz = vec3(0.10,0.15,0.24);
  col = mix(col, hz, 1.0 - exp(-dist*0.0007));
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- lava falls
export const FALL_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vWorld;
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const FALL_FRAG = /* glsl */`
${COMMON}
uniform float uSeed; uniform float uPower;
varying vec2 vUv; varying vec3 vWorld;
void main(){
  float t = uTime;
  float x = vUv.x - 0.5;
  float sway = (vnoise(vec2(vUv.y*2.2 - t*0.35, uSeed)) - 0.5) * 0.14 * (1.0 - vUv.y);
  float wdt = mix(0.40, 0.17, smoothstep(0.0, 1.0, vUv.y)) * (0.8 + 0.4*vnoise(vec2(uSeed*1.7, vUv.y*3.0 - t*0.25)));
  float edge = abs(x + sway);
  float body = 1.0 - smoothstep(wdt*0.5, wdt, edge);
  float strands = fbm(vec2(vUv.x*13.0 + uSeed, vUv.y*1.5 + t*0.62));
  float fast = vnoise(vec2(vUv.x*42.0 + uSeed*3.0, vUv.y*4.5 + t*2.0));
  float heat = body * (0.35 + 1.25*strands*strands*1.5 + 0.22*fast);
  heat *= 0.55 + 0.45*smoothstep(0.32, 0.62, strands);
  heat += body * smoothstep(wdt*0.55, 0.0, edge) * 0.3;
  heat += (1.0 - smoothstep(0.0, 0.10, vUv.y)) * body * 0.7;
  vec3 col = lavaRamp(heat * uPower);
  float a = smoothstep(0.03, 0.3, body) * smoothstep(1.0, 0.96, vUv.y);
  if (a < 0.02) discard;
  gl_FragColor = vec4(applyFog(col, vWorld)*a, a);
}`;
