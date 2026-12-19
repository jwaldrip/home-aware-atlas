// Small pure helpers shared by the Atlas card. No DOM access here, so the
// modules that build markup stay testable under node --test.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape any value for use in HTML or SVG text and attribute positions. */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Round to a fixed number of decimals and drop trailing zeros. */
export function fmt(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return String(Number(n.toFixed(digits)));
}

/** A coordinate for SVG output: two decimals is centimetre precision. */
export function c(value) {
  return fmt(value, 3);
}

/** A finite number, or null. null, undefined and "" stay null instead of becoming 0. */
export function num(value) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function domainOf(entityId) {
  const i = String(entityId || "").indexOf(".");
  return i > 0 ? entityId.slice(0, i) : "";
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** Flatten a devices map ({field: id | id[]}) into unique entity ids. */
export function flattenEntities(map) {
  const out = [];
  for (const value of Object.values(map || {})) {
    for (const id of Array.isArray(value) ? value : [value]) {
      if (typeof id === "string" && id.includes(".") && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** Friendly name of an entity from live state, falling back to its object id. */
export function entityName(states, entityId) {
  const st = states?.[entityId];
  const name = st?.attributes?.friendly_name;
  if (name) return String(name);
  const object = String(entityId || "").split(".")[1] || String(entityId || "");
  return object.replace(/_/g, " ");
}

/**
 * Entities Home Assistant assigns to an area, directly or through their
 * device, for areas that have no Home Aware room. Hidden, config and
 * diagnostic entities are left out.
 */
export function areaEntities(hass, areaId) {
  if (!areaId || !hass?.entities) return [];
  const out = [];
  for (const [id, e] of Object.entries(hass.entities)) {
    if (!e || e.hidden || e.entity_category) continue;
    const area = e.area_id || (e.device_id ? hass.devices?.[e.device_id]?.area_id : null);
    if (area === areaId && hass.states?.[id]) out.push(id);
  }
  return out.sort();
}

export function isUnavailable(st) {
  return !st || st.state === "unavailable" || st.state === "unknown";
}

/** Short relative time for an epoch-seconds value, measured against `now` (ms). */
export function ago(epochSeconds, now = Date.now()) {
  const s = Math.max(0, Math.round(now / 1000 - Number(epochSeconds)));
  if (!Number.isFinite(s)) return "";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}
