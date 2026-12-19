// Turns the Atlas GET payload into renderable, story-filtered geometry data.
// Pure: no DOM, no WebGL. Units are meters, +Y up, plan axes are X and Z.

const WALL_THICKNESS = 0.1;

export function storiesOf(model) {
  const set = new Set();
  for (const room of model?.layout?.rooms ?? []) set.add(Number(room.story) || 0);
  return [...set].sort((a, b) => a - b);
}

/** Area-weighted centroid of a simple x,z polygon, falling back to the vertex mean. */
export function polygonCentroid(points) {
  let area = 0, cx = 0, cz = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % n];
    const cross = x0 * z1 - x1 * z0;
    area += cross;
    cx += (x0 + x1) * cross;
    cz += (z0 + z1) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    let sx = 0, sz = 0;
    for (const [x, z] of points) { sx += x; sz += z; }
    return [sx / (n || 1), sz / (n || 1)];
  }
  return [cx / (3 * area), cz / (3 * area)];
}

export function pointInPolygon(x, z, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, zi] = points[i];
    const [xj, zj] = points[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * @param {object} atlas GET payload (model may be null)
 * @param {number|null|undefined} story requested story; defaults to the lowest
 */
export function buildLayout(atlas, story) {
  const model = atlas?.model;
  const layout = model?.layout;
  const empty = { stories: [], story: null, rooms: [], walls: [], openings: [], objects: [], links: [], bounds: null, clipY: null, roomById: new Map() };
  if (!layout || !Array.isArray(layout.rooms) || layout.rooms.length === 0) return empty;

  const stories = storiesOf(model);
  const current = stories.includes(Number(story)) ? Number(story) : stories[0];
  const membership = atlas.membership ?? {};
  const allRooms = new Map();
  for (const r of layout.rooms) {
    if (!Array.isArray(r.floor) || r.floor.length < 3) continue;
    const [cx, cz] = polygonCentroid(r.floor);
    const elevation = Number(r.elevation) || 0;
    const height = Number(r.height) > 0 ? Number(r.height) : 2.5;
    allRooms.set(r.id, {
      id: r.id,
      name: r.name ?? r.id,
      label: r.label ?? r.name ?? r.id,
      story: Number(r.story) || 0,
      elevation,
      height,
      floor: r.floor.map(([x, z]) => [Number(x), Number(z)]),
      center: [cx, elevation, cz],
      area: membership[r.id] ?? null,
    });
  }

  const rooms = [...allRooms.values()].filter((r) => r.story === current);
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const walls = [];
  for (const w of layout.walls ?? []) {
    const room = roomById.get(w.room);
    if (!room) continue;
    const [ax, az] = w.a, [bx, bz] = w.b;
    const dx = bx - ax, dz = bz - az;
    const length = Math.hypot(dx, dz);
    if (length < 1e-3) continue;
    const mid = [(ax + bx) / 2, (az + bz) / 2];
    // Perpendicular pointing away from the room centroid.
    let nx = -dz / length, nz = dx / length;
    if (nx * (mid[0] - room.center[0]) + nz * (mid[1] - room.center[2]) < 0) { nx = -nx; nz = -nz; }
    walls.push({
      id: w.id,
      room: w.room,
      a: [ax, az], b: [bx, bz],
      mid,
      length,
      yaw: -Math.atan2(dz, dx),
      height: Number(w.height) > 0 ? Number(w.height) : room.height,
      elevation: room.elevation,
      thickness: WALL_THICKNESS,
      outward: [nx, nz],
    });
  }

  const linkById = new Map((atlas.links ?? []).map((l) => [l.id, l]));
  const openings = [];
  for (const o of layout.openings ?? []) {
    const rs = o.rooms ?? [];
    if (!rs.some((id) => roomById.has(id))) continue;
    const n = o.normal ?? [0, 0, 1];
    const nl = Math.hypot(n[0], n[2]) || 1;
    openings.push({
      id: o.id,
      kind: o.kind,
      rooms: rs,
      center: o.center.map(Number),
      normal: [n[0] / nl, 0, n[2] / nl],
      yaw: Math.atan2(n[0] / nl, n[2] / nl),
      width: Number(o.width) || 0.8,
      height: Number(o.height) || 2,
      link: linkById.get(o.id) ?? null,
    });
  }

  const objects = [];
  for (const o of layout.objects ?? []) {
    if (!roomById.has(o.room)) continue;
    objects.push({
      id: o.id,
      room: o.room,
      category: o.category,
      center: o.center.map(Number),
      size: o.size.map((v) => Math.max(0.02, Number(v) || 0)),
      yaw: ((Number(o.yaw_deg) || 0) * Math.PI) / 180,
    });
  }

  // Reviewed links between rooms. Model openings carry their own position; manual links run
  // between the two room centers.
  const openingIds = new Set(openings.map((o) => o.id));
  const links = [];
  for (const l of atlas.links ?? []) {
    const [a, b] = l.rooms ?? [];
    const ra = allRooms.get(a), rb = b === 'outside' ? null : allRooms.get(b);
    if (!roomById.has(a) && !(rb && roomById.has(b))) continue;
    const opening = openings.find((o) => o.id === l.id);
    let position;
    if (opening) position = [opening.center[0], opening.center[1], opening.center[2]];
    else if (ra && rb) position = [(ra.center[0] + rb.center[0]) / 2, Math.max(ra.elevation, rb.elevation) + 1.1, (ra.center[2] + rb.center[2]) / 2];
    else if (ra) position = [ra.center[0], ra.elevation + 1.1, ra.center[2]];
    else continue;
    links.push({
      id: l.id,
      kind: l.kind,
      rooms: [a, b],
      enabled: l.enabled !== false,
      contact: l.contact ?? null,
      position,
      manual: !openingIds.has(l.id),
      ends: ra && rb ? [ra.center, rb.center] : null,
    });
  }

  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const r of rooms) {
    for (const [x, z] of r.floor) {
      if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
      if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
    }
    if (r.elevation < min[1]) min[1] = r.elevation;
    if (r.elevation + r.height > max[1]) max[1] = r.elevation + r.height;
  }

  // With more than one story, everything outside the current story's slab is clipped.
  const clipY = stories.length > 1 ? [min[1] - 0.25, max[1] + 0.05] : null;

  return { stories, story: current, rooms, walls, openings, objects, links, bounds: { min, max }, clipY, roomById, allRooms };
}

/** Bounds of one room as {min,max}. */
export function roomBounds(room) {
  const min = [Infinity, room.elevation, Infinity], max = [-Infinity, room.elevation + room.height, -Infinity];
  for (const [x, z] of room.floor) {
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
  }
  return { min, max };
}
