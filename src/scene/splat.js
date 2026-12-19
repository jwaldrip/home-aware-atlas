// Standard .splat decoding, covariance construction, GPU packing and depth sorting.
// Pure functions: no DOM, no WebGL. Record layout (32 bytes, little endian):
//   0  xyz      float32 x3   center in meters (atlas frame)
//   12 sx sy sz float32 x3   standard deviations in meters along local axes
//   24 rgba     uint8 x4     unpremultiplied color, alpha is opacity
//   28 wxyz     uint8 x4     quaternion, q = (byte - 128) / 128, rotates local axes into world

export const SPLAT_RECORD_BYTES = 32;
export const SPLAT_MAX_RECORDS = 400000;

const MIN_SCALE = 1e-5;
const MAX_SCALE = 25;
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Decode a .splat buffer into center, covariance and color arrays.
 * @param {ArrayBuffer|ArrayBufferView} input
 * @param {{maxRecords?: number}} [options]
 */
export function parseSplat(input, options = {}) {
  const maxRecords = options.maxRecords ?? SPLAT_MAX_RECORDS;
  let bytes;
  if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else throw new TypeError('splat must be an ArrayBuffer');
  if (bytes.byteLength % SPLAT_RECORD_BYTES !== 0) {
    throw new RangeError(`splat length ${bytes.byteLength} is not a multiple of ${SPLAT_RECORD_BYTES}`);
  }
  const total = bytes.byteLength / SPLAT_RECORD_BYTES;
  if (total > maxRecords) throw new RangeError(`splat has ${total} records, limit is ${maxRecords}`);

  // Aligned float view when possible; DataView otherwise.
  const aligned = LITTLE_ENDIAN && bytes.byteOffset % 4 === 0;
  const floats = aligned ? new Float32Array(bytes.buffer, bytes.byteOffset, total * 8) : null;
  const view = aligned ? null : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const f = (rec, k) => (floats ? floats[rec * 8 + k] : view.getFloat32(rec * 32 + k * 4, true));

  const centers = new Float32Array(total * 3);
  const covs = new Float32Array(total * 6);
  const colors = new Uint8Array(total * 4);
  // Unit local +Z for thin splats (surface facing its observed side); zero means never cull.
  const normals = new Float32Array(total * 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  let skipped = 0;

  for (let r = 0; r < total; r++) {
    const x = f(r, 0), y = f(r, 1), z = f(r, 2);
    const sx = f(r, 3), sy = f(r, 4), sz = f(r, 5);
    const o = r * 32;
    const a = bytes[o + 27];
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) &&
          Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) || a === 0) {
      skipped++;
      continue;
    }
    const i = count++;
    centers[i * 3] = x; centers[i * 3 + 1] = y; centers[i * 3 + 2] = z;
    colors[i * 4] = bytes[o + 24];
    colors[i * 4 + 1] = bytes[o + 25];
    colors[i * 4 + 2] = bytes[o + 26];
    colors[i * 4 + 3] = a;
    const csx = clampScale(sx), csy = clampScale(sy), csz = clampScale(sz);
    covariance(
      csx, csy, csz,
      (bytes[o + 28] - 128) / 128, (bytes[o + 29] - 128) / 128,
      (bytes[o + 30] - 128) / 128, (bytes[o + 31] - 128) / 128,
      covs, i * 6, normals, i * 3,
    );
    if (!(csz < 0.5 * Math.min(csx, csy))) {
      normals[i * 3] = 0; normals[i * 3 + 1] = 0; normals[i * 3 + 2] = 0;
    }
    if (x < min[0]) min[0] = x; if (y < min[1]) min[1] = y; if (z < min[2]) min[2] = z;
    if (x > max[0]) max[0] = x; if (y > max[1]) max[1] = y; if (z > max[2]) max[2] = z;
  }

  return {
    count,
    skipped,
    centers: count === total ? centers : centers.slice(0, count * 3),
    covs: count === total ? covs : covs.slice(0, count * 6),
    normals: count === total ? normals : normals.slice(0, count * 3),
    colors: count === total ? colors : colors.slice(0, count * 4),
    bounds: count ? { min, max } : null,
  };
}

function clampScale(s) {
  const v = Math.abs(s);
  return v < MIN_SCALE ? MIN_SCALE : v > MAX_SCALE ? MAX_SCALE : v;
}

/**
 * Sigma = R S S^T R^T for scales (standard deviations) and quaternion (w, x, y, z).
 * Writes xx, xy, xz, yy, yz, zz at out[offset..offset+5].
 * When axisOut is given, writes the rotated local +Z axis at axisOut[axisOffset..+2].
 */
export function covariance(sx, sy, sz, qw, qx, qy, qz, out, offset = 0, axisOut = null, axisOffset = 0) {
  let n = Math.hypot(qw, qx, qy, qz);
  if (!(n > 1e-8)) { qw = 1; qx = qy = qz = 0; n = 1; }
  qw /= n; qx /= n; qy /= n; qz /= n;
  // Rotation matrix rows.
  const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qw * qz), r02 = 2 * (qx * qz + qw * qy);
  const r10 = 2 * (qx * qy + qw * qz), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qw * qx);
  const r20 = 2 * (qx * qz - qw * qy), r21 = 2 * (qy * qz + qw * qx), r22 = 1 - 2 * (qx * qx + qy * qy);
  // M = R * diag(s)
  const m00 = r00 * sx, m01 = r01 * sy, m02 = r02 * sz;
  const m10 = r10 * sx, m11 = r11 * sy, m12 = r12 * sz;
  const m20 = r20 * sx, m21 = r21 * sy, m22 = r22 * sz;
  out[offset] = m00 * m00 + m01 * m01 + m02 * m02;
  out[offset + 1] = m00 * m10 + m01 * m11 + m02 * m12;
  out[offset + 2] = m00 * m20 + m01 * m21 + m02 * m22;
  out[offset + 3] = m10 * m10 + m11 * m11 + m12 * m12;
  out[offset + 4] = m10 * m20 + m11 * m21 + m12 * m22;
  out[offset + 5] = m20 * m20 + m21 * m21 + m22 * m22;
  if (axisOut) { axisOut[axisOffset] = r02; axisOut[axisOffset + 1] = r12; axisOut[axisOffset + 2] = r22; }
  return out;
}

/**
 * Pack decoded splats into textures. Data texture: RGBA32F, three texels per splat:
 *   t0 = (x, y, z, cxx), t1 = (cxy, cxz, cyy, cyz), t2 = (czz, nx, ny, nz).
 * Color texture: RGBA8, one texel per splat. perRow splats per texture row.
 */
export function packSplat(parsed, maxTextureSize = 4096) {
  let perRow = 1024;
  while (perRow * 3 > maxTextureSize && perRow > 1) perRow >>= 1;
  const rows = Math.max(1, Math.ceil(parsed.count / perRow));
  if (rows > maxTextureSize) throw new RangeError('splat does not fit the GPU texture limit');
  const width = perRow * 3;
  const data = new Float32Array(width * rows * 4);
  const color = new Uint8Array(perRow * rows * 4);
  const { centers, covs, colors, normals, count } = parsed;
  for (let i = 0; i < count; i++) {
    const t = (Math.floor(i / perRow) * width + (i % perRow) * 3) * 4;
    data[t] = centers[i * 3]; data[t + 1] = centers[i * 3 + 1]; data[t + 2] = centers[i * 3 + 2];
    data[t + 3] = covs[i * 6];
    data[t + 4] = covs[i * 6 + 1]; data[t + 5] = covs[i * 6 + 2];
    data[t + 6] = covs[i * 6 + 3]; data[t + 7] = covs[i * 6 + 4];
    data[t + 8] = covs[i * 6 + 5];
    if (normals) {
      data[t + 9] = normals[i * 3]; data[t + 10] = normals[i * 3 + 1]; data[t + 11] = normals[i * 3 + 2];
    }
  }
  color.set(colors);
  return { perRow, rows, width, data, color };
}

/**
 * Back-to-front counting sort on view depth. view is a column-major 4x4 world-to-camera
 * matrix (camera looks down -Z). Splats at or behind nearZ are left out, and so are splats
 * outside the frustum (when cull.viewProj is given, with cull.margin slack for their extent)
 * or outside the cull.clipY world slab, and thin splats (cull.normals) seen from behind by
 * cull.eye ({x,y,z}). Writes splat indices far to near into out.
 * Returns the number written.
 */
export function sortSplats(centers, count, view, out, scratch, nearZ = -0.05, cull = null) {
  const m2 = view[2], m6 = view[6], m10 = view[10], m14 = view[14];
  const vp = cull?.viewProj;
  const margin = cull?.margin ?? 1.4;
  const yMin = cull?.clipY ? cull.clipY[0] : -Infinity;
  const yMax = cull?.clipY ? cull.clipY[1] : Infinity;
  const normals = cull?.normals && cull.eye ? cull.normals : null;
  const ex = cull?.eye?.x ?? 0, ey = cull?.eye?.y ?? 0, ez = cull?.eye?.z ?? 0;
  const depth = scratch.depth;
  const keys = scratch.keys;
  const counts = scratch.counts;
  let minZ = Infinity, maxZ = -Infinity;
  let visible = 0;
  for (let i = 0; i < count; i++) {
    const x = centers[i * 3], y = centers[i * 3 + 1], zw = centers[i * 3 + 2];
    let z = m2 * x + m6 * y + m10 * zw + m14;
    if (z < nearZ && (y < yMin || y > yMax)) z = 1;
    else if (z < nearZ && normals && normals[i * 3] * (ex - x) + normals[i * 3 + 1] * (ey - y) + normals[i * 3 + 2] * (ez - zw) < 0) z = 1;
    else if (z < nearZ && vp) {
      const w = (vp[3] * x + vp[7] * y + vp[11] * zw + vp[15]) * margin;
      const cx = vp[0] * x + vp[4] * y + vp[8] * zw + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * zw + vp[13];
      if (cx < -w || cx > w || cy < -w || cy > w) z = 1;
    }
    depth[i] = z;
    if (z < nearZ) {
      visible++;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }
  if (!visible) return 0;
  const buckets = counts.length;
  const scale = maxZ > minZ ? (buckets - 1) / (maxZ - minZ) : 0;
  counts.fill(0);
  for (let i = 0; i < count; i++) {
    const z = depth[i];
    if (z < nearZ) {
      const k = ((z - minZ) * scale) | 0; // most negative (farthest) first
      keys[i] = k;
      counts[k]++;
    } else {
      keys[i] = -1;
    }
  }
  for (let b = 1; b < buckets; b++) counts[b] += counts[b - 1];
  for (let i = count - 1; i >= 0; i--) {
    const k = keys[i];
    if (k >= 0) out[--counts[k]] = i;
  }
  return visible;
}

export function createSortScratch(count, buckets = 65536) {
  return { depth: new Float32Array(count), keys: new Int32Array(count), counts: new Uint32Array(buckets) };
}

/**
 * Encode splat records. Used by tests and the synthetic demo; the format is the standard one.
 * records: [{center:[x,y,z], scale:[sx,sy,sz], color:[r,g,b,a], rotation:[w,x,y,z]}]
 */
export function encodeSplat(records) {
  const buf = new ArrayBuffer(records.length * SPLAT_RECORD_BYTES);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  records.forEach((rec, i) => {
    const o = i * 32;
    for (let k = 0; k < 3; k++) dv.setFloat32(o + k * 4, rec.center[k], true);
    for (let k = 0; k < 3; k++) dv.setFloat32(o + 12 + k * 4, rec.scale[k], true);
    for (let k = 0; k < 4; k++) u8[o + 24 + k] = rec.color[k];
    const q = rec.rotation ?? [1, 0, 0, 0];
    const n = Math.hypot(...q) || 1;
    for (let k = 0; k < 4; k++) u8[o + 28 + k] = Math.max(0, Math.min(255, Math.round(128 + 128 * (q[k] / n))));
  });
  return buf;
}
