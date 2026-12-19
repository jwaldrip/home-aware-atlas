// A fictional two-level terrace house used only by the public demo.
// Every name, entity and measurement here is invented. Nothing comes from a
// real home or a real scan.

// Like the Scan app's export: `name` is the human name, `label` the detected room type.
const R = (id, name, label, story, floor, height = 2.7) => {
  let a = 0;
  for (let i = 0; i < floor.length; i++) {
    const [x1, z1] = floor[i];
    const [x2, z2] = floor[(i + 1) % floor.length];
    a += x1 * z2 - x2 * z1;
  }
  const area = Math.abs(a / 2);
  return { id, name, label, story, elevation: story * 2.95, floor, height, area_m2: Number(area.toFixed(2)), volume_m3: Number((area * height).toFixed(2)) };
};

const rooms = [
  R("front", "Front room", "living_room", 0, [[0, 0], [5.2, 0], [5.2, 4.6], [0, 4.6]]),
  R("kitchen", "Kitchen", "kitchen", 0, [[5.2, 0], [9, 0], [9, 3.4], [5.2, 3.4]]),
  R("hall", "Hall", "hallway", 0, [[5.2, 3.4], [7, 3.4], [7, 7.2], [5.2, 7.2]]),
  R("study", "Study", "office", 0, [[0, 4.6], [5.2, 4.6], [5.2, 7.2], [0.9, 7.2]]),
  R("bath", "Bath", "bathroom", 0, [[7, 3.4], [9, 3.4], [9, 5.6], [7, 5.6]]),
  R("utility", "Utility", "laundry", 0, [[7, 5.6], [9, 5.6], [9, 7.2], [7, 7.2]]),
  R("bedroom", "Bedroom", "bedroom", 1, [[0, 0], [5.2, 0], [5.2, 4.2], [0, 4.2]], 2.5),
  R("landing", "Landing", "hallway", 1, [[5.2, 3.4], [7, 3.4], [7, 7.2], [5.2, 7.2]], 2.5),
  R("small", "Small room", "bedroom", 1, [[0, 4.2], [5.2, 4.2], [5.2, 7.2], [0, 7.2]], 2.5),
  R("shower", "Shower", "bathroom", 1, [[5.2, 0], [9, 0], [9, 3.4], [5.2, 3.4]], 2.5),
];

// Walls follow the floor edges; a shared edge is kept once, on the first room.
const walls = [];
const seen = new Set();
const key = (a, b) => [a, b].map((p) => p.join(",")).sort().join("|");
for (const room of rooms) {
  room.floor.forEach((a, i) => {
    const b = room.floor[(i + 1) % room.floor.length];
    const k = `${room.story}:${key(a, b)}`;
    if (seen.has(k)) return;
    seen.add(k);
    walls.push({ id: `w_${room.id}_${i}`, room: room.id, a, b, height: room.height });
  });
}

const slant = (() => {
  const dx = 0.9;
  const dz = 2.6;
  const l = Math.hypot(dx, dz);
  return [Number((-dz / l).toFixed(4)), 0, Number((dx / l).toFixed(4))];
})();

const O = (id, kind, roomsPair, center, normal, width, height) => ({ id, kind, rooms: roomsPair, center, normal, width, height });
const openings = [
  O("front_door", "door", ["front", "outside"], [2.9, 1.05, 0], [0, 0, -1], 0.92, 2.1),
  O("front_bay", "window", ["front", "outside"], [1.1, 1.45, 0], [0, 0, -1], 1.3, 1.5),
  O("front_side", "window", ["front", "outside"], [0, 1.45, 2.3], [-1, 0, 0], 1.4, 1.4),
  O("front_kitchen", "opening", ["front", "kitchen"], [5.2, 1.1, 1.75], [1, 0, 0], 1.7, 2.2),
  O("front_hall", "door", ["front", "hall"], [5.2, 1.05, 4.0], [1, 0, 0], 0.82, 2.05),
  O("kitchen_window", "window", ["kitchen", "outside"], [7.4, 1.5, 0], [0, 0, -1], 1.5, 1.1),
  O("kitchen_east", "window", ["kitchen", "outside"], [9, 1.5, 1.7], [1, 0, 0], 1.0, 1.1),
  O("kitchen_hall", "door", ["kitchen", "hall"], [6.1, 1.05, 3.4], [0, 0, 1], 0.84, 2.05),
  O("study_door", "door", ["study", "hall"], [5.2, 1.05, 5.9], [1, 0, 0], 0.84, 2.05),
  O("study_window", "window", ["study", "outside"], [0.45, 1.45, 5.9], slant, 1.0, 1.3),
  O("bath_door", "door", ["hall", "bath"], [7, 1.05, 4.5], [1, 0, 0], 0.76, 2.0),
  O("bath_window", "window", ["bath", "outside"], [9, 1.7, 4.5], [1, 0, 0], 0.6, 0.6),
  O("utility_door", "door", ["hall", "utility"], [7, 1.05, 6.4], [1, 0, 0], 0.8, 2.0),
  O("back_door", "door", ["utility", "outside"], [8.0, 1.05, 7.2], [0, 0, 1], 0.9, 2.05),
  O("stairs", "stairs", ["hall", "landing"], [6.1, 1.5, 6.3], [0, 0, -1], 0.9, 2.4),
  O("bedroom_door", "door", ["bedroom", "landing"], [5.2, 3.95, 3.8], [1, 0, 0], 0.76, 2.0),
  O("bedroom_window", "window", ["bedroom", "outside"], [2.6, 4.35, 0], [0, 0, -1], 1.6, 1.3),
  O("small_door", "door", ["small", "landing"], [5.2, 3.95, 5.8], [1, 0, 0], 0.8, 2.0),
  O("small_window", "window", ["small", "outside"], [0, 4.35, 5.7], [-1, 0, 0], 1.2, 1.2),
  O("shower_door", "door", ["shower", "landing"], [6.1, 3.95, 3.4], [0, 0, 1], 0.74, 2.0),
];

const B = (id, room, category, center, size, yaw_deg = 0) => ({ id, room, category, center, size, yaw_deg });
const objects = [
  B("sofa", "front", "sofa", [1.7, 0.4, 3.7], [2.2, 0.8, 0.9]),
  B("armchair", "front", "chair", [3.9, 0.4, 2.6], [0.8, 0.8, 0.8], 25),
  B("rug", "front", "table", [2.2, 0.2, 2.3], [1.1, 0.4, 0.6]),
  B("island", "kitchen", "table", [7.1, 0.45, 1.75], [1.8, 0.9, 0.8]),
  B("counter", "kitchen", "storage", [7.4, 0.45, 0.32], [3.0, 0.9, 0.6]),
  B("desk", "study", "table", [3.6, 0.38, 6.7], [1.4, 0.75, 0.65]),
  B("shelves", "study", "storage", [2.4, 1.0, 4.85], [2.0, 2.0, 0.35]),
  B("tub", "bath", "bathtub", [8.6, 0.3, 4.5], [0.7, 0.6, 1.7]),
  B("washer", "utility", "washer", [8.6, 0.42, 6.0], [0.6, 0.85, 0.6]),
  B("bed", "bedroom", "bed", [2.6, 3.25, 2.4], [1.6, 0.6, 2.05]),
  B("wardrobe", "bedroom", "storage", [4.9, 4.0, 1.4], [0.6, 2.0, 1.8]),
  B("cot", "small", "bed", [1.0, 3.35, 6.2], [0.7, 0.8, 1.3]),
  B("shower_tray", "shower", "bathtub", [8.4, 3.0, 0.7], [1.0, 0.1, 1.0]),
];

export const LAYOUT = { rooms, walls, openings, objects };

export const MODEL = {
  format: "home-aware-atlas",
  version: 1,
  synthetic: true,
  generator: "home-aware-atlas demo",
  created: "2026-01-01T00:00:00Z",
  north_deg: 32,
  north_source: "user",
  bounds: { min: [-0.2, 0, -0.2], max: [9.2, 5.6, 7.4] },
  layout: LAYOUT,
  light_hints: [],
  splat: { file: "scene.splat", count: 0, sha256: "0".repeat(64) },
};

// Home Aware rooms (keyed by area id), using the GET payload's live index shape.
const ha = (slug, title, extra = {}) => ({
  title,
  occupancy: `binary_sensor.demo_${slug}_motion`,
  sleeping: false,
  decisions: { lighting: `sensor.home_aware_${slug}_lighting` },
  controls: { lighting: `switch.home_aware_${slug}_lighting` },
  resume: `button.home_aware_${slug}_resume`,
  devices: { lights: [`light.${slug}`] },
  measurements: { temperature: `sensor.demo_${slug}_temperature` },
  airspace: null,
  ...extra,
});

export const HA_ROOMS = {
  living_room: ha("living_room", "Living Room", {
    controls: { lighting: "switch.home_aware_living_room_lighting", climate: "switch.home_aware_living_room_climate" },
    devices: { lights: ["light.living_room"], bulbs: ["light.living_floor_lamp", "light.living_ceiling"], thermostat: "climate.downstairs", blinds: ["cover.living_room_blind"] },
    measurements: {
      temperature: "sensor.demo_living_room_temperature",
      humidity: "sensor.demo_living_room_humidity",
      co2: "sensor.living_room_co2",
      illuminance: "sensor.living_room_lux",
      airspace_pm25: "sensor.home_aware_living_room_airspace_pm25",
      lighting_suggestion: "sensor.home_aware_living_room_lighting_suggestions",
    },
    airspace: "Ground floor",
  }),
  kitchen: ha("kitchen", "Kitchen", {
    decisions: { lighting: "sensor.home_aware_kitchen_lighting", air: "sensor.home_aware_kitchen_air" },
    controls: { lighting: "switch.home_aware_kitchen_lighting", air: "switch.home_aware_kitchen_air" },
    devices: { lights: ["light.kitchen"], bulbs: ["light.kitchen_pendant", "light.kitchen_cabinet"], purifier: "fan.kitchen_purifier" },
    measurements: { temperature: "sensor.demo_kitchen_temperature", pm25: "sensor.kitchen_pm25", airspace_pm25: "sensor.home_aware_kitchen_airspace_pm25", air_suggestion: "sensor.home_aware_kitchen_air_suggestion" },
    airspace: "Ground floor",
  }),
  hallway: ha("hallway", "Hallway"),
  office: ha("office", "Office", { measurements: { temperature: "sensor.demo_office_temperature", co2: "sensor.office_co2" } }),
  bathroom: ha("bathroom", "Bathroom", { devices: { lights: ["light.bathroom"], fan: "fan.bathroom_extract" }, measurements: { temperature: "sensor.demo_bathroom_temperature", humidity: "sensor.demo_bathroom_humidity" } }),
  laundry: ha("laundry", "Laundry"),
  bedroom: ha("bedroom", "Bedroom", {
    sleeping: true,
    controls: { lighting: "switch.home_aware_bedroom_lighting", climate: "switch.home_aware_bedroom_climate" },
    devices: { lights: ["light.bedroom"], thermostat: "climate.upstairs", blinds: ["cover.bedroom_blind"] },
  }),
  landing: ha("landing", "Landing"),
  nursery: ha("nursery", "Nursery", { measurements: { temperature: "sensor.demo_nursery_temperature", co2: "sensor.nursery_co2" } }),
};

export const AREAS = Object.fromEntries(
  [...Object.entries(HA_ROOMS).map(([id, r]) => [id, r.title]), ["shower_room", "Shower room"], ["garage", "Garage"]].map(([area_id, name]) => [area_id, { area_id, name }]),
);

/**
 * Entity registry entries for the one area that has no Home Aware room, so
 * the card can show and place its devices.
 */
export const ENTITY_REGISTRY = {
  "light.shower": { entity_id: "light.shower", area_id: "shower_room", device_id: null },
  "fan.shower_extract": { entity_id: "fan.shower_extract", area_id: null, device_id: "dev_shower_fan" },
  "sensor.shower_fan_firmware": { entity_id: "sensor.shower_fan_firmware", area_id: null, device_id: "dev_shower_fan", entity_category: "diagnostic" },
};
export const DEVICE_REGISTRY = { dev_shower_fan: { id: "dev_shower_fan", area_id: "shower_room" } };

/** Saved mapping for the "already set up" demo. */
export const SAVED = {
  membership: { front: "living_room", kitchen: "kitchen", hall: "hallway", study: "office", bath: "bathroom", utility: "laundry", bedroom: "bedroom", landing: "landing", small: "nursery", shower: "shower_room" },
  placements: [
    ["light.living_floor_lamp", "front", [0.5, 1.5, 4.1]],
    ["light.living_ceiling", "front", [2.6, 2.6, 2.3]],
    ["cover.living_room_blind", "front", [1.1, 1.45, 0], "front_bay"],
    ["binary_sensor.demo_living_room_motion", "front", [4.9, 2.3, 0.3]],
    ["sensor.demo_living_room_temperature", "front", [0.2, 1.4, 3.2]],
    ["sensor.living_room_co2", "front", [0.2, 1.2, 1.2]],
    ["climate.downstairs", "hall", [5.4, 1.5, 6.8]],
    ["light.kitchen_pendant", "kitchen", [7.1, 2.4, 1.75]],
    ["light.kitchen_cabinet", "kitchen", [7.4, 1.4, 0.2]],
    ["fan.kitchen_purifier", "kitchen", [8.7, 0.4, 3.1]],
    ["sensor.kitchen_pm25", "kitchen", [8.8, 1.3, 2.6]],
    ["binary_sensor.demo_kitchen_motion", "kitchen", [5.5, 2.3, 0.3]],
    ["light.hallway", "hall", [6.1, 2.6, 4.6]],
    ["binary_sensor.demo_hallway_motion", "hall", [6.8, 2.3, 7.0]],
    ["light.office", "study", [3.0, 2.6, 5.9]],
    ["binary_sensor.demo_office_motion", "study", [4.9, 2.3, 7.0]],
    ["sensor.office_co2", "study", [4.0, 1.0, 7.0]],
    ["light.bathroom", "bath", [8.0, 2.6, 4.5]],
    ["fan.bathroom_extract", "bath", [8.8, 2.5, 3.7]],
    ["light.laundry", "utility", [8.0, 2.6, 6.4]],
    ["light.bedroom", "bedroom", [2.6, 5.4, 2.1]],
    ["cover.bedroom_blind", "bedroom", [2.6, 4.35, 0], "bedroom_window"],
    ["binary_sensor.demo_bedroom_motion", "bedroom", [0.3, 5.2, 3.9]],
    ["climate.upstairs", "landing", [6.8, 4.4, 5.2]],
    ["light.landing", "landing", [6.1, 5.4, 5.3]],
    ["light.nursery", "small", [2.6, 5.4, 5.7]],
    ["sensor.nursery_co2", "small", [4.9, 4.0, 7.0]],
    ["light.shower", "shower", [7.1, 5.4, 1.7]],
  ].map(([entity_id, room, position, anchor = null]) => ({ entity_id, room, position, anchor, status: "confirmed", source: "user" })),
  contacts: { front_door: "binary_sensor.front_door", back_door: "binary_sensor.back_door", study_door: "binary_sensor.office_door", bedroom_door: "binary_sensor.bedroom_door", bedroom_window: "binary_sensor.bedroom_window", kitchen_window: "binary_sensor.kitchen_window" },
};

const s = (state, attributes = {}) => ({ state, attributes });
const light = (name, on, brightness = 180) => s(on ? "on" : "off", { friendly_name: name, brightness: on ? brightness : null, supported_color_modes: ["brightness"] });
const temp = (name, v) => s(String(v), { friendly_name: name, unit_of_measurement: "°C", device_class: "temperature" });
const motion = (name, on) => s(on ? "on" : "off", { friendly_name: name, device_class: "occupancy" });
const contact = (name, cls, on) => s(on ? "on" : "off", { friendly_name: name, device_class: cls });
const control = (name, on) => s(on ? "on" : "off", { friendly_name: name });
const decision = (name, state, reason) => s(state, { friendly_name: name, reason });

/** Starting entity states. All invented. */
export function initialStates() {
  return {
    "light.living_room": light("Living Room lights", false),
    "light.living_floor_lamp": s("off", { friendly_name: "Floor lamp", brightness: null, color_temp_kelvin: null, supported_color_modes: ["color_temp"] }),
    "sensor.home_aware_living_room_airspace_pm25": s("18", { friendly_name: "Living Room shared PM2.5", unit_of_measurement: "µg/m³", basis: "airspace", source: "sensor.kitchen_pm25", doors: ["front_kitchen"], airspace: "Ground floor", cooking: true }),
    "sensor.home_aware_living_room_lighting_suggestions": s("0", { friendly_name: "Living Room lighting suggestions", suggestions: [] }),
    "light.living_ceiling": light("Ceiling light", false),
    "switch.home_aware_living_room_lighting": control("Living Room lighting", false),
    "switch.home_aware_living_room_climate": control("Living Room climate", true),
    "sensor.home_aware_living_room_lighting": decision("Living Room lighting decision", "would turn on", "Occupied and dim. Would bring the lights to 60%; lighting is off, so nothing was sent."),
    "button.home_aware_living_room_resume": s("unknown", { friendly_name: "Living Room resume" }),
    "binary_sensor.demo_living_room_motion": motion("Living Room presence", true),
    "sensor.demo_living_room_temperature": temp("Living Room temperature", 20.6),
    "sensor.demo_living_room_humidity": s("46", { friendly_name: "Living Room humidity", unit_of_measurement: "%", device_class: "humidity" }),
    "sensor.living_room_co2": s("640", { friendly_name: "Living Room CO₂", unit_of_measurement: "ppm", device_class: "carbon_dioxide" }),
    "sensor.living_room_lux": s("38", { friendly_name: "Living Room light level", unit_of_measurement: "lx", device_class: "illuminance" }),
    "cover.living_room_blind": s("open", { friendly_name: "Bay blind", current_position: 100 }),
    "climate.downstairs": s("heat", { friendly_name: "Downstairs thermostat", current_temperature: 20.6, temperature: 21, hvac_action: "heating" }),

    "light.kitchen": light("Kitchen lights", true, 220),
    "light.kitchen_pendant": s("on", { friendly_name: "Pendant", brightness: 220, color_temp_kelvin: 3000, supported_color_modes: ["color_temp"] }),
    "light.kitchen_cabinet": s("on", { friendly_name: "Under-cabinet strip", brightness: 140, rgb_color: [255, 196, 120], supported_color_modes: ["rgb"] }),
    "switch.home_aware_kitchen_lighting": control("Kitchen lighting", true),
    "switch.home_aware_kitchen_air": control("Kitchen air", true),
    "sensor.home_aware_kitchen_lighting": decision("Kitchen lighting decision", "on", "Occupied. Lights at 86% for cooking."),
    "sensor.home_aware_kitchen_air": decision("Kitchen air decision", "boost", "PM2.5 rose after cooking. Purifier on medium until it settles."),
    "sensor.home_aware_kitchen_air_suggestion": s("1", { friendly_name: "Kitchen air suggestions", suggestions: [{ setting: "purifier_speed", current: "low", target: "medium" }] }),
    "sensor.home_aware_kitchen_airspace_pm25": s("24", { friendly_name: "Kitchen shared PM2.5", unit_of_measurement: "µg/m³", basis: "airspace", source: "sensor.kitchen_pm25", doors: ["front_kitchen"], airspace: "Ground floor", cooking: true }),
    "button.home_aware_kitchen_resume": s("unknown", { friendly_name: "Kitchen resume" }),
    "binary_sensor.demo_kitchen_motion": motion("Kitchen presence", true),
    "sensor.demo_kitchen_temperature": temp("Kitchen temperature", 22.4),
    "sensor.kitchen_pm25": s("24", { friendly_name: "Kitchen PM2.5", unit_of_measurement: "µg/m³", device_class: "pm25" }),
    "fan.kitchen_purifier": s("on", { friendly_name: "Kitchen purifier", percentage: 55 }),
    "binary_sensor.kitchen_window": contact("Kitchen window", "window", false),

    "light.hallway": light("Hall light", false),
    "switch.home_aware_hallway_lighting": control("Hallway lighting", true),
    "sensor.home_aware_hallway_lighting": decision("Hallway lighting decision", "off", "Nobody here."),
    "button.home_aware_hallway_resume": s("unknown", { friendly_name: "Hallway resume" }),
    "binary_sensor.demo_hallway_motion": motion("Hall presence", false),
    "sensor.demo_hallway_temperature": temp("Hall temperature", 18.9),
    "binary_sensor.front_door": contact("Front door", "door", false),
    "binary_sensor.back_door": contact("Back door", "door", false),

    "light.office": light("Desk light", true, 200),
    "switch.home_aware_office_lighting": control("Office lighting", true),
    "sensor.home_aware_office_lighting": decision("Office lighting decision", "on", "Occupied. Holding 78% for work."),
    "button.home_aware_office_resume": s("unknown", { friendly_name: "Office resume" }),
    "binary_sensor.demo_office_motion": motion("Office presence", true),
    "sensor.demo_office_temperature": temp("Office temperature", 21.8),
    "sensor.office_co2": s("1040", { friendly_name: "Office CO₂", unit_of_measurement: "ppm", device_class: "carbon_dioxide" }),
    "binary_sensor.office_door": contact("Office door", "door", true),

    "light.bathroom": light("Bathroom light", false),
    "switch.home_aware_bathroom_lighting": control("Bathroom lighting", true),
    "sensor.home_aware_bathroom_lighting": decision("Bathroom lighting decision", "off", "Nobody here."),
    "button.home_aware_bathroom_resume": s("unknown", { friendly_name: "Bathroom resume" }),
    "binary_sensor.demo_bathroom_motion": motion("Bathroom presence", false),
    "sensor.demo_bathroom_temperature": temp("Bathroom temperature", 19.6),
    "sensor.demo_bathroom_humidity": s("71", { friendly_name: "Bathroom humidity", unit_of_measurement: "%", device_class: "humidity" }),
    "fan.bathroom_extract": s("on", { friendly_name: "Extractor fan" }),

    "light.laundry": light("Utility light", false),
    "switch.home_aware_laundry_lighting": control("Laundry lighting", false),
    "sensor.home_aware_laundry_lighting": decision("Laundry lighting decision", "off", "Lighting is off for this room."),
    "button.home_aware_laundry_resume": s("unknown", { friendly_name: "Laundry resume" }),
    "binary_sensor.demo_laundry_motion": motion("Utility presence", false),
    "sensor.demo_laundry_temperature": temp("Utility temperature", 17.4),

    "light.bedroom": light("Bedroom lamp", true, 26),
    "switch.home_aware_bedroom_lighting": control("Bedroom lighting", true),
    "switch.home_aware_bedroom_climate": control("Bedroom climate", true),
    "sensor.home_aware_bedroom_lighting": decision("Bedroom lighting decision", "night", "Sleeping. Lamp held at 10% and the landing stays dim."),
    "button.home_aware_bedroom_resume": s("unknown", { friendly_name: "Bedroom resume" }),
    "binary_sensor.demo_bedroom_motion": motion("Bedroom presence", true),
    "sensor.demo_bedroom_temperature": temp("Bedroom temperature", 18.2),
    "climate.upstairs": s("heat", { friendly_name: "Upstairs thermostat", current_temperature: 18.2, temperature: 18, hvac_action: "idle" }),
    "cover.bedroom_blind": s("closed", { friendly_name: "Bedroom blind", current_position: 0 }),
    "binary_sensor.bedroom_door": contact("Bedroom door", "door", false),
    "binary_sensor.bedroom_window": contact("Bedroom window", "window", false),

    "light.landing": light("Landing light", true, 20),
    "switch.home_aware_landing_lighting": control("Landing lighting", true),
    "sensor.home_aware_landing_lighting": decision("Landing lighting decision", "capped", "Bedroom is asleep and its door is shut; capped at 8%."),
    "button.home_aware_landing_resume": s("unknown", { friendly_name: "Landing resume" }),
    "binary_sensor.demo_landing_motion": motion("Landing presence", false),
    "sensor.demo_landing_temperature": temp("Landing temperature", 18.8),

    "light.shower": light("Shower light", false),
    "fan.shower_extract": s("off", { friendly_name: "Shower extractor" }),
    "sensor.shower_fan_firmware": s("2.1", { friendly_name: "Shower fan firmware" }),
    "light.nursery": light("Nursery lamp", false),
    "switch.home_aware_nursery_lighting": control("Nursery lighting", true),
    "sensor.home_aware_nursery_lighting": decision("Nursery lighting decision", "off", "Nobody here."),
    "button.home_aware_nursery_resume": s("unknown", { friendly_name: "Nursery resume" }),
    "binary_sensor.demo_nursery_motion": motion("Nursery presence", false),
    "sensor.demo_nursery_temperature": temp("Nursery temperature", 19.1),
    "sensor.nursery_co2": s("560", { friendly_name: "Nursery CO₂", unit_of_measurement: "ppm", device_class: "carbon_dioxide" }),
  };
}

export const ZONES = [
  { name: "Downstairs heat", rooms: ["living_room", "kitchen", "hallway", "office"], priority: "living_room", control: "switch.home_aware_living_room_climate", decision: null },
  { name: "Upstairs heat", rooms: ["bedroom", "landing", "nursery"], priority: "bedroom", control: "switch.home_aware_bedroom_climate", decision: null },
];
