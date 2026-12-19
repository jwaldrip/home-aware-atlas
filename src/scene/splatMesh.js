// Anisotropic Gaussian splat rendering: one quad per splat, EWA projection of the 3D
// covariance to a screen-space ellipse, back-to-front premultiplied alpha blending.
// Quads are pulled from the sorted order texture with gl_VertexID in one non-instanced draw;
// software rasterizers run instanced draws one instance at a time.
import * as THREE from 'three';
import { createSortScratch, packSplat, sortSplats } from './splat.js';

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
uniform sampler2D uData;
uniform sampler2D uColor;
uniform int uPerRow;
uniform vec2 uViewport;
uniform vec2 uFocal;
uniform usampler2D uOrder;
uniform int uOrderWidth;
const vec2 CORNERS[6] = vec2[6](vec2(-2.0, -2.0), vec2(2.0, -2.0), vec2(2.0, 2.0), vec2(-2.0, -2.0), vec2(2.0, 2.0), vec2(-2.0, 2.0));
out vec4 vColor;
out vec2 vPos;

void hide() { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }

void main() {
  int slot = gl_VertexID / 6;
  vec2 position = CORNERS[gl_VertexID - slot * 6];
  int i = int(texelFetch(uOrder, ivec2(slot % uOrderWidth, slot / uOrderWidth), 0).r);
  ivec2 base = ivec2((i % uPerRow) * 3, i / uPerRow);
  vec4 t0 = texelFetch(uData, base, 0);
  vec4 t1 = texelFetch(uData, base + ivec2(1, 0), 0);
  vec4 t2 = texelFetch(uData, base + ivec2(2, 0), 0);
  // The CPU sort already left out splats outside the slab, the frustum and the facing side.
  vec3 center = t0.xyz;
  vec4 cam = modelViewMatrix * vec4(center, 1.0);
  vec4 clip = projectionMatrix * cam;
  if (cam.z > -0.02) { hide(); return; }

  mat3 V = mat3(t0.w, t1.x, t1.y,
                t1.x, t1.z, t1.w,
                t1.y, t1.w, t2.x);
  float z = cam.z;
  float z2 = z * z;
  mat3 J = mat3(uFocal.x / -z, 0.0, 0.0,
                0.0, uFocal.y / -z, 0.0,
                uFocal.x * cam.x / z2, uFocal.y * cam.y / z2, 0.0);
  mat3 T = J * mat3(modelViewMatrix);
  mat3 S = T * V * transpose(T);
  float a = S[0][0] + 0.3;
  float b = S[0][1];
  float d = S[1][1] + 0.3;
  float mid = 0.5 * (a + d);
  float rad = length(vec2(0.5 * (a - d), b));
  float l1 = mid + rad;
  float l2 = max(mid - rad, 0.1);
  vec2 dv = vec2(b, l1 - a);
  vec2 axis = dot(dv, dv) > 1e-12 ? normalize(dv) : (a >= d ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
  vec2 major = min(sqrt(2.0 * l1), 1024.0) * axis;
  // Perpendicular rotated +90 degrees so the quad keeps counter-clockwise winding.
  vec2 minor = min(sqrt(2.0 * l2), 1024.0) * vec2(-axis.y, axis.x);

  vColor = texelFetch(uColor, ivec2(i % uPerRow, i / uPerRow), 0);
  vPos = position;
  vec2 ndc = clip.xy / clip.w;
  gl_Position = vec4(ndc + (position.x * major + position.y * minor) * 2.0 / uViewport, clip.z / clip.w, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
uniform float uOpacity;
in vec4 vColor;
in vec2 vPos;
out vec4 fragColor;
void main() {
  float A = -dot(vPos, vPos);
  if (A < -4.0) discard;
  float B = exp(A) * vColor.a * uOpacity;
  if (B < 1.0 / 255.0) discard;
  fragColor = vec4(B * vColor.rgb, B);
}
`;

export class SplatLayer {
  /**
   * @param {ReturnType<import('./splat.js').parseSplat>} parsed
   * @param {number} maxTextureSize renderer.capabilities.maxTextureSize
   */
  constructor(parsed, maxTextureSize) {
    this.parsed = parsed;
    this.count = parsed.count;
    const packed = packSplat(parsed, maxTextureSize);
    this.dataTexture = new THREE.DataTexture(packed.data, packed.width, packed.rows, THREE.RGBAFormat, THREE.FloatType);
    this.colorTexture = new THREE.DataTexture(packed.color, packed.perRow, packed.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    for (const t of [this.dataTexture, this.colorTexture]) {
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
    }

    // No vertex attributes: the draw range is six vertices per visible splat.
    const geometry = new THREE.BufferGeometry();
    geometry.setDrawRange(0, 0);
    this.orderWidth = Math.min(2048, maxTextureSize);
    const rows = Math.max(1, Math.ceil(this.count / this.orderWidth));
    this.order = new Uint32Array(this.orderWidth * rows);
    this.orderTexture = new THREE.DataTexture(this.order, this.orderWidth, rows, THREE.RedIntegerFormat, THREE.UnsignedIntType);
    this.orderTexture.internalFormat = 'R32UI';
    this.orderTexture.minFilter = this.orderTexture.magFilter = THREE.NearestFilter;
    this.orderTexture.generateMipmaps = false;
    this.drawn = 0;
    // There is no position attribute to bound; give three the scene bound for transparent sorting.
    const b = parsed.bounds ?? { min: [0, 0, 0], max: [0, 0, 0] };
    const center = new THREE.Vector3((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    geometry.boundingSphere = new THREE.Sphere(center, Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2 + 1);
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
    this.geometry = geometry;

    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        uOrder: { value: this.orderTexture },
        uOrderWidth: { value: this.orderWidth },
        uData: { value: this.dataTexture },
        uColor: { value: this.colorTexture },
        uPerRow: { value: packed.perRow },
        uViewport: { value: new THREE.Vector2(1, 1) },
        uFocal: { value: new THREE.Vector2(1, 1) },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });

    this.mesh = new THREE.Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;

    this.scratch = createSortScratch(Math.max(1, this.count));
    this.lastView = new Float32Array(16).fill(NaN);
    this.viewProj = new THREE.Matrix4();
    this.eye = new THREE.Vector3();
    this.clipY = null;
    this.cullBack = true;
    this.lastSortMs = 0;
    this.sortCount = 0;
    this.framesSinceSort = 0;
  }

  setClip(clipY) {
    this.clipY = clipY ?? null;
    this.lastView.fill(NaN);
  }

  setOpacity(v) { this.material.uniforms.uOpacity.value = v; }
  setCull(on) { this.cullBack = on; this.lastView.fill(NaN); }

  /** Update projection uniforms and re-sort when the view moved. Returns true if sorted. */
  prepare(camera, drawWidth, drawHeight, force = false) {
    const u = this.material.uniforms;
    u.uViewport.value.set(drawWidth, drawHeight);
    const p = camera.projectionMatrix.elements;
    u.uFocal.value.set((p[0] * drawWidth) / 2, (p[5] * drawHeight) / 2);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    const view = camera.matrixWorldInverse.elements;
    const last = this.lastView;
    let delta = 0;
    for (let k = 0; k < 16; k++) delta = Math.max(delta, Math.abs(view[k] - last[k]));
    if (!(force || Number.isNaN(delta) || delta > 1e-3)) return false;
    // Large splats cost more than a frame to sort: while moving, sort every few frames.
    this.framesSinceSort++;
    if (!force && this.lastSortMs > 14 && this.framesSinceSort < 3 && !Number.isNaN(last[0])) return false;
    const t0 = performance.now();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // Splats closer than 15 cm would cover the screen; leave them out.
    const visible = sortSplats(this.parsed.centers, this.count, view, this.order, this.scratch, -0.15, {
      viewProj: this.viewProj.elements,
      clipY: this.clipY,
      normals: this.cullBack !== false ? this.parsed.normals : null,
      eye: this.eye,
    });
    this.lastSortMs = performance.now() - t0;
    this.sortCount++;
    this.framesSinceSort = 0;
    last.set(view);
    this.drawn = visible;
    this.mesh.visible = visible > 0;
    this.geometry.setDrawRange(0, visible * 6);
    if (visible) this.orderTexture.needsUpdate = true;
    return true;
  }

  /** True when the last frame skipped a needed sort and another frame should follow. */
  get stale() { return this.framesSinceSort > 0; }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
    this.dataTexture.dispose();
    this.colorTexture.dispose();
    this.orderTexture?.dispose();
  }
}
