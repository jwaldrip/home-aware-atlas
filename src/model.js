// Pure geometry and review-draft logic for the Atlas payload.
// Coordinates follow the bundle contract: metres, +Y up, the plan is X across
// and Z down the SVG, so a room floor [[x, z], ...] maps straight onto SVG.

const ID = /^[a-z][a-z0-9_-]{0,31}$/;
/** Only doors and windows carry a contact sensor; passages and stairs are always open. */
export const CONTACT_KINDS = ["door", "window"];
export const MANUAL_KINDS = ["opening", "stairs"];
export const CONTACT_CLASSES = ["door", "window", "opening", "garage_door"];

export function layoutOf(payload) {
  const layout = payload?.model?.layout;
  return {
    rooms: Array.isArray(layout?.rooms) ? layout.rooms : [],
    walls: Array.isArray(layout?.walls) ? layout.walls : [],
    openings: Array.isArray(layout?.openings) ? layout.openings : [],
    objects: Array.isArray(layout?.objects) ? layout.objects : [],
  };
}

export function stories(payload) {
  const set = new Set(layoutOf(payload).rooms.map((r) => Number(r.story) || 0));
  return [...set].sort((a, b) => a - b);
}

export function roomMap(payload) {
  const map = new Map();
  for (const room of layoutOf(payload).rooms) map.set(room.id, room);
  return map;
}

export function polygonArea(floor) {
  let a = 0;
  for (let i = 0; i < floor.length; i++) {
    const [x1, z1] = floor[i];
    const [x2, z2] = floor[(i + 1) % floor.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

/** Area-weighted centroid; either winding works, degenerate polygons fall back to the mean. */
export function centroid(floor) {
  if (!Array.isArray(floor) || floor.length === 0) return [0, 0];
  const a = polygonArea(floor);
  if (Math.abs(a) < 1e-9) {
    const sx = floor.reduce((s, p) => s + p[0], 0);
    const sz = floor.reduce((s, p) => s + p[1], 0);
    return [sx / floor.length, sz / floor.length];
  }
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < floor.length; i++) {
    const [x1, z1] = floor[i];
    const [x2, z2] = floor[(i + 1) % floor.length];
    const f = x1 * z2 - x2 * z1;
    cx += (x1 + x2) * f;
    cz += (z1 + z2) * f;
  }
  return [cx / (6 * a), cz / (6 * a)];
}

export function pointInPolygon(x, z, floor) {
  let inside = false;
  for (let i = 0, j = floor.length - 1; i < floor.length; j = i++) {
    const [xi, zi] = floor[i];
    const [xj, zj] = floor[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Room (on the given story) containing plan point x,z, or null. */
export function roomAt(payload, story, x, z) {
  for (const room of layoutOf(payload).rooms) {
    if ((Number(room.story) || 0) === story && pointInPolygon(x, z, room.floor)) return room;
  }
  return null;
}

export function storyOfRoom(payload, roomId) {
  const room = roomMap(payload).get(roomId);
  return room ? Number(room.story) || 0 : null;
}

/** Bounds of a story's drawing as {minX, minZ, maxX, maxZ}, padded. */
export function storyBounds(payload, story, pad = 1.1) {
  const { rooms, walls } = layoutOf(payload);
  const ids = new Set();
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const take = (x, z) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  for (const room of rooms) {
    if ((Number(room.story) || 0) !== story) continue;
    ids.add(room.id);
    for (const [x, z] of room.floor || []) take(x, z);
  }
  for (const wall of walls) {
    if (!ids.has(wall.room)) continue;
    take(wall.a[0], wall.a[1]);
    take(wall.b[0], wall.b[1]);
  }
  if (!Number.isFinite(minX)) return { minX: -5, minZ: -5, maxX: 5, maxZ: 5 };
  return { minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad };
}

/**
 * Where a link sits on the plan. Links backed by a model opening use the
 * measured centre, normal and width. Manual links have no coordinates, so they
 * run between the two room centres (or from a room toward the outside).
 */
export function linkGeometry(payload, link) {
  const rooms = roomMap(payload);
  const opening = layoutOf(payload).openings.find((o) => o.id === link.id);
  if (opening) {
    const [x, , z] = opening.center;
    const [nx, , nz] = opening.normal || [0, 0, 1];
    return { kind: "measured", x, z, nx, nz, width: Number(opening.width) || 0.8, opening };
  }
  const [a, b] = link.rooms || [];
  const ra = rooms.get(a);
  const rb = rooms.get(b);
  const pa = ra ? centroid(ra.floor) : null;
  const pb = rb ? centroid(rb.floor) : null;
  if (pa && pb) return { kind: "manual", from: pa, to: pb };
  const p = pa || pb;
  return p ? { kind: "manual", from: p, to: [p[0], p[1] - 1.2] } : null;
}

/** Stories a link is drawn on: every story of a room it touches. */
export function linkStories(payload, link) {
  const out = new Set();
  for (const id of link.rooms || []) {
    const s = storyOfRoom(payload, id);
    if (s !== null) out.add(s);
  }
  return out;
}

/** True when the plan should treat the link as open right now. */
export function linkState(link, states) {
  if (link.enabled === false) return "disabled";
  if (link.kind === "opening" || link.kind === "stairs") return "open";
  if (!link.contact) return "unknown";
  const st = states?.[link.contact];
  if (!st || st.state === "unavailable" || st.state === "unknown") return "unknown";
  return st.state === "on" ? "open" : "closed";
}

// ---------------------------------------------------------------- review draft

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function draftFrom(payload) {
  const membership = {};
  for (const [room, area] of Object.entries(payload?.membership || {})) {
    if (area) membership[room] = area;
  }
  return {
    revision: Number(payload?.revision) || 0,
    membership,
    placements: clone(payload?.placements || []),
    links: clone(payload?.links || []),
    north_deg: Number(payload?.north_deg) || 0,
    north_confirmed: payload?.north_confirmed === true,
    active: payload?.active === true,
  };
}

/** The PUT body: exactly the seven agreed fields, mapped rooms only. */
export function putBody(draft) {
  const membership = {};
  for (const [room, area] of Object.entries(draft.membership || {})) {
    if (area) membership[room] = area;
  }
  return {
    revision: draft.revision,
    membership,
    placements: draft.placements.map((p) => ({
      entity_id: p.entity_id,
      room: p.room,
      position: p.position.map(Number),
      anchor: p.anchor ?? null,
      status: p.status,
      source: p.source,
    })),
    links: draft.links.map((l) => ({
      id: l.id,
      rooms: [l.rooms[0], l.rooms[1]],
      kind: l.kind,
      enabled: l.enabled !== false,
      contact: CONTACT_KINDS.includes(l.kind) ? l.contact || null : null,
    })),
    north_deg: ((Number(draft.north_deg) % 360) + 360) % 360,
    north_confirmed: draft.north_confirmed === true,
    active: draft.active === true,
  };
}

/** Client-side mirror of the server's rejections, so the form explains itself before Save. */
export function validateDraft(draft, payload, states = {}) {
  const errors = [];
  const rooms = roomMap(payload);
  const openings = layoutOf(payload).openings;

  const seenArea = new Map();
  for (const [room, area] of Object.entries(draft.membership)) {
    if (!area) continue;
    if (!rooms.has(room)) errors.push(`Unknown scanned room ${room}.`);
    if (seenArea.has(area)) {
      errors.push(`${nameOf(rooms, room)} and ${nameOf(rooms, seenArea.get(area))} are both mapped to the same area.`);
    } else seenArea.set(area, room);
  }

  const anchorIds = new Set([...openings.map((o) => o.id), ...layoutOf(payload).objects.map((o) => o.id)]);
  const seenEntity = new Set();
  for (const p of draft.placements) {
    if (seenEntity.has(p.entity_id)) errors.push(`${p.entity_id} is placed twice.`);
    seenEntity.add(p.entity_id);
    if (!rooms.has(p.room)) errors.push(`${p.entity_id} sits in an unknown room.`);
    else if (!draft.membership[p.room]) errors.push(`${p.entity_id} is placed in ${nameOf(rooms, p.room)}, which is not mapped to an area.`);
    if (!Array.isArray(p.position) || p.position.length !== 3 || p.position.some((v) => !Number.isFinite(Number(v)))) {
      errors.push(`${p.entity_id} has no valid position.`);
    }
    if (p.anchor && !anchorIds.has(p.anchor)) errors.push(`${p.entity_id} is anchored to unknown ${p.anchor}.`);
  }

  const linkIds = new Map();
  for (const l of draft.links) linkIds.set(l.id, (linkIds.get(l.id) || 0) + 1);
  for (const o of openings) {
    const n = linkIds.get(o.id) || 0;
    if (n !== 1) errors.push(`Opening ${o.id} must appear exactly once (found ${n}).`);
  }
  for (const l of draft.links) {
    const measured = openings.some((o) => o.id === l.id);
    if (!measured) {
      if (!/^manual_/.test(l.id) || !ID.test(l.id)) errors.push(`Connection ${l.id} needs an id starting manual_.`);
      if (!MANUAL_KINDS.includes(l.kind)) errors.push(`Added connection ${l.id} must be an opening or stairs.`);
    }
    const [a, b] = l.rooms || [];
    if (!rooms.has(a)) errors.push(`Connection ${l.id} starts in an unknown room.`);
    if (!(b === "outside" || rooms.has(b))) errors.push(`Connection ${l.id} ends in an unknown room.`);
    if (a === b) errors.push(`Connection ${l.id} joins a room to itself.`);
    if (l.contact && !CONTACT_KINDS.includes(l.kind)) errors.push(`Connection ${l.id} is a ${l.kind}; only doors and windows take a contact sensor.`);
    else if (l.contact) {
      const st = states[l.contact];
      const dc = st?.attributes?.device_class;
      if (!l.contact.startsWith("binary_sensor.")) errors.push(`${l.contact} is not a binary sensor.`);
      else if (st && !CONTACT_CLASSES.includes(dc)) errors.push(`${l.contact} is not a door, window or opening sensor.`);
    }
  }
  const north = Number(draft.north_deg);
  if (!Number.isFinite(north)) errors.push("North must be a number of degrees.");
  return errors;
}

function nameOf(rooms, id) {
  return rooms.get(id)?.name || id;
}

/**
 * Map a scanned room to an area, or unmap it. When the area changes, every
 * device placed in that room belonged to the old area, so those placements
 * are dropped; fresh proposals for the new area come from /propose.
 */
export function setMembership(draft, roomId, areaId) {
  const membership = { ...draft.membership };
  const before = membership[roomId] || null;
  if (areaId) membership[roomId] = areaId;
  else delete membership[roomId];
  const changed = before !== (areaId || null);
  return { ...draft, membership, placements: changed ? draft.placements.filter((p) => p.room !== roomId) : draft.placements };
}

/** Change the bearing. Any change withdraws the confirmation, which must be given again. */
export function setNorth(draft, degrees) {
  const next = ((Math.round(Number(degrees) || 0) % 360) + 360) % 360;
  const prev = ((Math.round(Number(draft.north_deg) || 0) % 360) + 360) % 360;
  return { ...draft, north_deg: next, north_confirmed: next === prev ? draft.north_confirmed : false };
}

/**
 * Fold a fresh /propose answer into the draft. Anything a person confirmed or
 * placed stays; only rule or camera proposals are replaced.
 */
export function mergeProposals(placements, proposals) {
  const kept = placements.filter((p) => p.status === "confirmed" || p.source === "user");
  const taken = new Set(kept.map((p) => p.entity_id));
  const fresh = (proposals || []).filter((p) => !taken.has(p.entity_id)).map(clone);
  return [...kept, ...fresh].sort((a, b) => a.entity_id.localeCompare(b.entity_id));
}

export function confirmPlacements(draft, roomId = null) {
  return {
    ...draft,
    placements: draft.placements.map((p) => (roomId === null || p.room === roomId ? { ...p, status: "confirmed" } : p)),
  };
}

export function placeEntity(draft, entityId, roomId, position) {
  const rest = draft.placements.filter((p) => p.entity_id !== entityId);
  const prior = draft.placements.find((p) => p.entity_id === entityId);
  const placed = {
    entity_id: entityId,
    room: roomId,
    position: position.map((v) => Number(Number(v).toFixed(3))),
    anchor: null,
    status: "confirmed",
    source: "user",
  };
  if (prior && prior.room === roomId && prior.anchor && samePoint(prior.position, position)) placed.anchor = prior.anchor;
  return { ...draft, placements: [...rest, placed].sort((a, b) => a.entity_id.localeCompare(b.entity_id)) };
}

function samePoint(a, b) {
  return Array.isArray(a) && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
}

/**
 * Anchors a placement can use: openings that touch its room and objects in
 * it. Exterior windows come first because a blind anchored to one gives the
 * solar decision a measured bearing.
 */
export function anchorOptions(payload, roomId) {
  const { openings, objects } = layoutOf(payload);
  const touching = openings.filter((o) => (o.rooms || []).includes(roomId));
  const rank = (o) => (o.kind === "window" && o.rooms.includes("outside") ? 0 : o.kind === "window" ? 1 : 2);
  touching.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
  return [
    ...touching.map((o) => ({ id: o.id, type: "opening", kind: o.kind, exterior: o.rooms.includes("outside"), center: o.center, normal: o.normal })),
    ...objects.filter((o) => o.room === roomId).map((o) => ({ id: o.id, type: "object", kind: o.category, exterior: false, center: o.center })),
  ];
}

/** Anchor a placement and move it onto the anchor's measured centre; null clears the anchor. */
export function setAnchor(draft, payload, entityId, anchorId) {
  const prior = draft.placements.find((p) => p.entity_id === entityId);
  if (!prior) return draft;
  let next = { ...prior, anchor: null, status: "confirmed", source: "user" };
  if (anchorId) {
    const option = anchorOptions(payload, prior.room).find((o) => o.id === anchorId);
    if (!option) return draft;
    next = { ...next, anchor: anchorId, position: option.center.map((v) => Number(Number(v).toFixed(3))) };
  }
  return { ...draft, placements: draft.placements.map((p) => (p.entity_id === entityId ? next : p)) };
}

export function unplaceEntity(draft, entityId) {
  return { ...draft, placements: draft.placements.filter((p) => p.entity_id !== entityId) };
}

export function updateLink(draft, id, patch) {
  return {
    ...draft,
    links: draft.links.map((l) => {
      if (l.id !== id) return l;
      const next = { ...l, ...patch };
      if (!CONTACT_KINDS.includes(next.kind)) next.contact = null;
      return next;
    }),
  };
}

export function addManualLink(draft, a, b, kind) {
  let n = 1;
  const ids = new Set(draft.links.map((l) => l.id));
  while (ids.has(`manual_${n}`)) n++;
  const link = { id: `manual_${n}`, rooms: [a, b], kind: MANUAL_KINDS.includes(kind) ? kind : "opening", enabled: true, contact: null };
  return { ...draft, links: [...draft.links, link] };
}

export function removeManualLink(draft, id) {
  if (!id.startsWith("manual_")) return draft;
  return { ...draft, links: draft.links.filter((l) => l.id !== id) };
}

/** Accept only the same-origin scene path the backend is allowed to hand out. */
export function safeSplatPath(splatUrl, revision) {
  if (typeof splatUrl !== "string") return null;
  const m = /^\/api\/home_aware\/atlas\/scene\.splat\?rev=(\d+)$/.exec(splatUrl);
  if (!m || Number(m[1]) !== Number(revision)) return null;
  return splatUrl;
}

/** Bearing (degrees clockwise from north) an outward window normal faces. */
export function windowBearing(northDeg, nx, nz) {
  const deg = Number(northDeg) + (Math.atan2(nx, -nz) * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function compassWord(bearing) {
  const words = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return words[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}
