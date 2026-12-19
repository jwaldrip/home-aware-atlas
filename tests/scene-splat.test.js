// Gaussian splat decoding, covariance and depth sorting. Run: node --test tests/scene*.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { covariance, createSortScratch, encodeSplat, packSplat, parseSplat, sortSplats, SPLAT_MAX_RECORDS } from '../src/scene/splat.js';
import { syntheticSplat } from './scene-fixtures.js';

const close = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('decodes standard 32-byte records', () => {
  const buf = encodeSplat([
    { center: [1, 2, 3], scale: [0.1, 0.2, 0.3], color: [10, 20, 30, 200], rotation: [1, 0, 0, 0] },
    { center: [-1, 0.5, 4], scale: [0.05, 0.05, 0.05], color: [255, 0, 0, 255] },
  ]);
  assert.equal(buf.byteLength, 64);
  const s = parseSplat(buf);
  assert.equal(s.count, 2);
  assert.deepEqual([...s.centers.slice(0, 3)], [1, 2, 3]);
  assert.deepEqual([...s.colors.slice(0, 4)], [10, 20, 30, 200]);
  close(s.covs[0], 0.01); close(s.covs[3], 0.04); close(s.covs[5], 0.09);
  close(s.covs[1], 0); close(s.covs[2], 0); close(s.covs[4], 0);
  assert.deepEqual(s.bounds, { min: [-1, 0.5, 3], max: [1, 2, 4] });
});

test('byte quaternion rotates the covariance: 90 degrees about Z swaps x and y spread', () => {
  const c = Math.SQRT1_2;
  const s = parseSplat(encodeSplat([{ center: [0, 0, 0], scale: [0.4, 0.1, 0.1], color: [1, 1, 1, 255], rotation: [c, 0, 0, c] }]));
  // Byte quantization of 0.7071 gives about 0.5% error.
  close(s.covs[0], 0.01, 2e-3);
  close(s.covs[3], 0.16, 2e-3);
});

test('covariance equals R S S^T R^T for an arbitrary rotation', () => {
  const q = [0.8, 0.2, -0.4, 0.3];
  const n = Math.hypot(...q);
  const [w, x, y, z] = q.map((v) => v / n);
  const R = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
  const s = [0.3, 0.05, 0.12];
  const out = new Float32Array(6);
  const axis = new Float32Array(3);
  covariance(...s, ...q, out, 0, axis, 0);
  const full = (i, j) => R[i][0] * s[0] * s[0] * R[j][0] + R[i][1] * s[1] * s[1] * R[j][1] + R[i][2] * s[2] * s[2] * R[j][2];
  [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].forEach(([i, j], k) => close(out[k], full(i, j)));
  [0, 1, 2].forEach((i) => close(axis[i], R[i][2]));
});

test('thin splats keep their local +Z normal, round ones do not', () => {
  const s = parseSplat(encodeSplat([
    { center: [0, 0, 0], scale: [0.1, 0.1, 0.004], color: [1, 1, 1, 255], rotation: [Math.SQRT1_2, -Math.SQRT1_2, 0, 0] },
    { center: [0, 0, 0], scale: [0.1, 0.1, 0.1], color: [1, 1, 1, 255] },
  ]));
  close(s.normals[0], 0, 1e-2); close(s.normals[1], 1, 1e-2); close(s.normals[2], 0, 1e-2);
  assert.deepEqual([...s.normals.slice(3)], [0, 0, 0]);
});

test('rejects malformed lengths and oversized scenes; skips invisible and non-finite records', () => {
  assert.throws(() => parseSplat(new ArrayBuffer(33)), /multiple of 32/);
  assert.throws(() => parseSplat(new ArrayBuffer(32 * 3), { maxRecords: 2 }), /limit/);
  assert.equal(SPLAT_MAX_RECORDS, 400000);
  const s = parseSplat(encodeSplat([
    { center: [0, 0, 0], scale: [0.1, 0.1, 0.1], color: [1, 1, 1, 0] },
    { center: [NaN, 0, 0], scale: [0.1, 0.1, 0.1], color: [1, 1, 1, 255] },
    { center: [5, 5, 5], scale: [0.1, 0.1, 0.1], color: [9, 9, 9, 255] },
  ]));
  assert.equal(s.count, 1);
  assert.equal(s.skipped, 2);
  assert.deepEqual([...s.centers], [5, 5, 5]);
});

test('accepts an unaligned view of the same bytes', () => {
  const buf = syntheticSplat(0.25);
  const padded = new Uint8Array(buf.byteLength + 1);
  padded.set(new Uint8Array(buf), 1);
  const a = parseSplat(buf);
  const b = parseSplat(padded.subarray(1));
  assert.equal(a.count, b.count);
  assert.deepEqual(a.centers, b.centers);
  assert.deepEqual(a.covs, b.covs);
});

test('packs three float texels and one color texel per splat within the texture limit', () => {
  const s = parseSplat(syntheticSplat(0.25));
  const p = packSplat(s, 2048);
  assert.equal(p.perRow, 512);
  assert.equal(p.width, 1536);
  assert.equal(p.rows, Math.ceil(s.count / 512));
  const i = s.count - 1;
  const t = (Math.floor(i / p.perRow) * p.width + (i % p.perRow) * 3) * 4;
  assert.deepEqual([...p.data.slice(t, t + 3)], [...s.centers.slice(i * 3, i * 3 + 3)]);
  close(p.data[t + 8], s.covs[i * 6 + 5]);
  assert.deepEqual([...p.color.slice(i * 4, i * 4 + 4)], [...s.colors.slice(i * 4, i * 4 + 4)]);
});

test('sorts back to front and leaves out splats behind the camera', () => {
  // Camera at origin looking down -Z: view matrix is identity.
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const zs = [-1, -7, 3, -2.5, -0.01, -4, -7.0001];
  const centers = new Float32Array(zs.flatMap((z) => [0, 0, z]));
  const out = new Float32Array(zs.length);
  const n = sortSplats(centers, zs.length, view, out, createSortScratch(zs.length));
  assert.equal(n, 5);
  const order = [...out.slice(0, n)].map((i) => zs[i]);
  for (let k = 1; k < order.length; k++) assert.ok(order[k - 1] <= order[k], `not far-to-near: ${order}`);
  assert.ok(!order.includes(3) && !order.includes(-0.01));
});

test('sort leaves out splats outside the frustum, outside the story slab, and thin ones seen from behind', () => {
  const view = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  // Perspective 90 degrees, aspect 1: clip w = -z, x within [-w, w].
  const n = 0.05, f = 100;
  const viewProj = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
  const centers = new Float32Array([
    0, 0, -5, // ahead
    20, 0, -5, // far right, outside even with margin
    0, 9, -5, // above the slab
    0, 0, -6, // thin, facing away (normal -Z points away from the eye at the origin)
    0, 0, -7, // thin, facing the eye
  ]);
  const normals = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 1]);
  const out = new Float32Array(5);
  const visible = sortSplats(centers, 5, view, out, createSortScratch(5), -0.05, { viewProj, clipY: [-1, 3], normals, eye: { x: 0, y: 0, z: 0 } });
  assert.equal(visible, 2);
  assert.deepEqual([...out.slice(0, 2)], [4, 0], 'farthest first');
});

test('sort agrees with a reference sort for a moved camera within bucket precision', () => {
  const s = parseSplat(syntheticSplat(0.5));
  // Camera at (5, 4, 6) looking at the origin.
  const eye = [5, 4, 6];
  const f = eye.map((v) => -v); const fl = Math.hypot(...f); const fw = f.map((v) => v / fl);
  const up = [0, 1, 0];
  const r = [fw[1] * up[2] - fw[2] * up[1], fw[2] * up[0] - fw[0] * up[2], fw[0] * up[1] - fw[1] * up[0]];
  const rl = Math.hypot(...r); const rr = r.map((v) => v / rl);
  const u = [rr[1] * fw[2] - rr[2] * fw[1], rr[2] * fw[0] - rr[0] * fw[2], rr[0] * fw[1] - rr[1] * fw[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const view = new Float32Array([rr[0], u[0], -fw[0], 0, rr[1], u[1], -fw[1], 0, rr[2], u[2], -fw[2], 0, -dot(rr, eye), -dot(u, eye), dot(fw, eye), 1]);
  const out = new Float32Array(s.count);
  const n = sortSplats(s.centers, s.count, view, out, createSortScratch(s.count));
  assert.equal(n, s.count);
  const depth = (i) => view[2] * s.centers[i * 3] + view[6] * s.centers[i * 3 + 1] + view[10] * s.centers[i * 3 + 2] + view[14];
  const range = depth(out[n - 1]) - depth(out[0]);
  let worst = 0;
  for (let k = 1; k < n; k++) worst = Math.max(worst, depth(out[k - 1]) - depth(out[k]));
  assert.ok(worst <= range / 65535 + 1e-6, `inversion ${worst} exceeds one bucket`);
  assert.equal(new Set(out).size, n);
});
