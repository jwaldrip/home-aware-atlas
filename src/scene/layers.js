// Maps live Home Assistant state onto scene markers, room tints and light sources for a layer.
// Pure: no DOM, no WebGL.

export const LAYERS = ['lights', 'climate', 'air', 'occupancy', 'openings', 'automation'];

const AIR_CLASSES = new Set([
  'carbon_dioxide', 'carbon_monoxide', 'pm1', 'pm10', 'pm25', 'aqi',
  'volatile_organic_compounds', 'volatile_organic_compounds_parts', 'nitrogen_dioxide', 'ozone',
]);
const OCCUPANCY_CLASSES = new Set(['occupancy', 'motion', 'presence']);
const OPENING_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);
const UNKNOWN = new Set(['unknown', 'unavailable', undefined, null, '']);

const domainOf = (id) => String(id).split('.', 1)[0];

/** Which layer an entity belongs to, or null. */
export function layerOf(entityId, stateObj) {
  const domain = domainOf(entityId);
  const dc = stateObj?.attributes?.device_class;
  switch (domain) {
    case 'light': return 'lights';
    case 'climate': case 'water_heater': return 'climate';
    case 'fan': case 'air_quality': return 'air';
    case 'cover': return 'openings';
    case 'automation': case 'switch': case 'input_boolean': case 'select': case 'input_select': return 'automation';
    case 'person': return 'occupancy';
    case 'sensor':
      if (dc === 'temperature' || dc === 'humidity') return 'climate';
      if (AIR_CLASSES.has(dc)) return 'air';
      return null;
    case 'binary_sensor':
      if (OCCUPANCY_CLASSES.has(dc)) return 'occupancy';
      if (OPENING_CLASSES.has(dc)) return 'openings';
      return null;
    default: return null;
  }
}

function nameOf(entityId, stateObj) {
  return stateObj?.attributes?.friendly_name || entityId;
}

function fmtNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
}

/**
 * Tone and text for one entity. tone is one of:
 * on, off, heat, cool, open, closed, occupied, clear, reading, unknown.
 * level (0..1) is set for dimmable lights that are on.
 */
export function describe(entityId, stateObj) {
  const domain = domainOf(entityId);
  const state = stateObj?.state;
  const attrs = stateObj?.attributes ?? {};
  const name = nameOf(entityId, stateObj);
  if (UNKNOWN.has(state)) return { tone: 'unknown', name, status: state ? 'Unavailable' : 'No state', value: null, level: 0 };
  if (domain === 'light') {
    if (state === 'on') {
      const b = Number(attrs.brightness);
      const level = Number.isFinite(b) ? Math.max(0.05, Math.min(1, b / 255)) : 1;
      return { tone: 'on', name, status: Number.isFinite(b) ? `On, ${Math.round(level * 100)}%` : 'On', value: null, level };
    }
    return { tone: 'off', name, status: 'Off', value: null, level: 0 };
  }
  if (domain === 'climate' || domain === 'water_heater') {
    const action = attrs.hvac_action;
    const current = attrs.current_temperature;
    const unit = attrs.temperature_unit ?? '°';
    const value = current != null ? `${fmtNumber(current)}°` : null;
    const tone = action === 'heating' ? 'heat' : action === 'cooling' ? 'cool' : state === 'off' ? 'off' : 'reading';
    const statusWord = action ? action.charAt(0).toUpperCase() + action.slice(1) : state.charAt(0).toUpperCase() + state.slice(1);
    return { tone, name, status: current != null ? `${statusWord}, ${fmtNumber(current)} ${unit}`.trim() : statusWord, value, level: 0 };
  }
  if (domain === 'sensor') {
    const unit = attrs.unit_of_measurement ?? '';
    const value = attrs.device_class === 'temperature' ? `${fmtNumber(state)}°` : `${fmtNumber(state)}${unit === '%' ? '%' : ''}`;
    return { tone: 'reading', name, status: `${fmtNumber(state)} ${unit}`.trim(), value, level: 0 };
  }
  if (domain === 'binary_sensor') {
    const dc = attrs.device_class;
    if (OPENING_CLASSES.has(dc)) return { tone: state === 'on' ? 'open' : 'closed', name, status: state === 'on' ? 'Open' : 'Closed', value: null, level: 0 };
    if (OCCUPANCY_CLASSES.has(dc)) return { tone: state === 'on' ? 'occupied' : 'clear', name, status: state === 'on' ? 'Detected' : 'Clear', value: null, level: 0 };
    return { tone: state === 'on' ? 'on' : 'off', name, status: state === 'on' ? 'On' : 'Off', value: null, level: 0 };
  }
  if (domain === 'cover') {
    const open = state === 'open' || state === 'opening';
    return { tone: open ? 'open' : 'closed', name, status: state.charAt(0).toUpperCase() + state.slice(1), value: null, level: 0 };
  }
  if (domain === 'person') {
    return { tone: state === 'home' ? 'occupied' : 'clear', name, status: state === 'home' ? 'Home' : 'Away', value: null, level: 0 };
  }
  const on = state === 'on';
  return { tone: on ? 'on' : state === 'off' ? 'off' : 'reading', name, status: state.charAt(0).toUpperCase() + state.slice(1), value: null, level: 0 };
}

function roomEntities(atlas, layout) {
  // area_id -> roomID for the visible story.
  const areaToRoom = new Map();
  for (const room of layout.rooms) if (room.area) areaToRoom.set(room.area, room.id);
  const byRoom = new Map(layout.rooms.map((r) => [r.id, new Set()]));
  for (const p of atlas?.placements ?? []) byRoom.get(p.room)?.add(p.entity_id);
  for (const [area, info] of Object.entries(atlas?.rooms ?? {})) {
    const roomId = areaToRoom.get(area);
    if (!roomId) continue;
    const set = byRoom.get(roomId);
    for (const v of Object.values(info?.devices ?? {})) for (const id of [].concat(v)) if (id) set.add(id);
    if (info?.occupancy) set.add(info.occupancy);
  }
  return { byRoom, areaToRoom };
}

const ringOffset = (k, radius = 0.38) => (k === 0 ? [0, 0] : [Math.cos(k * 2.0944 + 0.5) * radius * Math.ceil(k / 3), Math.sin(k * 2.0944 + 0.5) * radius * Math.ceil(k / 3)]);

/**
 * Markers for a layer: [{key, entity, position, room, glyph, tone, name, status, value, level, proposed}]
 * entity is null for passages without a contact sensor.
 */
export function markersFor(layer, atlas, layout, states = {}) {
  const out = [];
  if (!layout.rooms.length) return out;
  const visible = layout.roomById;
  const seen = new Set();

  if (layer === 'openings') {
    for (const link of layout.links) {
      const stateObj = link.contact ? states[link.contact] : null;
      let d;
      if (!link.enabled) d = { tone: 'disabled', name: 'Connection', status: 'Ignored', value: null, level: 0 };
      else if (link.contact) d = describe(link.contact, stateObj);
      else if (link.kind === 'door' || link.kind === 'window') d = { tone: 'unknown', name: 'Door', status: 'No contact sensor', value: null, level: 0 };
      else d = { tone: 'passage', name: link.kind === 'stairs' ? 'Stairs' : 'Open passage', status: 'Always open', value: null, level: 0 };
      if (!link.contact) d.name = `${kindName(link.kind)} ${roomPair(link, layout)}`.trim();
      out.push({ key: `link:${link.id}`, entity: link.contact, link: link.id, position: link.position, room: link.rooms[0], glyph: link.kind === 'window' ? 'window' : link.kind === 'stairs' ? 'stairs' : 'door', proposed: false, ...d });
      if (link.contact) seen.add(link.contact);
    }
  }

  const perRoomCount = new Map();
  for (const p of atlas?.placements ?? []) {
    if (!visible.has(p.room) || seen.has(p.entity_id)) continue;
    const stateObj = states[p.entity_id];
    if (layerOf(p.entity_id, stateObj) !== layer) continue;
    seen.add(p.entity_id);
    out.push({ key: p.entity_id, entity: p.entity_id, position: p.position.map(Number), room: p.room, glyph: glyphFor(p.entity_id, stateObj), proposed: p.status !== 'confirmed', ...describe(p.entity_id, stateObj) });
  }

  // Room-level entities without a physical placement sit near the room center.
  const { areaToRoom } = roomEntities(atlas, layout);
  for (const [area, info] of Object.entries(atlas?.rooms ?? {})) {
    const roomId = areaToRoom.get(area);
    if (!roomId) continue;
    const room = visible.get(roomId);
    const ids = [];
    if (layer === 'occupancy' && info?.occupancy) ids.push(info.occupancy);
    if (layer === 'automation') ids.push(...Object.values(info?.decisions ?? {}), ...Object.values(info?.controls ?? {}));
    for (const id of ids) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const k = perRoomCount.get(roomId) ?? 0;
      perRoomCount.set(roomId, k + 1);
      const [ox, oz] = ringOffset(k);
      const stateObj = states[id];
      out.push({ key: id, entity: id, position: [room.center[0] + ox, room.elevation + 1.2, room.center[2] + oz], room: roomId, glyph: layer === 'automation' ? 'automation' : glyphFor(id, stateObj), proposed: false, ...describe(id, stateObj) });
    }
  }
  return out;
}

function kindName(kind) {
  return kind === 'stairs' ? 'Stairs' : kind === 'window' ? 'Window' : kind === 'door' ? 'Door' : 'Opening';
}

function roomPair(link, layout) {
  const names = link.rooms.map((id) => (id === 'outside' ? 'outside' : layout.allRooms?.get(id)?.name ?? id));
  return names.length === 2 ? `between ${names[0]} and ${names[1]}` : '';
}

export function glyphFor(entityId, stateObj) {
  const domain = domainOf(entityId);
  const dc = stateObj?.attributes?.device_class;
  if (domain === 'light') return 'light';
  if (domain === 'climate' || domain === 'water_heater') return 'climate';
  if (domain === 'fan') return 'fan';
  if (domain === 'sensor' && dc === 'temperature') return 'temperature';
  if (domain === 'sensor' && dc === 'humidity') return 'humidity';
  if (domain === 'sensor' || domain === 'air_quality') return 'air';
  if (domain === 'person') return 'person';
  if (domain === 'binary_sensor' && OCCUPANCY_CLASSES.has(dc)) return 'motion';
  if (domain === 'binary_sensor' && dc === 'window') return 'window';
  if (domain === 'binary_sensor' || domain === 'cover') return 'door';
  return 'automation';
}

/** Room tints: Map roomID -> {tone, strength 0..1}. */
export function roomTints(layer, atlas, layout, states = {}) {
  const tints = new Map();
  const { byRoom } = roomEntities(atlas, layout);
  for (const [roomId, ids] of byRoom) {
    let tone = null, strength = 0;
    for (const id of ids) {
      const s = states[id];
      if (layerOf(id, s) !== layer) continue;
      const d = describe(id, s);
      if (layer === 'lights' && d.tone === 'on') { tone = 'on'; strength = Math.max(strength, d.level); }
      else if (layer === 'climate' && (d.tone === 'heat' || d.tone === 'cool')) { tone = d.tone; strength = 1; }
      else if (layer === 'air' && domainOf(id) === 'fan' && d.tone === 'on') { tone = 'on'; strength = 1; }
      else if (layer === 'occupancy' && d.tone === 'occupied') { tone = 'occupied'; strength = 1; }
    }
    if (tone) tints.set(roomId, { tone, strength });
  }
  return tints;
}

/** Up to max lit lights, brightest first: [{entity, position, level}]. */
export function litLights(atlas, layout, states = {}, max = 6) {
  const lights = [];
  for (const p of atlas?.placements ?? []) {
    if (!layout.roomById.has(p.room) || domainOf(p.entity_id) !== 'light') continue;
    const d = describe(p.entity_id, states[p.entity_id]);
    if (d.tone === 'on') lights.push({ entity: p.entity_id, position: p.position.map(Number), level: d.level });
  }
  lights.sort((a, b) => b.level - a.level);
  return lights.slice(0, max);
}
