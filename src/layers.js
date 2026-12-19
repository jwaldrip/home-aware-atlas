// What each plan layer says about a room, computed from live hass states.
// Pure: payload + states in, plain objects out.

import { domainOf, flattenEntities, isUnavailable, fmt, num as toNum } from "./util.js";
import { linkState } from "./model.js";

export const LAYERS = [
  { id: "lights", label: "Lights" },
  { id: "climate", label: "Climate" },
  { id: "air", label: "Air" },
  { id: "occupancy", label: "Occupancy" },
  { id: "openings", label: "Openings" },
  { id: "automation", label: "Automation" },
];

/** Home Aware room info for a scanned room, through the approved membership. */
export function roomInfo(payload, roomId, membership = payload?.membership) {
  const area = membership?.[roomId] || null;
  const info = area ? payload?.rooms?.[area] || null : null;
  return { area, info };
}

/** Every entity the card reads for a room, deduplicated, in a stable order. */
export function roomEntities(payload, roomId, membership) {
  const { info } = roomInfo(payload, roomId, membership);
  const ids = [];
  const add = (id) => {
    if (typeof id === "string" && id.includes(".") && !ids.includes(id)) ids.push(id);
  };
  if (info) {
    add(info.occupancy);
    flattenEntities(info.controls).forEach(add);
    flattenEntities(info.decisions).forEach(add);
    flattenEntities(info.measurements).forEach(add);
    flattenEntities(info.devices).forEach(add);
    add(info.resume);
  }
  for (const p of payload?.placements || []) if (p.room === roomId) add(p.entity_id);
  return ids;
}

/** Marker kind for an entity, used for glyphs and layer filtering. */
export function entityKind(entityId, st) {
  const domain = domainOf(entityId);
  const dc = st?.attributes?.device_class;
  if (domain === "light") return "light";
  if (domain === "climate" || domain === "water_heater") return "climate";
  if (domain === "fan" || domain === "humidifier") return "air";
  if (domain === "cover") return "opening";
  if (domain === "binary_sensor") {
    if (["door", "window", "opening", "garage_door"].includes(dc)) return "opening";
    if (["occupancy", "motion", "presence"].includes(dc)) return "occupancy";
    return "sensor";
  }
  if (domain === "sensor") {
    if (["pm25", "pm10", "carbon_dioxide", "volatile_organic_compounds", "volatile_organic_compounds_parts", "aqi"].includes(dc)) return "air";
    if (["temperature", "humidity"].includes(dc)) return "climate";
    if (dc === "illuminance") return "light";
    return "sensor";
  }
  if (domain === "switch" || domain === "input_boolean") return "switch";
  return "sensor";
}

const LAYER_KINDS = {
  lights: ["light", "switch"],
  climate: ["climate", "air"],
  air: ["air"],
  occupancy: ["occupancy"],
  openings: ["opening"],
  automation: ["light", "climate", "air", "opening", "switch"],
};

/** Devices Home Aware acts on. The automation layer shows these and leaves the sensors to their own layers. */
const ACTUATORS = ["light", "climate", "fan", "cover", "humidifier", "switch", "water_heater"];

export function kindOnLayer(kind, layer, entityId) {
  if (layer === "automation" && entityId) return ACTUATORS.includes(domainOf(entityId));
  return (LAYER_KINDS[layer] || LAYER_KINDS.automation).includes(kind);
}

/** Whether an entity reads as "doing something" right now. */
export function entityActive(entityId, st) {
  if (isUnavailable(st)) return false;
  const domain = domainOf(entityId);
  if (domain === "climate") return st.attributes?.hvac_action ? !["idle", "off"].includes(st.attributes.hvac_action) : st.state !== "off";
  if (domain === "sensor") return true;
  return ["on", "open", "opening", "heat", "cool", "heat_cool", "auto", "home", "playing"].includes(st.state);
}

function num(states, id) {
  const st = states?.[id];
  if (isUnavailable(st)) return null;
  return toNum(st.state);
}

function unit(states, id, fallback = "") {
  return states?.[id]?.attributes?.unit_of_measurement || fallback;
}

/** Room-level light group entities first (lights[]), physical bulbs as a fallback. */
export function roomLights(payload, roomId, membership) {
  const { info } = roomInfo(payload, roomId, membership);
  const d = info?.devices || {};
  const list = [];
  const add = (v) => (Array.isArray(v) ? v : [v]).forEach((id) => typeof id === "string" && id.startsWith("light.") && !list.includes(id) && list.push(id));
  add(d.lights || []);
  if (list.length === 0) add(d.bulbs || []);
  if (list.length === 0) {
    for (const p of payload?.placements || []) if (p.room === roomId && p.entity_id.startsWith("light.")) add(p.entity_id);
  }
  return list;
}

export function roomTemperature(payload, roomId, states, membership) {
  const { info } = roomInfo(payload, roomId, membership);
  const m = info?.measurements || {};
  if (m.temperature) {
    const v = num(states, m.temperature);
    if (v !== null) return { value: v, unit: unit(states, m.temperature, "°") };
  }
  const thermostat = info?.devices?.thermostat;
  const tid = Array.isArray(thermostat) ? thermostat[0] : thermostat;
  const t = tid ? states?.[tid]?.attributes?.current_temperature : undefined;
  if (toNum(t) !== null) return { value: toNum(t), unit: states?.[tid]?.attributes?.temperature_unit || "°" };
  return null;
}

/** Diverging temperature colour, cool blue through to warm red, in both °C and °F. */
export function temperatureColor(value, unitLabel) {
  const c = /F/.test(unitLabel || "") ? ((value - 32) * 5) / 9 : value;
  const t = Math.min(1, Math.max(0, (c - 16) / 12));
  const stops = [
    [0, [70, 120, 210]],
    [0.45, [150, 175, 170]],
    [0.6, [214, 180, 110]],
    [1, [205, 80, 52]],
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, a] = stops[i - 1];
      const [t1, b] = stops[i];
      const k = (t - t0) / (t1 - t0);
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(",")})`;
    }
  }
  return "rgb(205,80,52)";
}

function airBand(kind, v) {
  if (kind === "pm25") return v < 12 ? "good" : v < 35 ? "fair" : "poor";
  if (kind === "co2") return v < 800 ? "good" : v < 1200 ? "fair" : "poor";
  return "good";
}

const BAND_COLOR = { good: "rgb(96,160,120)", fair: "rgb(214,170,70)", poor: "rgb(200,82,60)" };

/**
 * One room's reading on one layer: a fill colour and strength for the floor,
 * a short label under the room name and a longer detail line for the panel.
 */
export function roomLayer(payload, roomId, layer, states, membership = payload?.membership) {
  const { area, info } = roomInfo(payload, roomId, membership);
  if (!area) return { fill: null, strength: 0, label: "Not mapped", detail: "This scanned room is not mapped to an area yet." };
  if (layer === "openings") return openingsReading(payload, roomId, states);
  if (!info) {
    // An area without a Home Aware room: show its placed lights, nothing Home Aware would decide.
    if (layer === "lights") return lightsReading(payload, roomId, states, membership, {});
    return { fill: null, strength: 0, label: "", detail: "This area has no Home Aware room, so only its devices are shown." };
  }
  const m = info.measurements || {};

  if (layer === "lights") return lightsReading(payload, roomId, states, membership, m);

  if (layer === "climate") {
    const t = roomTemperature(payload, roomId, states, membership);
    const h = m.humidity ? num(states, m.humidity) : null;
    if (!t) return { fill: null, strength: 0, label: "No reading", detail: "No temperature sensor or thermostat reading." };
    return {
      fill: temperatureColor(t.value, t.unit),
      strength: 0.42,
      label: `${fmt(t.value)}${t.unit}`,
      detail: `${fmt(t.value)}${t.unit}${h !== null ? ` · ${fmt(h, 0)}% humidity` : ""}`,
    };
  }

  if (layer === "air") {
    const readings = [];
    let worst = null;
    const order = { good: 0, fair: 1, poor: 2 };
    const keys = [m.pm25 ? ["pm25", "PM2.5"] : ["airspace_pm25", "PM2.5"], ["co2", "CO₂"], ["voc", "VOC"]];
    for (const [key, label] of keys) {
      if (!m[key]) continue;
      const v = num(states, m[key]);
      if (v === null) continue;
      // VOC units differ between sensors, so a VOC number alone never claims "good".
      const band = key === "voc" ? null : airBand(key === "airspace_pm25" ? "pm25" : key, v);
      if (band && (!worst || order[band] > order[worst])) worst = band;
      readings.push(`${label} ${fmt(v, 0)}${unit(states, m[key]) ? ` ${unit(states, m[key])}` : ""}`);
    }
    // Home Aware's ventilation reasons are authoritative, even when it is keeping windows shut.
    const vent = m.ventilation ? states?.[m.ventilation] : null;
    const reasons = Array.isArray(vent?.attributes?.reasons) ? vent.attributes.reasons : [];
    const flagged = [["voc_high", "VOC high"], ["co2_high", "CO₂ high"]].filter(([r]) => reasons.includes(r));
    if (flagged.length) {
      worst = "poor";
      readings.unshift(...flagged.map(([, label]) => label));
    }
    const suggestion = suggestionText(states, m.air_suggestion);
    if (!readings.length) return { fill: null, strength: 0, label: "No reading", detail: suggestion || "No air quality sensors." };
    return {
      fill: worst ? BAND_COLOR[worst] : null,
      strength: !worst ? 0 : worst === "good" ? 0.22 : 0.4,
      label: readings[0],
      detail: `${readings.join(" · ")}${suggestion ? ` · ${suggestion}` : ""}`,
    };
  }

  if (layer === "occupancy") {
    const st = info.occupancy ? states?.[info.occupancy] : null;
    const sleeping = info.sleeping === true;
    if (!info.occupancy) return { fill: null, strength: 0, label: "No sensor", detail: "No occupancy sensor configured." };
    if (isUnavailable(st)) return { fill: null, strength: 0, label: "Unknown", detail: "Occupancy is unavailable." };
    const occupied = st.state === "on";
    return {
      fill: sleeping ? "rgb(120,110,190)" : occupied ? "rgb(70,150,140)" : null,
      strength: sleeping || occupied ? 0.38 : 0,
      label: sleeping ? "Sleeping" : occupied ? "Occupied" : "Empty",
      detail: sleeping ? "Night mode: lights stay low." : occupied ? "Someone is here." : "Nobody detected.",
    };
  }

  if (layer === "automation") {
    const decisions = Object.entries(info.decisions || {});
    const controls = Object.values(info.controls || {});
    const enabled = controls.filter((id) => states?.[id]?.state === "on").length;
    const first = decisions.map(([, id]) => states?.[id]).find((st) => st && !isUnavailable(st));
    return {
      fill: enabled ? "rgb(120,140,200)" : null,
      strength: enabled ? 0.18 + 0.32 * (enabled / Math.max(1, controls.length)) : 0,
      label: controls.length ? `${enabled} of ${controls.length} on` : "Preview",
      detail: first ? String(first.attributes?.reason || first.state) : "No decisions yet.",
    };
  }

  return { fill: null, strength: 0, label: "", detail: "" };
}

/** How a room connects right now: open, closed, unknown and ignored connections. */
function openingsReading(payload, roomId, states) {
  const counts = { open: 0, closed: 0, unknown: 0, disabled: 0 };
  for (const l of payload?.links || []) if ((l.rooms || []).includes(roomId) && l.kind !== "window") counts[linkState(l, states)]++;
  const parts = [];
  if (counts.open) parts.push(`${counts.open} open`);
  if (counts.closed) parts.push(`${counts.closed} shut`);
  if (counts.unknown) parts.push(`${counts.unknown} unknown`);
  const label = parts.join(" · ") || "No doorways";
  return {
    fill: null,
    strength: 0,
    label,
    detail: `${label}${counts.disabled ? ` · ${counts.disabled} ignored` : ""}. A door with no sensor counts as unknown and keeps rooms apart.`,
  };
}

function lightsReading(payload, roomId, states, membership, m) {
  const lights = roomLights(payload, roomId, membership);
  const on = lights.filter((id) => states?.[id]?.state === "on");
  let level = 0;
  for (const id of on) {
    const b = toNum(states[id].attributes?.brightness);
    level = Math.max(level, b !== null ? b / 255 : 1);
  }
  const suggestion = suggestionText(states, m.lighting_suggestion);
  const label = lights.length === 0 ? "No lights" : on.length === 0 ? "Off" : `${Math.round(level * 100)}%`;
  return {
    fill: on.length ? "rgb(255,190,92)" : null,
    strength: on.length ? 0.2 + level * 0.5 : 0,
    label,
    detail: lights.length ? `${on.length} of ${lights.length} on${suggestion ? ` · ${suggestion}` : ""}` : "No lights configured.",
  };
}

/**
 * Suggestion sensors report a count as their state and the details in
 * attributes.suggestions[] ({setting, current, target}). Zero says nothing.
 */
export function suggestions(states, id) {
  const st = id ? states?.[id] : null;
  if (isUnavailable(st)) return [];
  const list = Array.isArray(st.attributes?.suggestions) ? st.attributes.suggestions : [];
  return list.filter((s) => s && s.setting);
}

export function suggestionText(states, id) {
  const st = id ? states?.[id] : null;
  if (isUnavailable(st)) return "";
  const count = toNum(st.state);
  const list = suggestions(states, id);
  const n = count ?? list.length;
  if (!n) return "";
  return n === 1 && list[0] ? `suggests ${describeSuggestion(list[0])}` : `${n} suggestions`;
}

export function describeSuggestion(s) {
  const setting = String(s.setting).replace(/_/g, " ");
  const has = (v) => v !== null && v !== undefined && v !== "";
  if (has(s.current) && has(s.target)) return `${setting} from ${s.current} to ${s.target}`;
  if (has(s.target)) return `${setting} to ${s.target}`;
  return setting;
}

/** Pretty label for a Home Aware scope key such as "lighting" or "air_purifier". */
export function scopeLabel(scope) {
  const s = String(scope || "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
