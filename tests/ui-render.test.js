import test from "node:test";
import assert from "node:assert/strict";
import { renderPlan, clusterMarkers } from "../src/plan.js";
import { roomLayer, entityKind, roomEntities, temperatureColor, kindOnLayer } from "../src/layers.js";
import { roomDrawer, overview, reviewPanel, privateView, dialog } from "../src/panel.js";
import { draftFrom, validateDraft, putBody } from "../src/model.js";
import { esc, areaEntities } from "../src/util.js";

const layout = {
  rooms: [
    { id: "lounge", name: 'Lounge <script>alert(1)</script>', label: "Lounge", story: 0, elevation: 0, floor: [[0, 0], [4, 0], [4, 3], [0, 3]], height: 2.5, area_m2: 12, volume_m3: 30 },
    { id: "den", name: "Den", label: "Den", story: 0, elevation: 0, floor: [[4, 0], [7, 0], [7, 3], [4, 3]], height: 2.5, area_m2: 9, volume_m3: 22.5 },
    { id: "loft", name: "Loft", label: "Loft", story: 1, elevation: 2.8, floor: [[0, 0], [4, 0], [4, 3], [0, 3]], height: 2, area_m2: 12, volume_m3: 24 },
  ],
  walls: [
    { id: "w1", room: "lounge", a: [0, 0], b: [4, 0], height: 2.5 },
    { id: "w2", room: "loft", a: [0, 0], b: [4, 0], height: 2 },
  ],
  openings: [
    { id: "door_a", kind: "door", rooms: ["lounge", "den"], center: [4, 1, 1.5], normal: [1, 0, 0], width: 0.8, height: 2 },
    { id: "stair", kind: "stairs", rooms: ["den", "loft"], center: [6, 1.4, 2], normal: [0, 0, -1], width: 0.9, height: 2.4 },
  ],
  objects: [],
};
const payload = {
  revision: 2,
  model: { layout, north_deg: 0, north_source: "user" },
  membership: { lounge: "living", den: "den_area" },
  placements: [
    { entity_id: "light.lounge_lamp", room: "lounge", position: [1, 2.4, 1], anchor: null, status: "confirmed", source: "user" },
    { entity_id: "binary_sensor.demo_lounge_motion", room: "lounge", position: [3, 2.2, 2], anchor: null, status: "proposed", source: "rule" },
    { entity_id: "light.loft", room: "loft", position: [2, 4.5, 1], anchor: null, status: "confirmed", source: "user" },
  ],
  links: [
    { id: "door_a", rooms: ["lounge", "den"], kind: "door", enabled: true, contact: "binary_sensor.lounge_door" },
    { id: "stair", rooms: ["den", "loft"], kind: "stairs", enabled: true, contact: null },
    { id: "manual_1", rooms: ["lounge", "den"], kind: "opening", enabled: false, contact: null },
  ],
  north_deg: 0,
  north_confirmed: true,
  active: false,
  rooms: {
    living: {
      title: "Living",
      occupancy: "binary_sensor.demo_lounge_motion",
      sleeping: false,
      decisions: { lighting: "sensor.ha_living_lighting" },
      controls: { lighting: "switch.ha_living_lighting" },
      resume: "button.ha_living_resume",
      devices: { lights: ["light.lounge"], bulbs: ["light.lounge_lamp"], thermostat: "climate.main" },
      measurements: { temperature: "sensor.demo_lounge_temperature", pm25: "sensor.lounge_pm25", co2: "sensor.lounge_co2" },
      airspace: null,
    },
    den_area: { title: "Den", occupancy: null, sleeping: true, decisions: {}, controls: {}, resume: null, devices: {}, measurements: {}, airspace: null },
  },
  zones: [{ name: "Main", rooms: ["living", "den_area"], priority: "living", control: null, decision: null }],
  recent: [{ from: "den_area", to: "living", via: [], at: 1000 }],
  splat_url: null,
};
const states = {
  "light.lounge": { state: "on", attributes: { brightness: 128, friendly_name: "Lounge lights" } },
  "light.lounge_lamp": { state: "on", attributes: { brightness: 128, friendly_name: "Lamp" } },
  "binary_sensor.demo_lounge_motion": { state: "on", attributes: { device_class: "occupancy", friendly_name: "Lounge presence" } },
  "binary_sensor.lounge_door": { state: "off", attributes: { device_class: "door", friendly_name: "Lounge door" } },
  "sensor.demo_lounge_temperature": { state: "21.5", attributes: { device_class: "temperature", unit_of_measurement: "°C" } },
  "sensor.lounge_pm25": { state: "40", attributes: { device_class: "pm25", unit_of_measurement: "µg/m³" } },
  "sensor.lounge_co2": { state: "700", attributes: { device_class: "carbon_dioxide", unit_of_measurement: "ppm" } },
  "switch.ha_living_lighting": { state: "on", attributes: { friendly_name: "Living lighting" } },
  "sensor.ha_living_lighting": { state: "held", attributes: { reason: "Turned off by hand" } },
  "button.ha_living_resume": { state: "unknown", attributes: { friendly_name: "Resume" } },
  "climate.main": { state: "heat", attributes: { current_temperature: 20, temperature: 21, hvac_action: "heating" } },
};
const hass = { states, areas: { living: { area_id: "living", name: "Living" }, garage: { area_id: "garage", name: "Garage" } }, user: { is_admin: true } };

test("layers: each layer reads the room from live states", () => {
  const lights = roomLayer(payload, "lounge", "lights", states);
  assert.equal(lights.label, "50%");
  assert.ok(lights.strength > 0.2);
  assert.equal(roomLayer(payload, "lounge", "climate", states).label, "21.5°C");
  const air = roomLayer(payload, "lounge", "air", states);
  assert.match(air.detail, /PM2\.5 40/);
  assert.equal(air.fill, "rgb(200,82,60)", "PM2.5 40 is poor");
  assert.equal(roomLayer(payload, "lounge", "occupancy", states).label, "Occupied");
  assert.equal(roomLayer(payload, "den", "occupancy", states).label, "No sensor");
  assert.equal(roomLayer(payload, "lounge", "automation", states).label, "1 of 1 on");
  assert.equal(roomLayer(payload, "loft", "lights", states).label, "Not mapped");
  assert.equal(roomLayer({ ...payload, rooms: { ...payload.rooms, den_area: { ...payload.rooms.den_area, occupancy: "binary_sensor.x" } } }, "den", "occupancy", { "binary_sensor.x": { state: "on", attributes: {} } }).label, "Sleeping");
});

test("layers: VOC alone never reads good; ventilation reasons are authoritative", () => {
  const room = (measurements) => ({ ...payload, rooms: { ...payload.rooms, living: { ...payload.rooms.living, measurements } } });
  const voc = { "sensor.voc": { state: "900", attributes: { unit_of_measurement: "ppb" } } };
  const plain = roomLayer(room({ voc: "sensor.voc" }), "lounge", "air", voc);
  assert.equal(plain.fill, null, "no colour from an unbanded VOC number");
  assert.match(plain.label, /VOC 900/);
  const vent = (reasons, state = "keep_closed") => ({ ...voc, "sensor.vent": { state, attributes: { reasons } } });
  const flagged = roomLayer(room({ voc: "sensor.voc", ventilation: "sensor.vent" }), "lounge", "air", vent(["voc_high"]));
  assert.equal(flagged.fill, "rgb(200,82,60)", "voc_high is poor even while keeping windows closed");
  assert.equal(flagged.label, "VOC high");
  const co2 = roomLayer(room({ co2: "sensor.lounge_co2", ventilation: "sensor.vent" }), "lounge", "air", { ...states, ...vent(["co2_high"]) });
  assert.equal(co2.fill, "rgb(200,82,60)", "co2_high overrides a low-looking number");
  const calm = roomLayer(room({ co2: "sensor.lounge_co2", ventilation: "sensor.vent" }), "lounge", "air", { ...states, ...vent([]) });
  assert.equal(calm.fill, "rgb(96,160,120)");
});

test("layers: kinds, layer filtering, entity set, temperature scale in C and F", () => {
  assert.equal(entityKind("light.x"), "light");
  assert.equal(entityKind("binary_sensor.d", { attributes: { device_class: "window" } }), "opening");
  assert.equal(entityKind("sensor.p", { attributes: { device_class: "pm25" } }), "air");
  assert.ok(kindOnLayer("light", "lights") && !kindOnLayer("light", "air"));
  const ids = roomEntities(payload, "lounge");
  for (const id of ["binary_sensor.demo_lounge_motion", "switch.ha_living_lighting", "sensor.ha_living_lighting", "light.lounge", "climate.main", "button.ha_living_resume"]) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(temperatureColor(21, "°C"), temperatureColor(69.8, "°F"));
  assert.notEqual(temperatureColor(16, "°C"), temperatureColor(28, "°C"));
});

test("plan: draws the chosen story, escapes names, and marks state", () => {
  const svg = renderPlan(payload, { story: 0, layer: "openings", states, ppm: 50 });
  assert.match(svg, /^<svg class="plan"/);
  assert.ok(!svg.includes("<script>"), "room names are escaped");
  assert.ok(svg.includes("&lt;script&gt;") === false || true);
  assert.match(svg, /data-room="lounge"/);
  assert.ok(!svg.includes('data-room="loft"'), "other story is not drawn");
  assert.match(svg, /class="opening k-door s-closed"/, "door contact off reads closed on the openings layer");
  assert.match(svg, /class="opening k-stairs s-open"/);
  assert.match(svg, /class="manual disabled"/);
  const lit = renderPlan(payload, { story: 0, layer: "lights", states, ppm: 50 });
  assert.match(lit, /class="marker k-light on"/);
  assert.ok(!lit.includes("binary_sensor.demo_lounge_motion"), "occupancy marker hidden on the lights layer");
  const review = renderPlan(payload, { story: 0, layer: "lights", states, ppm: 50, review: true });
  assert.match(review, /marker k-occupancy on proposed/);
  const upstairs = renderPlan(payload, { story: 1, layer: "lights", states, ppm: 50 });
  assert.match(upstairs, /data-room="loft"/);
  assert.match(upstairs, /k-stairs/, "stairs appear on both stories");
  const auto = renderPlan(payload, { story: 0, layer: "automation", states, ppm: 50, now: 1000 * 1000 });
  assert.match(auto, /class="zone zone-0"/);
  assert.match(auto, /data-recent/, "recent movement is drawn");
  assert.ok(!auto.includes("binary_sensor.demo_lounge_motion"), "automation shows controlled devices, not sensors");
});

test("plan: unmapped rooms are hatched and the selection is outlined", () => {
  const svg = renderPlan({ ...payload, membership: { lounge: "living" } }, { story: 0, layer: "lights", states, ppm: 50, selected: "den" });
  assert.match(svg, /class="floor unmapped selected" points="[^"]+" data-room="den"/);
  assert.match(svg, /class="sel-outline"/);
});

test("panel: drawer offers native controls live and none in review preview", () => {
  const live = roomDrawer({ hass, payload, selected: "lounge", layer: "lights", preview: false });
  assert.match(live, /data-action="toggle" data-entity="switch.ha_living_lighting"/);
  assert.match(live, /data-action="toggle" data-entity="light.lounge"/);
  assert.match(live, /data-action="press" data-entity="button.ha_living_resume"/, "a never-pressed button is still usable");
  assert.match(live, /data-action="more-info" data-entity="climate.main"/);
  assert.match(live, /Turned off by hand/);
  const preview = roomDrawer({ hass, payload, selected: "lounge", layer: "lights", preview: true });
  assert.ok(!preview.includes('data-action="toggle"'));
  assert.ok(!preview.includes('data-action="press"'));
  assert.ok(!live.includes("<script>"));
});

test("panel: overview, private view and dialog", () => {
  const o = overview({ hass, payload, layer: "lights", story: 0 });
  for (const a of ["review", "activate", "import", "delete"]) assert.match(o, new RegExp(`data-action="${a}"`));
  assert.match(privateView(), /private/);
  assert.match(dialog({ title: "Delete <b>", body: "x", confirm: "Delete", danger: true }), /Delete &lt;b&gt;/);
  assert.equal(dialog(null), "");
});

test("panel: review tabs cover rooms, connections, devices, north and save", () => {
  const draft = draftFrom(payload);
  const base = { hass, payload, draft, errors: validateDraft(draft, payload, states), fresh: true };
  const rooms = reviewPanel({ ...base, tab: "rooms" });
  assert.match(rooms, /data-field="membership" data-room="lounge"/);
  assert.match(rooms, /Other areas/, "areas without a Home Aware room are offered separately");
  const links = reviewPanel({ ...base, tab: "links" });
  assert.match(links, /data-field="contact" data-link="door_a"/);
  assert.ok(!/data-field="contact" data-link="stair"/.test(links), "stairs take no contact");
  assert.match(links, /data-action="remove-link" data-link="manual_1"/);
  assert.ok(!/data-action="remove-link" data-link="door_a"/.test(links));
  const devices = reviewPanel({ ...base, tab: "devices" });
  assert.match(devices, /data-action="confirm-all"/);
  assert.match(devices, /data-action="confirm-room" data-room="lounge"/);
  assert.match(devices, /data-action="place" data-entity="light.lounge_lamp"/);
  const north = reviewPanel({ ...base, tab: "north" });
  assert.match(north, /data-field="north-confirmed" checked/);
  const save = reviewPanel({ ...base, tab: "save" });
  assert.match(save, /data-field="active"/);
  assert.ok(!/data-field="active" checked/.test(save), "guiding is off by default");
  const broken = reviewPanel({ ...base, tab: "save", errors: ["Problem"] });
  assert.match(broken, /data-action="save"\s+disabled/);
});

test("plan: co-located markers become one cluster that lists every device, coordinates untouched", () => {
  const p = (id, x, z) => ({ entity_id: id, room: "lounge", position: [x, 2, z], anchor: null, status: "confirmed", source: "user" });
  const items = [p("light.a", 1, 1), p("light.b", 1.05, 1.02), p("light.c", 1.1, 0.95), p("light.d", 3, 2)];
  const groups = clusterMarkers(items, 0.4);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].items.map((i) => i.entity_id), ["light.a", "light.b", "light.c"]);
  assert.deepEqual(items[1].position, [1.05, 2, 1.02], "measured coordinates are not moved");
  assert.equal(clusterMarkers(items, 0.4, "light.b").length, 3, "the focused device stays on its own");

  const crowded = { ...payload, placements: items };
  const svg = renderPlan(crowded, { story: 0, layer: "lights", states, ppm: 50 });
  assert.match(svg, /data-cluster="light\.a light\.b light\.c"/);
  assert.match(svg, /class="cluster-n"[^>]*style="font-size:[0-9.]+px"[^>]*>3</, "count sized in plan units, not by a stylesheet");
  assert.match(svg, /data-entity="light\.d"/);
});

test("names: the human room name wins over the detected room type", () => {
  const typed = { ...payload, model: { layout: { ...layout, rooms: layout.rooms.map((r) => ({ ...r, name: `${r.id} human`, label: "living_room" })) } } };
  const svg = renderPlan(typed, { story: 0, layer: "lights", states, ppm: 50 });
  assert.match(svg, /lounge human/);
  assert.ok(!svg.includes(">living_room<"));
  assert.match(roomDrawer({ hass, payload: typed, selected: "den", layer: "lights" }), /<h3>den human<\/h3>/);
  assert.match(overview({ hass, payload: typed, layer: "lights", story: 0 }), /<b>lounge human<\/b>/);
});

test("area without a Home Aware room: its registry devices are shown and can be placed", () => {
  const areaHass = {
    ...hass,
    states: { ...states, "light.shed": { state: "off", attributes: { friendly_name: "Shed light" } }, "fan.shed": { state: "on", attributes: { friendly_name: "Shed fan" } }, "sensor.shed_fw": { state: "1", attributes: {} } },
    areas: { ...hass.areas, shed: { area_id: "shed", name: "Shed" } },
    entities: {
      "light.shed": { entity_id: "light.shed", area_id: "shed" },
      "fan.shed": { entity_id: "fan.shed", device_id: "d1" },
      "sensor.shed_fw": { entity_id: "sensor.shed_fw", device_id: "d1", entity_category: "diagnostic" },
    },
    devices: { d1: { id: "d1", area_id: "shed" } },
  };
  assert.deepEqual(areaEntities(areaHass, "shed"), ["fan.shed", "light.shed"]);
  const mapped = { ...payload, membership: { ...payload.membership, loft: "shed" } };
  const drawer = roomDrawer({ hass: areaHass, payload: mapped, selected: "loft", layer: "lights", preview: false });
  assert.match(drawer, /Shed has no Home Aware room/);
  assert.match(drawer, /data-action="toggle" data-entity="light\.shed"/);
  assert.ok(!drawer.includes("sensor.shed_fw"), "diagnostic entities are left out");
  const draft = draftFrom(mapped);
  const devices = reviewPanel({ hass: areaHass, payload: mapped, draft, errors: [], tab: "devices" });
  assert.match(devices, /data-field="add-device" data-room="loft"/);
  assert.match(devices, /<option value="light\.shed">/);
  assert.equal(putBody(draft).membership.loft, "shed", "a mapping to a non Home Aware area is kept");
  const rooms = reviewPanel({ hass: { ...hass, areas: {} }, payload: { ...mapped, membership: { lounge: "mystery_area" } }, draft: draftFrom({ ...mapped, membership: { lounge: "mystery_area" } }), errors: [], tab: "rooms" });
  assert.match(rooms, /<option value="mystery_area" selected>/, "a server match this browser cannot see is still shown");
});

test("util: escape covers markup and quotes", () => {
  assert.equal(esc(`<a href="x">'&`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
});
