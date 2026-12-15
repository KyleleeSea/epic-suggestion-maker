// Bakes a tileable RGBA 3D noise texture on the GPU. Every shader in the template
// builds its detail from lookups into this one texture, which keeps them cheap.
//   R, G : periodic gradient fbm (two seeds)   B : ridged fbm (filaments)   A : fine fbm
import * as THREE from 'three';
import { FS_VERT } from './glsl.js';

const BAKE_FRAG = /* glsl */ `
uniform float uZ;
varying vec2 vUv;
vec3 hg(vec3 p, float per, float seed) {
  p = mod(p, per) + seed * 17.13;
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}
float gn(vec3 x, float per, float seed) {
  vec3 i = floor(x), f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hg(i, per, seed), f);
  float b = dot(hg(i + vec3(1, 0, 0), per, seed), f - vec3(1, 0, 0));
  float c = dot(hg(i + vec3(0, 1, 0), per, seed), f - vec3(0, 1, 0));
  float d = dot(hg(i + vec3(1, 1, 0), per, seed), f - vec3(1, 1, 0));
  float e = dot(hg(i + vec3(0, 0, 1), per, seed), f - vec3(0, 0, 1));
  float g = dot(hg(i + vec3(1, 0, 1), per, seed), f - vec3(1, 0, 1));
  float h = dot(hg(i + vec3(0, 1, 1), per, seed), f - vec3(0, 1, 1));
  float k = dot(hg(i + vec3(1, 1, 1), per, seed), f - vec3(1, 1, 1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
float fbm(vec3 p, float per, float seed, int oct) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= oct) break;
    s += a * gn(p * per, per, seed + float(i) * 3.1);
    per *= 2.0; a *= 0.5;
  }
  return s;
}
float ridged(vec3 p, float per, float seed) {
  float a = 0.55, s = 0.0;
  for (int i = 0; i < 3; i++) {
    float n = 1.0 - abs(gn(p * per, per, seed + float(i) * 5.7)) * 2.6;
    s += a * n * n;
    per *= 2.0; a *= 0.5;
  }
  return s;
}
void main() {
  vec3 p = vec3(vUv, uZ);
  float r = 0.5 + fbm(p, 4.0, 1.0, 4) * 1.55;
  float g = 0.5 + fbm(p, 4.0, 9.0, 4) * 1.55;
  float b = ridged(p, 5.0, 21.0);
  float a = 0.5 + fbm(p, 10.0, 33.0, 2) * 1.7;
  gl_FragColor = clamp(vec4(r, g, b, a), 0.0, 1.0);
}
`;

function cpuFallback(size) {
  // Tiny value-noise fallback if rendering to a 3D target is unavailable.
  const data = new Uint8Array(size * size * size * 4);
  const lat = new Float32Array(8 * 8 * 8 * 4);
  for (let i = 0; i < lat.length; i++) lat[i] = Math.random();
  const L = (x, y, z, c) => lat[((((z & 7) * 8 + (y & 7)) * 8 + (x & 7)) * 4) + c];
  let o = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = (x / size) * 8, fy = (y / size) * 8, fz = (z / size) * 8;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let tx = fx - ix, ty = fy - iy, tz = fz - iz;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
    for (let c = 0; c < 4; c++) {
      const a = L(ix, iy, iz, c) * (1 - tx) + L(ix + 1, iy, iz, c) * tx;
      const b = L(ix, iy + 1, iz, c) * (1 - tx) + L(ix + 1, iy + 1, iz, c) * tx;
      const d = L(ix, iy, iz + 1, c) * (1 - tx) + L(ix + 1, iy, iz + 1, c) * tx;
      const e = L(ix, iy + 1, iz + 1, c) * (1 - tx) + L(ix + 1, iy + 1, iz + 1, c) * tx;
      const v = (a * (1 - ty) + b * ty) * (1 - tz) + (d * (1 - ty) + e * ty) * tz;
      data[o++] = Math.round(v * 255);
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.format = THREE.RGBAFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return { texture: tex, rebake() {}, dispose() { tex.dispose(); } };
}

export function bakeNoise(renderer, size) {
  let rt;
  try {
    rt = new THREE.WebGL3DRenderTarget(size, size, size, { depthBuffer: false });
    rt.texture.format = THREE.RGBAFormat;
    rt.texture.type = THREE.UnsignedByteType;
    rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.wrapS = rt.texture.wrapT = rt.texture.wrapR = THREE.RepeatWrapping;
    rt.texture.generateMipmaps = false;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uZ: { value: 0 } },
      vertexShader: FS_VERT, fragmentShader: BAKE_FRAG, depthTest: false, depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const bake = () => {
      const prev = renderer.getRenderTarget();
      for (let z = 0; z < size; z++) {
        mat.uniforms.uZ.value = (z + 0.5) / size;
        renderer.setRenderTarget(rt, z);
        renderer.render(scene, cam);
      }
      renderer.setRenderTarget(prev);
    };
    bake();
    return {
      texture: rt.texture,
      rebake: bake,
      dispose() { rt.dispose(); geo.dispose(); mat.dispose(); },
    };
  } catch (err) {
    if (rt) rt.dispose();
    return cpuFallback(32);
  }
}
