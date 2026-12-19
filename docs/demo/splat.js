// Procedural Gaussian scene for the demo house: painted walls, timber and
// tiled floors and soft furniture, written in the standard 32-byte .splat
// record so the real photo view renders it. Deterministic; no image data.

const PAINT = {
  front: [196, 182, 160], kitchen: [214, 206, 188], hall: [176, 170, 160], study: [150, 166, 156], bath: [202, 214, 216],
  utility: [190, 188, 180], bedroom: [178, 170, 196], landing: [184, 178, 168], small: [214, 196, 170], shower: [208, 216, 218],
};
const FLOOR = {
  front: [146, 106, 70], kitchen: [168, 160, 148], hall: [132, 96, 62], study: [138, 100, 66], bath: [200, 200, 196],
  utility: [160, 156, 150], bedroom: [150, 112, 80], landing: [130, 94, 64], small: [158, 120, 84], shower: [196, 198, 196],
};
const FURNITURE = { sofa: [92, 110, 128], chair: [150, 92, 64], table: [120, 86, 58], storage: [210, 204, 192], bathtub: [236, 236, 232], washer: [226, 228, 228], bed: [222, 214, 200] };

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const enc = (q) => Math.max(0, Math.min(255, Math.round(128 + 128 * q)));

export function buildSplat(layout, { density = 1 } = {}) {
  const rand = rng(7);
  const recs = [];
  const push = (x, y, z, sx, sy, sz, rgb, a, q, weight) => recs.push({ x, y, z, sx, sy, sz, rgb, a, q, weight });
  const jitter = (rgb, k = 14) => rgb.map((v) => Math.max(0, Math.min(255, Math.round(v + (rand() - 0.5) * k))));
  const floorQ = [Math.SQRT1_2, -Math.SQRT1_2, 0, 0]; // local z to +Y

  const byId = new Map(layout.rooms.map((r) => [r.id, r]));
  const inside = (x, z, floor) => {
    let ok = false;
    for (let i = 0, j = floor.length - 1; i < floor.length; j = i++) {
      const [xi, zi] = floor[i];
      const [xj, zj] = floor[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) ok = !ok;
    }
    return ok;
  };

  for (const room of layout.rooms) {
    const xs = room.floor.map((p) => p[0]);
    const zs = room.floor.map((p) => p[1]);
    const step = 0.09 / Math.sqrt(density);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
      for (let z = Math.min(...zs); z <= Math.max(...zs); z += step) {
        const px = x + (rand() - 0.5) * step;
        const pz = z + (rand() - 0.5) * step;
        if (!inside(px, pz, room.floor)) continue;
        const plank = Math.floor((pz * 6.5) % 2) ? 1 : 0.92;
        const rgb = jitter(FLOOR[room.id] || [150, 140, 130]).map((v) => Math.round(v * plank));
        push(px, room.elevation + 0.002, pz, step * 0.75, step * 0.75, 0.006, rgb, 250, floorQ, 3);
        if (room.story > 0 || rand() < 0.5) {
          // Ceiling, sparser and pale, so the photo view reads as enclosed.
          if (rand() < 0.35) push(px, room.elevation + room.height, pz, step * 1.2, step * 1.2, 0.008, jitter([236, 234, 228], 8), 200, floorQ, 1);
        }
      }
    }
  }

  for (const wall of layout.walls) {
    const room = byId.get(wall.room);
    const [ax, az] = wall.a;
    const [bx, bz] = wall.b;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.01) continue;
    const tx = (bx - ax) / len;
    const tz = (bz - az) / len;
    const nx = -tz;
    const nz = tx;
    const phi = Math.atan2(nx, nz);
    const q = [Math.cos(phi / 2), 0, Math.sin(phi / 2), 0];
    const step = 0.1 / Math.sqrt(density);
    const paint = PAINT[room.id] || [190, 185, 175];
    for (let s = 0; s <= len; s += step) {
      for (let h = 0; h <= wall.height; h += step) {
        const gap = layout.openings.find((o) => {
          if (byId.get(o.rooms[0])?.story !== room.story) return false;
          const dx = ax + tx * s - o.center[0];
          const dz = az + tz * s - o.center[2];
          const along = Math.abs(dx * tx + dz * tz);
          const off = Math.abs(dx * nx + dz * nz);
          const y0 = o.center[1] - o.height / 2;
          return off < 0.12 && along < o.width / 2 && h >= y0 - room.elevation && h <= y0 - room.elevation + o.height;
        });
        const x = ax + tx * s + (rand() - 0.5) * step * 0.5;
        const z = az + tz * s + (rand() - 0.5) * step * 0.5;
        if (gap) {
          if (gap.kind === "window") push(x, room.elevation + h, z, step * 0.7, step * 0.7, 0.004, jitter([186, 212, 226], 10), 90, q, 1);
          continue;
        }
        const skirting = h < 0.1;
        push(x, room.elevation + h, z, step * 0.72, step * 0.72, 0.006, skirting ? jitter([238, 236, 230], 6) : jitter(paint, 10), 255, q, 2);
      }
    }
  }

  for (const obj of layout.objects) {
    const [cx, cy, cz] = obj.center;
    const [w, h, d] = obj.size;
    const rgb = FURNITURE[obj.category] || [160, 150, 140];
    const yaw = ((Number(obj.yaw_deg) || 0) * Math.PI) / 180;
    const n = Math.round(260 * w * d * density + 40);
    for (let i = 0; i < n; i++) {
      const lx = (rand() - 0.5) * w;
      const lz = (rand() - 0.5) * d;
      const ly = (rand() - 0.5) * h;
      const x = cx + lx * Math.cos(yaw) + lz * Math.sin(yaw);
      const z = cz - lx * Math.sin(yaw) + lz * Math.cos(yaw);
      const r = 0.05 + rand() * 0.05;
      push(x, cy + ly, z, r, r * 0.8, r * 0.7, jitter(rgb, 20), 235, [1, 0, 0, 0], 2);
    }
  }

  recs.sort((a, b) => b.weight * b.sx * b.sy - a.weight * a.sx * a.sy);
  const buf = new ArrayBuffer(recs.length * 32);
  const view = new DataView(buf);
  recs.forEach((r, i) => {
    const o = i * 32;
    view.setFloat32(o, r.x, true);
    view.setFloat32(o + 4, r.y, true);
    view.setFloat32(o + 8, r.z, true);
    view.setFloat32(o + 12, r.sx, true);
    view.setFloat32(o + 16, r.sy, true);
    view.setFloat32(o + 20, r.sz, true);
    view.setUint8(o + 24, r.rgb[0]);
    view.setUint8(o + 25, r.rgb[1]);
    view.setUint8(o + 26, r.rgb[2]);
    view.setUint8(o + 27, r.a);
    view.setUint8(o + 28, enc(r.q[0]));
    view.setUint8(o + 29, enc(r.q[1]));
    view.setUint8(o + 30, enc(r.q[2]));
    view.setUint8(o + 31, enc(r.q[3]));
  });
  return buf;
}
