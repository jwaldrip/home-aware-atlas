// The measured floor plan as an SVG string. Drawn the way an architect draws
// an as-built: walls in solid poché, door leaves and swings, glazing as thin
// double lines, furniture as faint outlines, and live state washed over each
// floor. The SVG user unit is the metre.

import { esc, c, fmt, entityName } from "./util.js";
import { layoutOf, storyBounds, centroid, linkGeometry, linkStories, linkState, roomMap, pointInPolygon } from "./model.js";
import { roomLayer, entityKind, kindOnLayer, entityActive } from "./layers.js";
import { GLYPHS } from "./glyphs.js";

/**
 * @param {object} payload  GET payload (model, rooms, zones, recent ...)
 * @param {object} o        { story, layer, states, selected, membership, placements, links,
 *                            review, ppm (screen pixels per metre), placing, focus }
 */
export function renderPlan(payload, o) {
  const { rooms, walls, openings, objects } = layoutOf(payload);
  const story = o.story ?? 0;
  const states = o.states || {};
  const membership = o.membership ?? payload.membership ?? {};
  const placements = o.placements ?? payload.placements ?? [];
  const links = o.links ?? payload.links ?? [];
  const layer = o.layer || "lights";
  const b = storyBounds(payload, story);
  const ppm = o.ppm > 0 ? o.ppm : 40;
  const px = (n) => n / ppm; // screen pixels to metres
  const onStory = rooms.filter((r) => (Number(r.story) || 0) === story);
  const ids = new Set(onStory.map((r) => r.id));
  const rmap = roomMap(payload);

  const parts = [];
  parts.push(
    `<svg class="plan${o.placing ? " placing" : ""}" xmlns="http://www.w3.org/2000/svg" viewBox="${c(b.minX)} ${c(b.minZ)} ${c(b.maxX - b.minX)} ${c(b.maxZ - b.minZ)}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Floor plan, story ${esc(story)}">`,
  );
  parts.push(
    `<defs><pattern id="ha-hatch" width="${c(px(6))}" height="${c(px(6))}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${c(px(6))}" class="hatch"/></pattern>` + `</defs>`,
  );

  // Floors with the live wash for the current layer.
  parts.push(`<g class="floors">`);
  for (const room of onStory) {
    const reading = roomLayer(payload, room.id, layer, states, membership);
    const pts = (room.floor || []).map(([x, z]) => `${c(x)},${c(z)}`).join(" ");
    const mapped = Boolean(membership[room.id]);
    const cls = ["floor", mapped ? "" : "unmapped", o.selected === room.id ? "selected" : ""].filter(Boolean).join(" ");
    parts.push(`<polygon class="${cls}" points="${pts}" data-room="${esc(room.id)}"/>`);
    if (reading.fill && reading.strength > 0) {
      parts.push(`<polygon class="wash" points="${pts}" fill="${reading.fill}" fill-opacity="${fmt(reading.strength, 2)}" data-room="${esc(room.id)}"/>`);
    }
  }
  parts.push(`</g>`);

  // Zones on the automation layer: a dashed outline around every member floor.
  if (layer === "automation") {
    const areaToRoom = new Map(Object.entries(membership).map(([room, area]) => [area, room]));
    (payload.zones || []).forEach((zone, i) => {
      const members = (zone.rooms || []).map((a) => rmap.get(areaToRoom.get(a))).filter((r) => r && ids.has(r.id));
      if (!members.length) return;
      parts.push(`<g class="zone zone-${i % 4}">`);
      for (const r of members) parts.push(`<polygon points="${r.floor.map(([x, z]) => `${c(x)},${c(z)}`).join(" ")}" stroke-width="${c(px(2))}" stroke-dasharray="${c(px(7))} ${c(px(4))}"/>`);
      parts.push(`</g>`);
    });
  }

  // Furniture outlines.
  parts.push(`<g class="objects">`);
  for (const obj of objects) {
    if (!ids.has(obj.room)) continue;
    const [x, , z] = obj.center;
    const [w, , d] = obj.size;
    parts.push(
      `<rect x="${c(-w / 2)}" y="${c(-d / 2)}" width="${c(w)}" height="${c(d)}" transform="translate(${c(x)} ${c(z)}) rotate(${fmt(-Number(obj.yaw_deg) || 0, 2)})" stroke-width="${c(px(1))}"/>`,
    );
  }
  parts.push(`</g>`);

  // Walls: solid poché.
  const wallW = Math.max(0.1, px(5));
  parts.push(`<g class="walls" stroke-width="${c(wallW)}">`);
  for (const wall of walls) {
    if (!ids.has(wall.room)) continue;
    parts.push(`<line x1="${c(wall.a[0])}" y1="${c(wall.a[1])}" x2="${c(wall.b[0])}" y2="${c(wall.b[1])}"/>`);
  }
  parts.push(`</g>`);

  // Openings and connections.
  const linkById = new Map(links.map((l) => [l.id, l]));
  parts.push(`<g class="openings">`);
  for (const opening of openings) {
    const touches = (opening.rooms || []).some((r) => ids.has(r));
    if (!touches) continue;
    const link = linkById.get(opening.id) || { id: opening.id, kind: opening.kind, rooms: opening.rooms, enabled: true, contact: null };
    parts.push(drawOpening(opening, link, states, wallW, px, layer, o.selectedLink === opening.id));
  }
  for (const link of links) {
    if (openings.some((op) => op.id === link.id)) continue;
    if (![...linkStories(payload, link)].includes(story)) continue;
    const g = linkGeometry(payload, link);
    if (!g) continue;
    const state = linkState(link, states);
    parts.push(
      `<line class="manual ${state}${o.selectedLink === link.id ? " selected" : ""}" x1="${c(g.from[0])}" y1="${c(g.from[1])}" x2="${c(g.to[0])}" y2="${c(g.to[1])}" stroke-width="${c(px(3))}" stroke-dasharray="${c(px(2))} ${c(px(5))}" data-link="${esc(link.id)}"><title>${esc(link.kind)} added by hand</title></line>`,
    );
  }
  parts.push(`</g>`);

  // Recent movement between rooms.
  if (layer === "occupancy" || layer === "automation") {
    const areaToRoom = new Map(Object.entries(membership).map(([room, area]) => [area, room]));
    const now = (o.now ?? Date.now()) / 1000;
    parts.push(`<g class="recent">`);
    for (const step of (payload.recent || []).slice(-6)) {
      const chain = [step.from, ...(step.via || []), step.to].map((a) => rmap.get(areaToRoom.get(a))).filter(Boolean);
      if (chain.length < 2 || !chain.every((r) => ids.has(r.id))) continue;
      const age = Math.max(0, now - Number(step.at));
      const alpha = Math.max(0.25, 1 - age / 900);
      const pts = chain.map((r) => centroid(r.floor));
      // Stop short of the destination centre so the arrowhead does not sit on the room name.
      const [ex, ez] = pts[pts.length - 1];
      const [sx0, sz0] = pts[pts.length - 2];
      const len = Math.hypot(ex - sx0, ez - sz0) || 1;
      const ux = (ex - sx0) / len;
      const uz = (ez - sz0) / len;
      const back = Math.min(len * 0.45, px(26));
      const tip = [ex - ux * back, ez - uz * back];
      const d = [...pts.slice(0, -1), tip].map((p, i) => `${i ? "L" : "M"}${c(p[0])} ${c(p[1])}`).join(" ");
      const h = px(9);
      const head = [tip, [tip[0] - ux * h - uz * h * 0.6, tip[1] - uz * h + ux * h * 0.6], [tip[0] - ux * h + uz * h * 0.6, tip[1] - uz * h - ux * h * 0.6]];
      parts.push(
        `<g opacity="${fmt(alpha, 2)}" data-recent><path d="${d}" stroke-width="${c(px(2.5))}" stroke-dasharray="${c(px(6))} ${c(px(4))}"/><polygon class="arrowhead" points="${head.map((p) => `${c(p[0])},${c(p[1])}`).join(" ")}"/></g>`,
      );
    }
    parts.push(`</g>`);
  }

  // Markers shown on this layer, so labels can step out of their way.
  const r = px(o.review ? 11 : 12);
  const shown = placements.filter((p) => ids.has(p.room) && (o.review || kindOnLayer(entityKind(p.entity_id, states[p.entity_id]), layer, p.entity_id)));

  const groups = clusterMarkers(shown, r * 2.1, o.focus);

  // Selection outline above the walls and washes.
  const sel = onStory.find((room) => room.id === o.selected);
  if (sel) parts.push(`<polygon class="sel-outline" points="${sel.floor.map(([x, z]) => `${c(x)},${c(z)}`).join(" ")}" stroke-width="${c(px(3))}"/>`);

  // Room names and their reading on this layer.
  const fsBase = px(13);
  parts.push(`<g class="labels">`);
  for (const room of onStory) {
    const [cx, cz] = centroid(room.floor);
    const reading = roomLayer(payload, room.id, layer, states, membership);
    const title = room.name || room.label || room.id;
    const xs = room.floor.map((p) => p[0]);
    const roomW = Math.max(...xs) - Math.min(...xs);
    const zs = room.floor.map((p) => p[1]);
    const roomD = Math.max(...zs) - Math.min(...zs);
    const fs = Math.max(px(10), Math.min(fsBase, (roomW * 0.85) / (title.length * 0.6)));
    const inset = wallW * 0.8;
    // A label box (name, optionally the reading) must sit wholly inside the
    // floor, off the walls, and clear of every marker. Where none fits, the
    // room keeps its name in the side list instead of a label under buttons.
    const box = (x, z, withReading) => {
      const half = Math.max(title.length, withReading ? (reading.label || "").length : 0) * fs * 0.31;
      return { x0: x - half, x1: x + half, z0: z - fs * 1.05, z1: z + (withReading && reading.label ? fs * 1.35 : fs * 0.3) };
    };
    const fits = (b) =>
      [[b.x0 - inset, b.z0 - inset], [b.x1 + inset, b.z0 - inset], [b.x0 - inset, b.z1 + inset], [b.x1 + inset, b.z1 + inset]].every(([x, z]) => pointInPolygon(x, z, room.floor)) &&
      !groups.some((g) => g.x > b.x0 - r * 1.15 && g.x < b.x1 + r * 1.15 && g.z > b.z0 - r * 1.15 && g.z < b.z1 + r * 1.15);
    const dz = fs * 2.4 + r;
    const spots = [];
    for (const oz of [0, -dz, dz, -dz * 1.7, dz * 1.7, -roomD / 3, roomD / 3]) for (const ox of [0, -roomW / 4, roomW / 4]) spots.push([cx + ox, cz + oz]);
    let place = null;
    for (const withReading of [true, false]) {
      const hit = spots.find(([x, z]) => fits(box(x, z, withReading)));
      if (hit) {
        place = { x: hit[0], z: hit[1], withReading };
        break;
      }
    }
    if (!place) continue;
    const { x, z } = place;
    const aria = `${title}${reading.label ? `, ${reading.label}` : ""}`;
    parts.push(
      `<g class="room-label" data-room="${esc(room.id)}" role="button" tabindex="0" aria-label="${esc(aria)}" aria-pressed="${o.selected === room.id}">` +
        `<text x="${c(x)}" y="${c(z - fs * 0.15)}" font-size="${c(fs)}" class="name">${esc(title)}</text>` +
        (place.withReading && reading.label ? `<text x="${c(x)}" y="${c(z + fs * 1.05)}" font-size="${c(fs * 0.85)}" class="reading">${esc(reading.label)}</text>` : "") +
        `</g>`,
    );
  }
  parts.push(`</g>`);

  // Device markers. Markers closer than about two discs on screen are drawn
  // as one numbered cluster at their mean spot; the cluster opens a picker so
  // every device stays reachable. Stored coordinates are never changed.
  parts.push(`<g class="markers">`);
  for (const g of groups.filter((x) => x.items.length > 1)) {
    const active = g.items.some((p) => entityActive(p.entity_id, states[p.entity_id]));
    const proposed = g.items.some((p) => p.status === "proposed");
    const names = g.items.map((p) => entityName(states, p.entity_id)).join(", ");
    const label = `${g.items.length} devices: ${names}`;
    const kinds = [...new Set(g.items.map((p) => entityKind(p.entity_id, states[p.entity_id])))];
    const s = (r * 1.15) / 12;
    parts.push(
      `<g class="marker cluster${active ? " on" : ""}${proposed ? " proposed" : ""}" data-cluster="${esc(g.items.map((p) => p.entity_id).join(" "))}" transform="translate(${c(g.x)} ${c(g.z)})" role="button" tabindex="0" aria-haspopup="dialog" aria-label="${esc(label)}">` +
        `<title>${esc(label)}</title>` +
        `<circle class="disc stack" r="${c(r * 1.08)}" transform="translate(${c(r * 0.28)} ${c(-r * 0.28)})" stroke-width="${c(px(1.5))}"/>` +
        `<circle class="disc" r="${c(r * 1.08)}" stroke-width="${c(px(1.5))}"${proposed ? ` stroke-dasharray="${c(px(3))} ${c(px(2))}"` : ""}/>` +
        `<path class="glyph" d="${GLYPHS[kinds[0]] || GLYPHS.sensor}" transform="translate(${c(-r * 0.25)} 0) scale(${c(s)}) translate(-12 -12)" stroke-width="${c(1.9)}"/>` +
        `<circle class="count-bg" cx="${c(r * 0.95)}" cy="${c(r * 0.85)}" r="${c(r * 0.62)}"/>` +
        // Size set inline: a stylesheet font-size would win over the attribute and is in CSS pixels, not plan metres.
        `<text class="cluster-n" x="${c(r * 0.95)}" y="${c(r * 0.85)}" style="font-size:${c(r * 0.85)}px" dy="0.35em">${g.items.length > 99 ? "99+" : g.items.length}</text>` +
        `</g>`,
    );
  }
  for (const p of groups.filter((x) => x.items.length === 1).map((x) => x.items[0])) {
    const st = states[p.entity_id];
    const kind = entityKind(p.entity_id, st);
    const active = entityActive(p.entity_id, st);
    const [x, , z] = p.position;
    const cls = ["marker", `k-${kind}`, active ? "on" : "", p.status === "proposed" ? "proposed" : "", o.focus === p.entity_id ? "focus" : "", st ? "" : "missing"].filter(Boolean).join(" ");
    const label = `${entityName(states, p.entity_id)}${st ? `, ${st.state}` : ", not found"}${p.status === "proposed" ? ", proposed" : ""}`;
    const s = (r * 1.25) / 12;
    parts.push(
      `<g class="${cls}" data-entity="${esc(p.entity_id)}" transform="translate(${c(x)} ${c(z)})" role="button" tabindex="0" aria-label="${esc(label)}">` +
        `<title>${esc(label)}</title>` +
        (active && kind === "light" ? `<circle class="glow" r="${c(r * 2.4)}"/>` : "") +
        `<circle class="disc" r="${c(r)}" stroke-width="${c(px(1.5))}"${p.status === "proposed" ? ` stroke-dasharray="${c(px(3))} ${c(px(2))}"` : ""}/>` +
        `<path class="glyph" d="${GLYPHS[kind] || GLYPHS.sensor}" transform="scale(${c(s)}) translate(-12 -12)" stroke-width="${c(1.9)}"/>` +
        `</g>`,
    );
  }
  parts.push(`</g>`);

  // Scale bar: one metre, bottom left.
  const sx = b.minX + px(14);
  const sz = b.maxZ - px(14);
  parts.push(
    `<g class="scale" aria-hidden="true"><line x1="${c(sx)}" y1="${c(sz)}" x2="${c(sx + 1)}" y2="${c(sz)}" stroke-width="${c(px(2))}"/>` +
      `<line x1="${c(sx)}" y1="${c(sz - px(4))}" x2="${c(sx)}" y2="${c(sz + px(4))}" stroke-width="${c(px(1.5))}"/><line x1="${c(sx + 1)}" y1="${c(sz - px(4))}" x2="${c(sx + 1)}" y2="${c(sz + px(4))}" stroke-width="${c(px(1.5))}"/>` +
      `<text x="${c(sx + 1 + px(6))}" y="${c(sz + px(4))}" font-size="${c(px(11))}">1 m</text></g>`,
  );

  parts.push(`</svg>`);
  return parts.join("");
}

/**
 * Greedy screen-space clustering of markers that would overlap. `radius` is
 * in plan metres (the caller converts from pixels). A focused entity always
 * stays on its own so the device being moved or inspected is visible.
 */
export function clusterMarkers(items, radius, focus = null) {
  const groups = [];
  for (const p of items) {
    const [x, , z] = p.position;
    const g = p.entity_id === focus ? null : groups.find((k) => !k.solo && Math.hypot(k.x - x, k.z - z) < radius);
    if (g) {
      g.items.push(p);
      g.x = g.items.reduce((s, q) => s + q.position[0], 0) / g.items.length;
      g.z = g.items.reduce((s, q) => s + q.position[2], 0) / g.items.length;
    } else groups.push({ x, z, items: [p], solo: p.entity_id === focus });
  }
  return groups;
}

function drawOpening(opening, link, states, wallW, px, layer, selected) {
  const [x, , z] = opening.center;
  const [nx, , nz] = opening.normal || [0, 0, 1];
  const len = Math.hypot(nx, nz) || 1;
  const n = [nx / len, nz / len];
  const t = [-n[1], n[0]]; // along the wall
  const w = Number(opening.width) || 0.8;
  const a = [x - (t[0] * w) / 2, z - (t[1] * w) / 2];
  const e = [x + (t[0] * w) / 2, z + (t[1] * w) / 2];
  const state = linkState(link, states);
  const showState = layer === "openings" || selected;
  const cls = `opening k-${esc(opening.kind)}${showState ? ` s-${state}` : ""}${selected ? " selected" : ""}`;
  const out = [`<g class="${cls}" data-link="${esc(link.id)}"><title>${esc(opening.kind)} · ${esc(state)}</title>`];
  // Cut the wall where the opening is.
  out.push(`<line class="cut" x1="${c(a[0])}" y1="${c(a[1])}" x2="${c(e[0])}" y2="${c(e[1])}" stroke-width="${c(wallW * 1.08)}"/>`);
  if (opening.kind === "door") {
    // Leaf drawn open toward the normal side; closed doors draw the leaf in the wall line.
    const closed = showState && state === "closed";
    const tip = closed ? e : [a[0] + n[0] * w, a[1] + n[1] * w];
    out.push(`<line class="leaf" x1="${c(a[0])}" y1="${c(a[1])}" x2="${c(tip[0])}" y2="${c(tip[1])}" stroke-width="${c(px(2))}"/>`);
    if (!closed) {
      // Arc from the closed position (along t) to the open leaf (along n), centred on the hinge.
      const sweep = t[0] * n[1] - t[1] * n[0] > 0 ? 1 : 0;
      out.push(`<path class="swing" d="M${c(e[0])} ${c(e[1])} A${c(w)} ${c(w)} 0 0 ${sweep} ${c(tip[0])} ${c(tip[1])}" stroke-width="${c(px(1))}"/>`);
    }
  } else if (opening.kind === "window") {
    const off = wallW / 3;
    for (const k of [-1, 1]) {
      out.push(
        `<line class="glass" x1="${c(a[0] + n[0] * off * k)}" y1="${c(a[1] + n[1] * off * k)}" x2="${c(e[0] + n[0] * off * k)}" y2="${c(e[1] + n[1] * off * k)}" stroke-width="${c(px(1.2))}"/>`,
      );
    }
  } else if (opening.kind === "stairs") {
    const d = Math.max(0.6, w);
    const corner = [a[0] - n[0] * d * 0.5, a[1] - n[1] * d * 0.5];
    const pts = [corner, [corner[0] + t[0] * w, corner[1] + t[1] * w], [corner[0] + t[0] * w + n[0] * d, corner[1] + t[1] * w + n[1] * d], [corner[0] + n[0] * d, corner[1] + n[1] * d]];
    out.push(`<polygon class="stair" points="${pts.map((p) => `${c(p[0])},${c(p[1])}`).join(" ")}" stroke-width="${c(px(1))}"/>`);
    for (let i = 1; i < 5; i++) {
      const k = (d * i) / 5;
      out.push(`<line class="tread" x1="${c(corner[0] + n[0] * k)}" y1="${c(corner[1] + n[1] * k)}" x2="${c(corner[0] + t[0] * w + n[0] * k)}" y2="${c(corner[1] + t[1] * w + n[1] * k)}" stroke-width="${c(px(1))}"/>`);
    }
  } else {
    // Open passage: jamb ticks only.
    for (const p of [a, e]) {
      out.push(`<line class="jamb" x1="${c(p[0] - n[0] * wallW)}" y1="${c(p[1] - n[1] * wallW)}" x2="${c(p[0] + n[0] * wallW)}" y2="${c(p[1] + n[1] * wallW)}" stroke-width="${c(px(1.5))}"/>`);
    }
  }
  if (showState) {
    out.push(`<circle class="state-dot" cx="${c(x)}" cy="${c(z)}" r="${c(px(5))}"/>`);
  }
  // Generous invisible hit target for touch.
  out.push(`<circle class="hit" cx="${c(x)}" cy="${c(z)}" r="${c(Math.max(w / 2, px(16)))}"/>`);
  out.push(`</g>`);
  return out.join("");
}
