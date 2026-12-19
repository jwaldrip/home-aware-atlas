// A stand-in Home Assistant for the public demo. It answers the card's real
// /api/home_aware/atlas requests from memory, keeps invented entity states,
// and plays a small piece of Home Aware so the lighting hold can be tried.
// No network, no storage, no real data.

import { MODEL, HA_ROOMS, AREAS, SAVED, ZONES, ENTITY_REGISTRY, DEVICE_REGISTRY, initialStates } from "./data.js";
import { buildSplat } from "./splat.js";

const BASE = "/api/home_aware/atlas";
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A real, stored (uncompressed) ZIP: the same structure the converter writes. */
export function zipStored(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, n.length, true);
    parts.push(new Uint8Array(local.buffer), n, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, n.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cenSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The demo house as a genuine plan-only .haatlas (no scene, so it stays small). */
export function demoArchiveBytes() {
  const atlas = { ...MODEL, splat: null };
  return zipStored([["atlas.json", new TextEncoder().encode(JSON.stringify(atlas))]]);
}

function centroid(floor) {
  const n = floor.length;
  return [floor.reduce((s, p) => s + p[0], 0) / n, floor.reduce((s, p) => s + p[1], 0) / n];
}

export function createDemo(card, { start = "saved", dark = false, admin = true, onChange, splatSource } = {}) {
  let states = initialStates();
  const atlas = {
    revision: 0,
    model: null,
    membership: {},
    placements: [],
    links: [],
    north_deg: 0,
    north_confirmed: false,
    active: false,
  };
  let splat = null;
  let held = false;
  let denied = false;
  let recentNote = null;
  const calls = [];
  const subscribers = new Set();
  const timers = new Set();

  function linksFromModel(contacts = {}) {
    return MODEL.layout.openings.map((o) => ({ id: o.id, rooms: [...o.rooms], kind: o.kind, enabled: true, contact: contacts[o.id] || null }));
  }

  if (start === "saved") {
    Object.assign(atlas, {
      revision: 3,
      model: MODEL,
      membership: { ...SAVED.membership },
      placements: SAVED.placements.map((p) => ({ ...p })),
      links: linksFromModel(SAVED.contacts),
      north_deg: 32,
      north_confirmed: true,
      active: false,
    });
  }

  const payload = () => {
    const now = Date.now() / 1000;
    return JSON.parse(
      JSON.stringify({
        revision: atlas.revision,
        model: atlas.model,
        membership: atlas.membership,
        placements: [...atlas.placements].sort((a, b) => a.entity_id.localeCompare(b.entity_id)),
        links: atlas.links,
        north_deg: atlas.north_deg,
        north_confirmed: atlas.north_confirmed,
        active: atlas.active,
        rooms: HA_ROOMS,
        zones: ZONES,
        recent: atlas.model
          ? [
              { from: "kitchen", to: "hallway", via: [], at: now - 240 },
              { from: "hallway", to: "living_room", via: [], at: now - 75 },
              ...(recentNote ? [recentNote] : []),
            ]
          : [],
        splat_url: atlas.model ? `${BASE}/scene.splat?rev=${atlas.revision}` : null,
      }),
    );
  };

  function proposals(membership) {
    const out = [];
    const used = new Set();
    for (const [roomId, area] of Object.entries(membership)) {
      const room = MODEL.layout.rooms.find((r) => r.id === roomId);
      const info = HA_ROOMS[area];
      if (!room || !info) continue;
      const ids = [];
      for (const v of Object.values(info.devices)) (Array.isArray(v) ? v : [v]).forEach((id) => ids.push(id));
      ids.push(info.occupancy);
      for (const id of ids) {
        if (used.has(id) || id === `light.${area}`) continue;
        used.add(id);
        const known = SAVED.placements.find((p) => p.entity_id === id && p.room === roomId);
        const [cx, cz] = centroid(room.floor);
        const position = known ? known.position : [cx + (out.length % 3) * 0.3 - 0.3, room.elevation + (id.startsWith("light.") ? room.height - 0.05 : 1.2), cz];
        out.push({ entity_id: id, room: roomId, position, anchor: known?.anchor || null, status: "proposed", source: known ? "camera" : "rule" });
      }
    }
    return out.sort((a, b) => a.entity_id.localeCompare(b.entity_id));
  }

  function bump() {
    atlas.revision += 1;
    for (const cb of subscribers) setTimeout(() => cb({ event_type: "home_aware_atlas_changed", data: { revision: atlas.revision } }), 0);
  }

  async function fetchWithAuth(path, init = {}) {
    const url = new URL(path, "https://demo.invalid");
    const method = (init.method || "GET").toUpperCase();
    const rev = url.searchParams.has("rev") ? Number(url.searchParams.get("rev")) : null;
    calls.push({ method, path: url.pathname + url.search, body: typeof init.body === "string" ? JSON.parse(init.body) : null });
    await new Promise((r) => setTimeout(r, 120));
    if (denied) return json(403, { error: "Administrator access required." });
    if (url.pathname === `${BASE}/scene.splat`) {
      if (!atlas.model || rev !== atlas.revision) return json(409, { error: "Stale scene revision." });
      splat = splat || (splatSource ? await splatSource() : buildSplat(MODEL.layout));
      return new Response(splat.slice(0), { status: 200, headers: { "Content-Type": "application/octet-stream" } });
    }
    if (url.pathname === `${BASE}/propose` && method === "POST") {
      const body = JSON.parse(init.body);
      if (body.revision !== atlas.revision) return json(409, { error: "Stale revision." });
      return json(200, { placements: proposals(body.membership || {}) });
    }
    if (url.pathname !== BASE) return json(404, { error: "Not found." });
    if (method === "GET") return json(200, payload());
    if (method === "POST") {
      if (rev !== atlas.revision) return json(409, { error: "Stale revision." });
      const size = init.body?.byteLength ?? init.body?.size ?? 0;
      if (!size) return json(400, { error: "The file is empty." });
      const membership = {};
      for (const room of MODEL.layout.rooms) {
        const match = Object.values(AREAS).map((a) => [a.area_id]).find(([id]) => norm(AREAS[id].name) === norm(room.name));
        if (match && !Object.values(membership).includes(match[0])) membership[room.id] = match[0];
      }
      Object.assign(atlas, {
        model: MODEL,
        membership,
        placements: proposals(membership),
        links: linksFromModel(),
        north_deg: MODEL.north_deg,
        north_confirmed: false,
        active: false,
      });
      splat = null;
      bump();
      return json(200, payload());
    }
    if (method === "PUT") {
      const body = JSON.parse(init.body);
      const keys = Object.keys(body).sort().join(",");
      if (keys !== "active,links,membership,north_confirmed,north_deg,placements,revision") return json(400, { error: `Unexpected fields: ${keys}` });
      if (body.revision !== atlas.revision) return json(409, { error: "Stale revision." });
      const areas = Object.values(body.membership);
      if (new Set(areas).size !== areas.length) return json(400, { error: "An area is mapped twice." });
      const ids = new Set(MODEL.layout.openings.map((o) => o.id));
      if (MODEL.layout.openings.some((o) => body.links.filter((l) => l.id === o.id).length !== 1)) return json(400, { error: "Every opening must appear once." });
      if (body.links.some((l) => !ids.has(l.id) && !/^manual_/.test(l.id))) return json(400, { error: "Added connections need a manual_ id." });
      Object.assign(atlas, {
        membership: body.membership,
        placements: body.placements,
        links: body.links,
        north_deg: body.north_deg,
        north_confirmed: body.north_confirmed,
        active: body.active,
      });
      bump();
      return json(200, payload());
    }
    if (method === "DELETE") {
      if (rev !== atlas.revision) return json(409, { error: "Stale revision." });
      Object.assign(atlas, { revision: 0, model: null, membership: {}, placements: [], links: [], north_deg: 0, north_confirmed: false, active: false });
      splat = null;
      for (const cb of subscribers) setTimeout(() => cb({ data: { revision: 0 } }), 0);
      return new Response(null, { status: 204 });
    }
    return json(405, { error: "Method not allowed." });
  }

  // ---------------------------------------------------------------- states

  function set(id, state, attrs = {}) {
    const prev = states[id] || { attributes: {} };
    states = { ...states, [id]: { entity_id: id, state, attributes: { ...prev.attributes, ...attrs }, last_changed: new Date().toISOString() } };
  }

  const LIVING_LIGHTS = ["light.living_room", "light.living_floor_lamp", "light.living_ceiling"];
  const decide = (state, reason) =>
    set("sensor.home_aware_living_room_lighting", state, {
      reason,
      source: state === "held" ? "manual" : null,
      until: null,
    });

  function livingLights(on, brightness = 153) {
    for (const id of LIVING_LIGHTS) set(id, on ? "on" : "off", { brightness: on ? brightness : null, ...(id === "light.living_floor_lamp" ? { color_temp_kelvin: on ? 2700 : null } : {}) });
  }

  function later(fn, ms) {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
      push();
    }, ms);
    timers.add(t);
  }

  function livingRule(cause) {
    const occupied = states["binary_sensor.demo_living_room_motion"].state === "on";
    const enabled = states["switch.home_aware_living_room_lighting"].state === "on";
    const lit = states["light.living_room"].state === "on";
    if (!occupied) {
      held = false;
      if (enabled && lit) {
        decide("turning off", "The room emptied. Lights go off in a moment.");
        later(() => {
          livingLights(false);
          decide("off", "Nobody here. Lights off; the manual hold cleared when the room emptied.");
        }, 900);
      } else decide("off", "Nobody here.");
      return;
    }
    if (held) return decide("held", "Turned off by hand. Staying off while the room is occupied.");
    if (!enabled) {
      return decide(lit ? "on" : "would turn on", lit ? "On by hand. Lighting is off for this room, so Home Aware only watches." : "Occupied and dim. Would bring the lights to 60%; lighting is off, so nothing was sent.");
    }
    if (!lit) {
      decide("turning on", "Occupied and dim. Bringing the lights to 60%.");
      later(() => {
        if (held || states["switch.home_aware_living_room_lighting"].state !== "on") return;
        livingLights(true);
        decide("on", "Occupied and dim. Lights at 60%.");
      }, 700);
      return;
    }
    decide("on", cause === "manual-on" ? "Turned on by hand." : "Occupied and dim. Lights at 60%.");
  }

  async function callService(domain, service, data = {}) {
    const ids = [].concat(data.entity_id || []);
    for (const id of ids) {
      if (!states[id]) throw new Error(`Unknown entity ${id}`);
      if (domain === "light") {
        const on = service === "turn_on" || (service === "toggle" && states[id].state !== "on");
        if (LIVING_LIGHTS.includes(id)) {
          if (id === "light.living_room") livingLights(on);
          else {
            set(id, on ? "on" : "off", { brightness: on ? 153 : null });
            const any = LIVING_LIGHTS.slice(1).some((l) => states[l].state === "on");
            set("light.living_room", any ? "on" : "off", { brightness: any ? 153 : null });
          }
          const enabled = states["switch.home_aware_living_room_lighting"].state === "on";
          const occupied = states["binary_sensor.demo_living_room_motion"].state === "on";
          held = !on && enabled && occupied ? true : on ? false : held;
          livingRule(on ? "manual-on" : "manual-off");
        } else {
          set(id, on ? "on" : "off", { brightness: on ? 180 : null });
          if (id === "light.kitchen") ["light.kitchen_pendant", "light.kitchen_cabinet"].forEach((b) => set(b, on ? "on" : "off", { brightness: on ? 200 : null }));
        }
      } else if (["switch", "fan", "input_boolean"].includes(domain)) {
        set(id, service === "turn_on" ? "on" : service === "turn_off" ? "off" : states[id].state === "on" ? "off" : "on");
        if (id === "switch.home_aware_living_room_lighting") livingRule("switch");
      } else if (domain === "cover") {
        set(id, service === "open_cover" ? "open" : "closed", { current_position: service === "open_cover" ? 100 : 0 });
      } else if (domain === "button" && service === "press") {
        set(id, new Date().toISOString());
        if (id === "button.home_aware_living_room_resume") {
          held = false;
          livingRule("resume");
        }
      } else {
        throw new Error(`The demo does not simulate ${domain}.${service}.`);
      }
    }
    push();
  }

  const conn = {
    subscribeEvents(cb, type) {
      if (type !== "home_aware_atlas_changed") return Promise.resolve(() => {});
      subscribers.add(cb);
      return Promise.resolve(() => subscribers.delete(cb));
    },
  };

  const base = {
    user: { id: admin ? "demo" : "demo-member", name: admin ? "Demo admin" : "Demo member", is_admin: admin },
    areas: AREAS,
    entities: ENTITY_REGISTRY,
    devices: DEVICE_REGISTRY,
    themes: { darkMode: dark },
    language: "en",
    locale: { language: "en" },
    connection: conn,
    fetchWithAuth,
    callService,
    formatEntityState(st) {
      const u = st.attributes?.unit_of_measurement;
      if (st.state === "on" || st.state === "off") return st.state === "on" ? "On" : "Off";
      return `${st.state}${u ? ` ${u}` : ""}`;
    },
  };

  function push() {
    card.hass = { ...base, states };
    onChange?.(states, atlas);
  }

  push();

  return {
    get states() {
      return states;
    },
    get atlas() {
      return atlas;
    },
    /** Change a sensor from the page (for "someone walks out"). */
    setState(id, state) {
      set(id, state);
      if (id === "binary_sensor.demo_living_room_motion") livingRule("motion");
      push();
    },
    /** Requests the card made, for the browser tests. */
    get calls() {
      return calls;
    },
    /** Another tab saved: bump the revision and announce it. */
    externalSave() {
      bump();
    },
    /** Live index change at the same revision (someone walked into the kitchen). */
    walk(from, to) {
      recentNote = { from, to, via: [], at: Date.now() / 1000 };
      for (const cb of subscribers) setTimeout(() => cb({ data: { revision: atlas.revision } }), 0);
    },
    /** Make the private API refuse, as it would after losing admin rights. */
    deny(value = true) {
      denied = value;
      for (const cb of subscribers) setTimeout(() => cb({ data: { revision: -1 } }), 0);
    },
    /** A genuine synthetic .haatlas of the demo house; the card preflights it like any other file. */
    archive() {
      return new File([demoArchiveBytes()], "terrace.haatlas", { type: "application/octet-stream" });
    },
    archiveBytes() {
      return Array.from(demoArchiveBytes());
    },
    destroy() {
      timers.forEach(clearTimeout);
      subscribers.clear();
    },
  };
}
