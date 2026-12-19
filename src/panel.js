// Markup for everything beside the plan: the room drawer with native
// controls, the overview, the import and review forms, and dialogs.
// Pure string builders; index.js wires the data-action attributes.

import { esc, fmt, domainOf, entityName, isUnavailable, flattenEntities, areaEntities, num, ago } from "./util.js";
import { glyph } from "./glyphs.js";
import { roomInfo, roomLayer, roomLights, scopeLabel, LAYERS, entityKind, suggestions, describeSuggestion } from "./layers.js";
import {
  layoutOf,
  roomMap,
  anchorOptions,
  CONTACT_CLASSES,
  CONTACT_KINDS,
  compassWord,
  windowBearing,
} from "./model.js";

const btn = (action, label, { icon, cls = "", attrs = "", disabled = false, pressed } = {}) =>
  `<button type="button" class="b ${cls}" data-action="${action}" ${attrs}${disabled ? " disabled" : ""}${pressed === undefined ? "" : ` aria-pressed="${pressed}"`}>${icon ? glyph(icon, 16) : ""}<span>${esc(label)}</span></button>`;

function swatch(st) {
  const rgb = st?.state === "on" && Array.isArray(st.attributes?.rgb_color) ? st.attributes.rgb_color.map(num) : null;
  if (!rgb || rgb.length !== 3 || rgb.some((v) => v === null)) return "";
  return ` <i class="swatch" style="background:rgb(${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(",")})" aria-hidden="true"></i>`;
}

function stateText(hass, st) {
  if (!st) return "not found";
  if (typeof hass?.formatEntityState === "function") {
    try {
      return hass.formatEntityState(st);
    } catch {
      /* fall through to the raw state */
    }
  }
  const u = st.attributes?.unit_of_measurement;
  return `${st.state}${u ? ` ${u}` : ""}`;
}

function clock(value) {
  if (!value) return "";
  const t = typeof value === "number" ? new Date(value * 1000) : new Date(value);
  return Number.isNaN(t.getTime()) ? String(value) : t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * What a person needs to know about an entity at a glance: brightness and
 * colour temperature for lamps, speed for fans, position for blinds and
 * vents, current and target and action for thermostats. Missing attributes
 * are left out rather than shown as zero.
 */
export function richNote(hass, id) {
  const st = hass.states?.[id];
  if (!st) return "not found";
  const a = st.attributes || {};
  const d = domainOf(id);
  if (st.state === "unavailable") return "Unavailable";
  if (d === "light") {
    if (st.state !== "on") return st.state === "off" ? "Off" : stateText(hass, st);
    const parts = [];
    const b = num(a.brightness);
    if (b !== null) parts.push(`${Math.round((b / 255) * 100)}%`);
    const k = num(a.color_temp_kelvin);
    if (k !== null) parts.push(`${Math.round(k)} K`);
    return parts.length ? `On · ${parts.join(" · ")}` : "On";
  }
  if (d === "fan") {
    const p = num(a.percentage);
    return st.state === "on" ? (p !== null ? `On · ${Math.round(p)}%` : "On") : st.state === "off" ? "Off" : stateText(hass, st);
  }
  if (d === "cover") {
    const p = num(a.current_position);
    const tilt = num(a.current_tilt_position);
    if (p !== null) return `${Math.round(p)}% open${tilt !== null ? ` · tilt ${Math.round(tilt)}%` : ""}`;
    return stateText(hass, st);
  }
  if (d === "climate") {
    const parts = [];
    const cur = num(a.current_temperature);
    if (cur !== null) parts.push(`${fmt(cur)}° now`);
    const tgt = num(a.temperature);
    const lo = num(a.target_temp_low);
    const hi = num(a.target_temp_high);
    if (tgt !== null) parts.push(`set ${fmt(tgt)}°`);
    else if (lo !== null && hi !== null) parts.push(`set ${fmt(lo)} to ${fmt(hi)}°`);
    parts.push(String(a.hvac_action || st.state).replace(/_/g, " "));
    return parts.join(" · ");
  }
  return stateText(hass, st);
}

/** Decision sensors: the state, why, and for a hold who caused it and until when. */
export function decisionNote(hass, id, scope) {
  const st = hass.states?.[id];
  if (!st) return `${scopeLabel(scope)}: not found`;
  const a = st.attributes || {};
  const parts = [`${scopeLabel(scope)}: ${st.state}`];
  if (st.state === "held") {
    if (a.source) parts.push(`by ${String(a.source).replace(/_/g, " ")}`);
    if (a.until) parts.push(`until ${clock(a.until)}`);
  }
  if (a.reason) parts.push(String(a.reason));
  return parts.join(" · ");
}

export function entityRow(hass, id, { control = false, note = "" } = {}) {
  const st = hass.states?.[id];
  const domain = domainOf(id);
  const name = entityName(hass.states, id);
  // A button that was never pressed reports "unknown"; it is still usable.
  const unavailable = domain === "button" ? !st || st.state === "unavailable" : isUnavailable(st);
  let control_ = "";
  if (control && !unavailable && ["light", "switch", "fan", "input_boolean", "cover"].includes(domain)) {
    const on = domain === "cover" ? st.state === "open" : st.state === "on";
    control_ = `<button type="button" class="toggle" data-action="toggle" data-entity="${esc(id)}" role="switch" aria-checked="${on}" aria-label="${esc(`${name} ${on ? "on" : "off"}`)}"><span></span></button>`;
  } else if (control && !unavailable && domain === "button") {
    control_ = btn("press", "Run", { attrs: `data-entity="${esc(id)}"` });
  }
  return (
    `<li class="ent k-${entityKind(id, st)}${unavailable ? " unavailable" : ""}">` +
    `<button type="button" class="ent-name" data-action="more-info" data-entity="${esc(id)}">${glyph(entityKind(id, st), 16)}<span><b>${esc(name)}</b><small>${esc(note || richNote(hass, id))}${swatch(st)}</small></span></button>` +
    control_ +
    `</li>`
  );
}

/** Drawer for one selected room, with only native, ordinary controls. */
export function roomDrawer(ctx) {
  const { hass, payload, selected, layer, preview } = ctx;
  const room = roomMap(payload).get(selected);
  if (!room) return "";
  const { area, info } = roomInfo(payload, selected);
  const areaName = area ? info?.title || hass.areas?.[area]?.name || area : "Not mapped";
  const head = `<header class="drawer-head"><div><h3>${esc(room.name || room.label)}</h3><p>${esc(
    [areaName, `${fmt(room.area_m2, 1)} m²`, `${fmt(room.height, 2)} m ceiling`].join(" · "),
  )}</p></div>${btn("deselect", "Close", { icon: "close", cls: "icon-only" })}</header>`;
  if (!area) {
    return `<section class="drawer">${head}<p class="note">Map this scanned room to an area in Review to see its devices here.</p></section>`;
  }
  if (!info) {
    // An ordinary Home Assistant area with no Home Aware room: its devices, no decisions.
    const ids = [];
    for (const p of payload.placements || []) if (p.room === selected && !ids.includes(p.entity_id)) ids.push(p.entity_id);
    for (const id of areaEntities(hass, area)) if (!ids.includes(id)) ids.push(id);
    const rows = ids.map((id) => entityRow(hass, id, { control: !preview }));
    return `<section class="drawer" aria-live="polite">${head}<p class="note">${esc(areaName)} has no Home Aware room, so nothing here is decided automatically.</p>${
      preview ? `<p class="note">Review preview: controls are read only until you save.</p>` : ""
    }${rows.length ? `<h4>Devices</h4><ul class="ents">${rows.join("")}</ul>` : `<p class="note">No devices are assigned to this area.</p>`}</section>`;
  }
  const reading = roomLayer(payload, selected, layer, hass.states);
  const live = !preview;
  const parts = [head];
  if (reading.detail) parts.push(`<p class="reading-line">${esc(reading.detail)}</p>`);
  if (preview) parts.push(`<p class="note">Review preview: controls are read only until you save.</p>`);

  const m = info.measurements || {};
  const used = new Set();
  const take = (ids) => ids.filter((id) => typeof id === "string" && id.includes(".") && !used.has(id) && used.add(id));
  const occ = info.occupancy ? hass.states?.[info.occupancy] : null;
  const presence = take([info.occupancy]).map((id) => entityRow(hass, id, { note: info.sleeping === true ? "Sleeping" : occ ? (occ.state === "on" ? "Someone is here" : occ.state === "off" ? "Empty" : richNote(hass, id)) : "" }));
  const controls = Object.entries(info.controls || {}).filter(([, id]) => take([id]).length).map(([scope, id]) => entityRow(hass, id, { control: live, note: `${scopeLabel(scope)}: ${richNote(hass, id)}` }));
  const decisions = Object.entries(info.decisions || {}).filter(([, id]) => take([id]).length).map(([scope, id]) => entityRow(hass, id, { note: decisionNote(hass, id, scope) }));
  const devs = flattenEntities(info.devices);
  const byDomain = (list) => take(devs.filter((id) => list.includes(domainOf(id))));
  // Room-level light groups first, then each physical lamp with its own brightness and colour.
  const lights = take([...roomLights(payload, selected), ...flattenEntities({ b: info.devices?.bulbs }), ...devs.filter((id) => domainOf(id) === "light")]).map((id) => entityRow(hass, id, { control: live }));
  const climate = byDomain(["climate", "water_heater"]).map((id) => entityRow(hass, id));
  const air = byDomain(["fan", "humidifier"]).map((id) => entityRow(hass, id, { control: live }));
  const covers = byDomain(["cover"]).map((id) => entityRow(hass, id, { control: live }));
  const suggestionIds = take([m.lighting_suggestion, m.air_suggestion]);
  const suggestionRows = suggestionIds.map((id) => {
    const list = suggestions(hass.states, id);
    return entityRow(hass, id, { note: list.length ? list.map(describeSuggestion).join("; ") : "Nothing to suggest" });
  });
  const shared = m.airspace_pm25 ? hass.states?.[m.airspace_pm25] : null;
  if (m.airspace_pm25) used.add(m.airspace_pm25);
  const readings = take(Object.entries(m).filter(([k]) => !["lighting_suggestion", "air_suggestion", "airspace_pm25"].includes(k)).map(([, id]) => id)).map((id) => entityRow(hass, id));
  const other = take(devs).map((id) => entityRow(hass, id, { control: live }));
  const resume = info.resume ? take([info.resume]).map((id) => entityRow(hass, id, { control: live, note: "Clear manual holds" })) : [];

  const group = (title, rows) => (rows.length ? `<h4>${esc(title)}</h4><ul class="ents">${rows.join("")}</ul>` : "");
  parts.push(group("Presence", presence));
  parts.push(group("Home Aware switches", controls));
  parts.push(group("What it would do", decisions));
  parts.push(group("Lights", lights));
  parts.push(group("Climate", climate));
  parts.push(group("Air", air));
  parts.push(group("Blinds and vents", covers));
  parts.push(group("Suggestions", suggestionRows));
  parts.push(group("Readings", readings));
  if (shared && !isUnavailable(shared)) {
    const a = shared.attributes || {};
    const value = num(shared.state);
    const sharing = a.basis === "airspace";
    const why = sharing
      ? `Sharing air${a.airspace ? ` with ${a.airspace}` : ""} right now${a.cooking ? ", cooking nearby" : ""}${Array.isArray(a.doors) && a.doors.length ? ` through ${a.doors.length} open door${a.doors.length > 1 ? "s" : ""}` : ""}.`
      : "Isolated: this room's own reading is used.";
    parts.push(group("Air sharing", [entityRow(hass, m.airspace_pm25, { note: `${value !== null ? `PM2.5 ${fmt(value, 0)}${shared.attributes?.unit_of_measurement ? ` ${shared.attributes.unit_of_measurement}` : ""} · ` : ""}${why}` })]));
  }
  parts.push(group("Other devices", other));
  parts.push(group("Holds", resume));
  return `<section class="drawer" aria-live="polite">${parts.join("")}</section>`;
}

/** Overview when nothing is selected: every room's reading on this layer, plus admin actions. */
export function overview(ctx) {
  const { hass, payload, layer, story } = ctx;
  const { rooms } = layoutOf(payload);
  const layerName = LAYERS.find((l) => l.id === layer)?.label || layer;
  const items = rooms
    .filter((r) => (Number(r.story) || 0) === story)
    .map((r) => {
      const reading = roomLayer(payload, r.id, layer, hass.states);
      return `<li><button type="button" data-action="select" data-room="${esc(r.id)}"><b>${esc(r.name || r.label)}</b><span>${esc(reading.label || "Unknown")}</span></button></li>`;
    })
    .join("");
  const unmappedCount = rooms.filter((r) => !payload.membership?.[r.id]).length;
  const linksDisabled = (payload.links || []).filter((l) => l.enabled === false).length;
  const title = (area) => payload.rooms?.[area]?.title || hass.areas?.[area]?.name || area;
  const recent = [...(payload.recent || [])]
    .sort((a, b) => b.at - a.at)
    .slice(0, 4)
    .map((s) => `<li><span>${esc([s.from, ...(s.via || []), s.to].map(title).join(" to "))}</span><small>${esc(ago(s.at, ctx.now))}</small></li>`)
    .join("");
  const zones = (payload.zones || [])
    .map((z) => {
      const control = z.control ? hass.states?.[z.control] : null;
      const decision = z.decision ? hass.states?.[z.decision] : null;
      const status = [control ? `control ${control.state}` : "", decision ? `${decision.state}${decision.attributes?.reason ? `: ${decision.attributes.reason}` : ""}` : ""].filter(Boolean).join(" · ") || "No zone control";
      return `<li><b>${esc(z.name)}</b><small>${esc(`${(z.rooms || []).map(title).join(", ")}${z.priority ? `; ${title(z.priority)} leads` : ""}`)}</small><small>${esc(status)}</small></li>`;
    })
    .join("");
  return (
    `<section class="overview">` +
    `<h3>${esc(layerName)}</h3><ul class="room-list">${items}</ul>` +
    (recent ? `<h4>Recent movement</h4><ul class="mini-list">${recent}</ul>` : "") +
    (zones ? `<h4>Zones</h4><ul class="mini-list zones">${zones}</ul>` : "") +
    `<dl class="facts">` +
    `<div><dt>Layout</dt><dd>${payload.active ? "Guiding Home Aware" : "View only"}</dd></div>` +
    `<div><dt>Rooms</dt><dd>${rooms.length}${unmappedCount ? ` · ${unmappedCount} unmapped` : ""}</dd></div>` +
    `<div><dt>Connections</dt><dd>${(payload.links || []).length}${linksDisabled ? ` · ${linksDisabled} ignored` : ""}</dd></div>` +
    `<div><dt>North</dt><dd>${payload.north_confirmed ? `${fmt(payload.north_deg, 0)}° confirmed` : "Not confirmed"}</dd></div>` +
    `</dl>` +
    `<div class="actions">` +
    btn("review", "Review mapping", { icon: "review" }) +
    btn(payload.active ? "deactivate" : "activate", payload.active ? "Stop guiding" : "Let it guide", { icon: "power" }) +
    btn("import", "Import new scan", { icon: "upload" }) +
    btn("delete", "Delete Atlas", { icon: "trash", cls: "danger" }) +
    `</div></section>`
  );
}

export function emptyState(ctx) {
  return (
    `<section class="empty">` +
    `<svg class="empty-art" viewBox="0 0 240 150" aria-hidden="true"><path class="ea-wall" d="M20 20h120v50h80v60H20Z"/><path class="ea-gap" d="M70 20h26M140 88v22"/>` +
    `<g class="ea-rays"><path d="M64 96 20 40"/><path d="M64 96 40 20"/><path d="M64 96 96 20"/><path d="M64 96 140 52"/><path d="M64 96 220 104"/><path d="M64 96 160 130"/></g><circle class="ea-eye" cx="64" cy="96" r="5"/></svg>` +
    `<h3>No layout yet</h3>` +
    `<p>Walk your home with the Home Aware Scan app on a LiDAR iPhone or iPad, build the <code>.haatlas</code> file on your computer, then import it here. Everything stays on this Home Assistant.</p>` +
    btn("import", "Import .haatlas", { icon: "upload", cls: "primary" }) +
    `${ctx.busy ? `<p class="note">${esc(ctx.busy)}</p>` : ""}</section>`
  );
}

export function privateView() {
  return `<section class="empty private"><h3>Atlas is private</h3><p>The measured layout and photographic scene belong to Home Assistant administrators. Ask an administrator to open this card, or use the room cards for everyday controls.</p></section>`;
}

// ---------------------------------------------------------------- review forms

export const TABS = [
  { id: "rooms", label: "Rooms" },
  { id: "links", label: "Connections" },
  { id: "devices", label: "Devices" },
  { id: "north", label: "North" },
  { id: "save", label: "Save" },
];

function areaOptions(ctx, current) {
  const seen = new Set();
  const opts = [`<option value=""${current ? "" : " selected"}>Not mapped</option>`];
  for (const [area, info] of Object.entries(ctx.payload.rooms || {})) {
    seen.add(area);
    opts.push(`<option value="${esc(area)}"${area === current ? " selected" : ""}>${esc(info?.title || area)}</option>`);
  }
  const others = Object.values(ctx.hass.areas || {}).filter((a) => a && !seen.has(a.area_id));
  // Keep a mapping the server matched even if this browser cannot see that area, so it is never dropped silently.
  if (current && !seen.has(current) && !others.some((a) => a.area_id === current)) opts.push(`<option value="${esc(current)}" selected>${esc(current)}</option>`);
  if (others.length) {
    opts.push(`<optgroup label="Other areas (no Home Aware room)">`);
    for (const a of others.sort((x, y) => String(x.name).localeCompare(String(y.name)))) {
      opts.push(`<option value="${esc(a.area_id)}"${a.area_id === current ? " selected" : ""}>${esc(a.name || a.area_id)}</option>`);
    }
    opts.push(`</optgroup>`);
  }
  return opts.join("");
}

function contactOptions(ctx, link) {
  const states = ctx.hass.states || {};
  const sensors = Object.keys(states)
    .filter((id) => id.startsWith("binary_sensor.") && CONTACT_CLASSES.includes(states[id]?.attributes?.device_class))
    .sort((a, b) => entityName(states, a).localeCompare(entityName(states, b)));
  return [
    `<option value=""${link.contact ? "" : " selected"}>No sensor (state unknown)</option>`,
    ...sensors.map((id) => `<option value="${esc(id)}"${id === link.contact ? " selected" : ""}>${esc(entityName(states, id))} (${esc(states[id].attributes.device_class)})</option>`),
    ...(link.contact && !sensors.includes(link.contact) ? [`<option value="${esc(link.contact)}" selected>${esc(link.contact)} (not found)</option>`] : []),
  ].join("");
}

function roomOptions(ctx, current, withOutside) {
  const rooms = layoutOf(ctx.payload).rooms;
  return [
    ...rooms.map((r) => `<option value="${esc(r.id)}"${r.id === current ? " selected" : ""}>${esc(r.name)}${r.story ? ` (story ${esc(r.story)})` : ""}</option>`),
    ...(withOutside ? [`<option value="outside"${current === "outside" ? " selected" : ""}>Outside</option>`] : []),
  ].join("");
}

function roomsTab(ctx) {
  const { draft, payload } = ctx;
  const rows = layoutOf(payload)
    .rooms.map((r) => {
      const id = `m-${r.id}`;
      return `<li><label for="${esc(id)}"><b>${esc(r.name)}</b><small>${esc(`${fmt(r.area_m2, 1)} m² · story ${r.story}`)}</small></label><select id="${esc(id)}" data-field="membership" data-room="${esc(r.id)}">${areaOptions(ctx, draft.membership[r.id] || "")}</select></li>`;
    })
    .join("");
  return `<p class="hint">Each scanned room was matched to a Home Aware room by name. Correct any that are wrong; leave a room unmapped to keep it on the drawing only.</p><ul class="form-list">${rows}</ul>`;
}

function linksTab(ctx) {
  const { draft, payload } = ctx;
  const openings = new Map(layoutOf(payload).openings.map((o) => [o.id, o]));
  const rooms = roomMap(payload);
  const rows = draft.links
    .map((l) => {
      const measured = openings.get(l.id);
      const name = `${rooms.get(l.rooms[0])?.name || l.rooms[0]} to ${l.rooms[1] === "outside" ? "outside" : rooms.get(l.rooms[1])?.name || l.rooms[1]}`;
      const bearing = measured && l.kind === "window" && ctx.draft.north_confirmed ? ` · faces ${compassWord(windowBearing(ctx.draft.north_deg, measured.normal[0], measured.normal[2]))}` : "";
      const contact = CONTACT_KINDS.includes(l.kind)
        ? `<label class="sub">Contact sensor<select data-field="contact" data-link="${esc(l.id)}">${contactOptions(ctx, l)}</select></label>`
        : `<p class="sub">${l.kind === "stairs" ? "Stairs" : "Open passage"}: always open unless ignored.</p>`;
      return (
        `<li class="link-row${ctx.selectedLink === l.id ? " selected" : ""}${l.enabled === false ? " off" : ""}" data-link-row="${esc(l.id)}">` +
        `<div class="link-head"><button type="button" class="link-title" data-action="focus-link" data-link="${esc(l.id)}">${glyph(l.kind === "stairs" ? "stairs" : l.kind === "window" || l.kind === "door" ? "opening" : "link", 16)}<span><b>${esc(name)}</b><small>${esc(`${l.kind}${measured ? `, ${fmt(measured.width, 2)} m wide` : ", added by hand"}${bearing}`)}</small></span></button>` +
        `<label class="check"><input type="checkbox" data-field="enabled" data-link="${esc(l.id)}"${l.enabled === false ? "" : " checked"}>Use</label></div>` +
        `<div class="link-rooms"><select aria-label="From room" data-field="link-a" data-link="${esc(l.id)}">${roomOptions(ctx, l.rooms[0], false)}</select><span>to</span><select aria-label="To room" data-field="link-b" data-link="${esc(l.id)}">${roomOptions(ctx, l.rooms[1], true)}</select></div>` +
        contact +
        (measured ? "" : btn("remove-link", "Remove", { icon: "trash", cls: "danger small", attrs: `data-link="${esc(l.id)}"` })) +
        `</li>`
      );
    })
    .join("");
  return (
    `<p class="hint">Every doorway, window and stair the scan found is listed once. Pick the contact sensor that reports each door or window; a door with no sensor counts as unknown, which keeps rooms apart. Untick Use to ignore a connection.</p>` +
    `<ul class="form-list links">${rows}</ul>` +
    `<fieldset class="add-link"><legend>Add a connection the scan missed</legend>` +
    `<select aria-label="First room" data-field="new-a">${roomOptions(ctx, ctx.newLink?.a, false)}</select>` +
    `<select aria-label="Second room" data-field="new-b">${roomOptions(ctx, ctx.newLink?.b, true)}</select>` +
    `<select aria-label="Kind" data-field="new-kind"><option value="opening"${ctx.newLink?.kind === "stairs" ? "" : " selected"}>Open passage</option><option value="stairs"${ctx.newLink?.kind === "stairs" ? " selected" : ""}>Stairs</option></select>` +
    btn("add-link", "Add", { icon: "plus" }) +
    `</fieldset>`
  );
}

function devicesTab(ctx) {
  const { draft, payload, hass } = ctx;
  const rooms = layoutOf(payload).rooms;
  const placed = new Set(draft.placements.map((p) => p.entity_id));
  const proposedCount = draft.placements.filter((p) => p.status === "proposed").length;
  const sections = rooms
    .map((r) => {
      const here = draft.placements.filter((p) => p.room === r.id);
      const { info } = roomInfo(payload, r.id, draft.membership);
      const area = draft.membership[r.id];
      const candidates = (info ? [...flattenEntities(info.devices), ...flattenEntities(info.measurements), ...(info.occupancy ? [info.occupancy] : [])] : areaEntities(hass, area)).filter(
        (id, i, all) => !placed.has(id) && all.indexOf(id) === i,
      );
      if (!here.length && !candidates.length) return "";
      const rows = here
        .map((p) => {
          const st = hass.states?.[p.entity_id];
          const isCover = domainOf(p.entity_id) === "cover";
          // Blinds pick their window; anything else only shows its anchor once it has one, so it can be cleared.
          const anchors = anchorOptions(payload, r.id).filter((a) => (isCover ? a.kind === "window" : true));
          const anchorLabel = (a) => (a.type === "opening" ? `${a.exterior ? "Exterior" : "Interior"} ${a.kind} (${a.id})` : `${a.kind} (${a.id})`);
          const anchorSel =
            anchors.length && (isCover || p.anchor)
              ? `<label class="sub">${isCover ? "Window it covers" : "Anchored to"}<select data-field="anchor" data-entity="${esc(p.entity_id)}"><option value="">None</option>${anchors
                  .map((a) => `<option value="${esc(a.id)}"${a.id === p.anchor ? " selected" : ""}>${esc(anchorLabel(a))}</option>`)
                  .join("")}</select></label>`
              : "";
          return (
            `<li class="dev${p.status === "proposed" ? " proposed" : ""}${ctx.placing === p.entity_id ? " placing" : ""}">` +
            `<button type="button" class="ent-name" data-action="focus-entity" data-entity="${esc(p.entity_id)}">${glyph(entityKind(p.entity_id, st), 16)}<span><b>${esc(entityName(hass.states, p.entity_id))}</b><small>${esc(`${p.status === "proposed" ? `proposed by ${p.source}` : "confirmed"}${p.anchor ? ` · at ${p.anchor}` : ""}${st ? "" : " · entity not found"}`)}</small></span></button>` +
            `<div class="dev-actions">` +
            (p.status === "proposed" ? btn("confirm-entity", "Confirm", { icon: "check", cls: "small", attrs: `data-entity="${esc(p.entity_id)}"` }) : "") +
            btn("place", ctx.placing === p.entity_id ? "Tap the plan" : "Move", { cls: "small", attrs: `data-entity="${esc(p.entity_id)}"`, pressed: ctx.placing === p.entity_id }) +
            btn("unplace", "Remove", { cls: "small danger", attrs: `data-entity="${esc(p.entity_id)}"` }) +
            `</div>${anchorSel}${isCover && !p.anchor ? `<p class="sub warn">Anchor this blind to its exterior window so shading can use the window's bearing.</p>` : ""}</li>`
          );
        })
        .join("");
      const add = candidates.length
        ? `<div class="add-dev"><select aria-label="Device to place in ${esc(r.name)}" data-field="add-device" data-room="${esc(r.id)}"><option value="">Place another device…</option>${candidates.map((id) => `<option value="${esc(id)}">${esc(entityName(hass.states, id))}</option>`).join("")}</select></div>`
        : "";
      const anyProposed = here.some((p) => p.status === "proposed");
      return `<section class="dev-room"><header><h4>${esc(r.name)}</h4>${anyProposed ? btn("confirm-room", "Confirm room", { icon: "check", cls: "small", attrs: `data-room="${esc(r.id)}"` }) : ""}</header><ul class="form-list">${rows}</ul>${add}</section>`;
    })
    .join("");
  return (
    `<p class="hint">Proposed spots come from your room setup and the scan. Confirm what is right, Move anything that is off and tap its real spot on the plan.</p>` +
    (proposedCount ? `<div class="bulk">${btn("confirm-all", `Confirm all ${proposedCount} proposed`, { icon: "check" })}</div>` : "") +
    sections
  );
}

function northTab(ctx) {
  const { draft, payload } = ctx;
  const source = payload.model?.north_source || "none";
  return (
    `<div class="north-edit"><div class="north-dial" style="--north:${-Number(draft.north_deg) || 0}deg" aria-hidden="true">${glyph("compass", 64)}<span>N</span></div>` +
    `<div><label class="field">Bearing of the plan's up direction<input type="number" min="0" max="359" step="1" inputmode="numeric" data-field="north" value="${esc(fmt(draft.north_deg, 0))}"> °</label>` +
    `<p class="hint">The scan recorded ${source === "none" ? "no bearing, so this is a guess until you set it" : source === "compass" ? "a compass bearing, which steel and wiring can skew" : "a bearing typed in the Scan app"}. Check it against a map before confirming.</p>` +
    `<label class="check"><input type="checkbox" data-field="north-confirmed"${draft.north_confirmed ? " checked" : ""}>North is right. Allow sun and window bearing decisions.</label></div></div>`
  );
}

function saveTab(ctx) {
  const { draft, errors } = ctx;
  const mapped = Object.keys(draft.membership).length;
  return (
    `<dl class="facts"><div><dt>Mapped rooms</dt><dd>${mapped}</dd></div><div><dt>Devices placed</dt><dd>${draft.placements.length} (${draft.placements.filter((p) => p.status === "proposed").length} still proposed)</dd></div>` +
    `<div><dt>Connections used</dt><dd>${draft.links.filter((l) => l.enabled !== false).length} of ${draft.links.length}</dd></div><div><dt>North</dt><dd>${draft.north_confirmed ? `${fmt(draft.north_deg, 0)}° confirmed` : "not confirmed"}</dd></div></dl>` +
    `<label class="consent"><input type="checkbox" data-field="active"${draft.active ? " checked" : ""}><span><b>Let Home Aware use this layout</b>It will consider open doorways between mapped rooms, keep light from spilling into sleeping rooms and use window bearings for shades. It gains no new devices or permissions, and manual holds still win. Leave this off to keep the Atlas view only.</span></label>` +
    (errors.length ? `<ul class="errors" role="alert">${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>` : `<p class="ok">${glyph("check", 16)} Ready to save.</p>`) +
    `<div class="actions">${btn("save", "Save mapping", { icon: "check", cls: "primary", disabled: errors.length > 0 || Boolean(ctx.busy) || ctx.stale })}${btn("cancel-review", "Discard changes")}</div>`
  );
}

export function reviewPanel(ctx) {
  const tab = ctx.tab || "rooms";
  const body = { rooms: roomsTab, links: linksTab, devices: devicesTab, north: northTab, save: saveTab }[tab](ctx);
  const tabs = TABS.map(
    (t) =>
      `<button type="button" role="tab" id="tab-${t.id}" aria-controls="review-body" aria-selected="${t.id === tab}" tabindex="${t.id === tab ? 0 : -1}" data-action="tab" data-tab="${t.id}">${esc(t.label)}${t.id === "save" && ctx.errors.length ? ` <span class="tab-count">${ctx.errors.length}</span>` : ""}</button>`,
  ).join("");
  return (
    `<section class="review"><header class="review-head"><h3>${ctx.fresh ? "Review the import" : "Review mapping"}</h3>${btn("cancel-review", "Close review", { icon: "close", cls: "icon-only" })}</header>` +
    `<div class="tabs" role="tablist" aria-label="Review steps">${tabs}</div>` +
    `<div id="review-body" class="review-body" role="tabpanel" aria-labelledby="tab-${tab}">${body}</div></section>`
  );
}

export function dialog(d) {
  if (!d) return "";
  return (
    `<div class="scrim" data-action="dialog-cancel"></div>` +
    `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-body"><h3 id="dlg-title">${esc(d.title)}</h3><p id="dlg-body">${esc(d.body)}</p>` +
    `<div class="actions">${btn("dialog-confirm", d.confirm, { cls: d.danger ? "danger primary" : "primary" })}${btn("dialog-cancel", "Cancel")}</div></div>`
  );
}
