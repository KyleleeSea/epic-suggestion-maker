// Shared GLSL chunks (strings) used by every shader in the template.

// Fullscreen-triangle vertex shader for post passes.
export const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Fullscreen-triangle vertex shader that also outputs a world-space view ray.
export const RAY_VERT = /* glsl */ `
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
varying vec2 vUv;
varying vec3 vDir;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  vDir = mat3(uCamWorld) * (v.xyz / v.w);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

export const COMMON = /* glsl */ `
#define PI 3.14159265359
uniform highp sampler3D uNoise;
float sat(float x) { return clamp(x, 0.0, 1.0); }
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3) { p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

// Procedural deep-space sky: two nebular cloud layers plus a galactic band.
export const SKY = /* glsl */ `
uniform vec3 uSkyA;
uniform vec3 uSkyB;
uniform vec3 uSkyC;
uniform vec3 uSkyBase;
uniform vec3 uBandN;
uniform float uSkyGain;
vec3 skyColor(vec3 d) {
  vec4 n1 = texture(uNoise, d * 0.29 + vec3(0.13, 0.57, 0.81));
  vec4 n2 = texture(uNoise, d * 0.77 + vec3(0.71, 0.21, 0.43));
  vec4 n3 = texture(uNoise, d * 2.1 + n1.rgb * 0.08);
  float fine = (n3.a - 0.5) * 0.16 + (n3.r - 0.5) * 0.1;
  float a = smoothstep(0.5, 0.84, n1.r * 0.62 + n2.g * 0.38 + fine);
  float b = smoothstep(0.52, 0.86, n1.g * 0.58 + n2.r * 0.42 + fine);
  float bd = dot(d, uBandN);
  float band = exp(-bd * bd * 11.0) * (0.25 + 1.1 * n2.b * n3.r);
  float lane = smoothstep(0.50, 0.72, n3.b * 0.55 + n2.a * 0.45) * exp(-bd * bd * 46.0);
  vec3 col = uSkyBase + uSkyA * a * a * (0.6 + 0.9 * n3.g) + uSkyB * b * b * (0.6 + 0.9 * n3.r) + uSkyC * band * (1.0 - 0.85 * lane);
  return col * uSkyGain;
}
`;

// Soft round sprite used by point clouds.
export const DISC = /* glsl */ `
float disc(vec2 pc) { float d = length(pc - 0.5) * 2.0; return smoothstep(1.0, 0.15, d); }
`;
