// Synthetic Atlas payload, live states and standard .splat bytes for scene tests and the
// browser harness. All names and devices are invented; no household data.
import { encodeSplat } from '../src/scene/splat.js';

export const LIVING = [[-4, -2], [0, -2], [0, 2], [-4, 2]];
export const KITCHEN = [[0, -2], [4, -2], [4, 2], [0, 2]];

export function syntheticModel() {
  return {
    format: 'home-aware-atlas',
    version: 1,
    synthetic: true,
    generator: 'scene-fixtures',
    created: '2026-12-19T00:00:00Z',
    north_deg: 0,
    north_source: 'none',
    bounds: { min: [-4, 0, -2], max: [4, 2.6, 2] },
    layout: {
      rooms: [
        { id: 'living', name: 'Living room', label: 'Living room', story: 0, elevation: 0, floor: LIVING, height: 2.6, area_m2: 16, volume_m3: 41.6 },
        { id: 'kitchen', name: 'Kitchen', label: 'Kitchen', story: 0, elevation: 0, floor: KITCHEN, height: 2.6, area_m2: 16, volume_m3: 41.6 },
      ],
      walls: [
        { id: 'w_l_n', room: 'living', a: [-4, -2], b: [0, -2], height: 2.6 },
        { id: 'w_l_e', room: 'living', a: [0, -2], b: [0, 2], height: 2.6 },
        { id: 'w_l_s', room: 'living', a: [0, 2], b: [-4, 2], height: 2.6 },
        { id: 'w_l_w', room: 'living', a: [-4, 2], b: [-4, -2], height: 2.6 },
        { id: 'w_k_n', room: 'kitchen', a: [0, -2], b: [4, -2], height: 2.6 },
        { id: 'w_k_e', room: 'kitchen', a: [4, -2], b: [4, 2], height: 2.6 },
        { id: 'w_k_s', room: 'kitchen', a: [4, 2], b: [0, 2], height: 2.6 },
      ],
      openings: [
        { id: 'door_lk', kind: 'door', rooms: ['living', 'kitchen'], center: [0, 1, 0.8], normal: [1, 0, 0], width: 0.9, height: 2 },
        { id: 'front_door', kind: 'door', rooms: ['living', 'outside'], center: [-4, 1, 1], normal: [-1, 0, 0], width: 0.95, height: 2.05 },
        { id: 'kitchen_window', kind: 'window', rooms: ['kitchen', 'outside'], center: [4, 1.45, 0], normal: [1, 0, 0], width: 1.3, height: 1.1 },
      ],
      objects: [
        { id: 'sofa', room: 'living', category: 'sofa', center: [-2.6, 0.4, 1.35], size: [2.1, 0.8, 0.9], yaw_deg: 0 },
        { id: 'table', room: 'living', category: 'table', center: [-2, 0.37, -0.9], size: [1.2, 0.74, 0.8], yaw_deg: 0 },
        { id: 'counter', room: 'kitchen', category: 'storage', center: [2.5, 0.45, -1.68], size: [2.6, 0.9, 0.62], yaw_deg: 0 },
        { id: 'island', room: 'kitchen', category: 'table', center: [2.1, 0.45, 0.6], size: [1.6, 0.9, 0.9], yaw_deg: 15 },
      ],
    },
    light_hints: [],
    splat: { file: 'scene.splat', count: 0, sha256: '0'.repeat(64) },
  };
}

export function syntheticAtlas(overrides = {}) {
  return {
    revision: 3,
    model: syntheticModel(),
    membership: { living: 'living_room', kitchen: 'kitchen' },
    placements: [
      { entity_id: 'light.living_ceiling', room: 'living', position: [-2, 2.55, 0], anchor: null, status: 'confirmed', source: 'rule' },
      { entity_id: 'light.living_lamp', room: 'living', position: [-3.6, 1.2, 1.75], anchor: 'sofa', status: 'proposed', source: 'camera' },
      { entity_id: 'light.kitchen_pendants', room: 'kitchen', position: [2.1, 2.2, 0.6], anchor: 'island', status: 'confirmed', source: 'user' },
      { entity_id: 'climate.living', room: 'living', position: [-0.15, 1.5, -1.2], anchor: null, status: 'confirmed', source: 'rule' },
      { entity_id: 'sensor.demo_kitchen_temperature', room: 'kitchen', position: [3.9, 1.5, -1.0], anchor: null, status: 'confirmed', source: 'rule' },
      { entity_id: 'binary_sensor.demo_kitchen_motion', room: 'kitchen', position: [3.8, 2.4, 1.8], anchor: null, status: 'confirmed', source: 'rule' },
      { entity_id: 'fan.kitchen_hood', room: 'kitchen', position: [2.5, 1.9, -1.75], anchor: 'counter', status: 'confirmed', source: 'rule' },
    ],
    links: [
      { id: 'door_lk', rooms: ['living', 'kitchen'], kind: 'door', enabled: true, contact: null },
      { id: 'front_door', rooms: ['living', 'outside'], kind: 'door', enabled: true, contact: 'binary_sensor.front_door' },
      { id: 'kitchen_window', rooms: ['kitchen', 'outside'], kind: 'window', enabled: true, contact: 'binary_sensor.kitchen_window' },
      { id: 'manual_pass', rooms: ['living', 'kitchen'], kind: 'opening', enabled: false, contact: null },
    ],
    north_deg: 0,
    north_confirmed: false,
    active: false,
    rooms: {
      living_room: {
        title: 'Living room',
        occupancy: 'binary_sensor.living_occupancy',
        decisions: { lighting: 'select.living_lighting_decision' },
        controls: { lighting: 'switch.living_auto_lighting' },
        resume: null,
        devices: { lights: ['light.living_ceiling', 'light.living_lamp'], climate: 'climate.living' },
        airspace: null,
      },
      kitchen: {
        title: 'Kitchen',
        occupancy: 'binary_sensor.demo_kitchen_motion',
        decisions: {},
        controls: {},
        resume: null,
        devices: { lights: 'light.kitchen_pendants', fan: 'fan.kitchen_hood' },
        airspace: null,
      },
    },
    zones: [],
    recent: [],
    splat_url: '/api/home_aware/atlas/scene.splat?rev=3',
    ...overrides,
  };
}

export function syntheticStates(overrides = {}) {
  const s = (state, attributes = {}) => ({ state, attributes });
  return {
    'light.living_ceiling': s('on', { friendly_name: 'Living ceiling', brightness: 178 }),
    'light.living_lamp': s('off', { friendly_name: 'Reading lamp' }),
    'light.kitchen_pendants': s('on', { friendly_name: 'Island pendants', brightness: 255 }),
    'climate.living': s('heat', { friendly_name: 'Living thermostat', hvac_action: 'heating', current_temperature: 20.5, temperature: 21 }),
    'sensor.demo_kitchen_temperature': s('21.8', { friendly_name: 'Kitchen temperature', device_class: 'temperature', unit_of_measurement: '°C' }),
    'binary_sensor.demo_kitchen_motion': s('on', { friendly_name: 'Kitchen motion', device_class: 'motion' }),
    'binary_sensor.living_occupancy': s('on', { friendly_name: 'Living presence', device_class: 'occupancy' }),
    'fan.kitchen_hood': s('off', { friendly_name: 'Range hood' }),
    'binary_sensor.front_door': s('off', { friendly_name: 'Front door', device_class: 'door' }),
    'binary_sensor.kitchen_window': s('on', { friendly_name: 'Kitchen window', device_class: 'window' }),
    'select.living_lighting_decision': s('dim', { friendly_name: 'Living lighting decision' }),
    'switch.living_auto_lighting': s('on', { friendly_name: 'Living automatic lighting' }),
    ...overrides,
  };
}

// --- Synthetic Gaussian scene --------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const S = Math.SQRT1_2;
// Quaternions (w,x,y,z) that turn local +Z into each surface normal.
const FACING = {
  up: [S, -S, 0, 0],
  '+z': [1, 0, 0, 0],
  '-z': [0, 0, 1, 0],
  '+x': [S, 0, S, 0],
  '-x': [S, 0, -S, 0],
};

/**
 * Records for a small two-room scene: wood and tile floors, painted walls facing inward,
 * a window, a door, a sofa and a kitchen counter. density scales the sample spacing.
 */
export function syntheticSplatRecords(density = 1) {
  const rand = rng(20261219);
  const out = [];
  const jitter = (c, amt) => Math.max(0, Math.min(255, Math.round(c + (rand() - 0.5) * amt)));
  const push = (center, scale, color, facing) => out.push({
    center, scale, rotation: FACING[facing] ?? [1, 0, 0, 0],
    color: [jitter(color[0], 18), jitter(color[1], 18), jitter(color[2], 18), color[3] ?? 235],
  });
  const step = 0.11 / density;

  // Floors.
  for (let x = -4 + step / 2; x < 4; x += step) {
    for (let z = -2 + step / 2; z < 2; z += step) {
      const kitchen = x > 0;
      let c;
      if (kitchen) {
        const grout = (Math.abs(((x * 2.5) % 1)) < 0.08) || (Math.abs(((z * 2.5) % 1)) < 0.08);
        c = grout ? [150, 150, 146] : [222, 220, 212];
      } else {
        const plank = Math.floor((z + 2) / 0.22) % 2;
        c = plank ? [176, 132, 90] : [160, 118, 80];
      }
      push([x, 0.003, z], [step * 0.62, step * 0.62, 0.004], c, 'up');
    }
  }

  // Walls: inward-facing thin splats. Shared wall is painted on both sides.
  const wall = (from, to, along, fixed, facing, color, offset = 0) => {
    for (let t = from + step / 2; t < to; t += step) {
      for (let y = step / 2; y < 2.6; y += step) {
        const center = along === 'x' ? [t, y, fixed + offset] : [fixed + offset, y, t];
        let c = color;
        if (facing === '-x' && fixed === 4 && Math.abs(t) < 0.65 && y > 0.9 && y < 2.0) c = [196, 224, 244, 245];
        if (facing === '+x' && fixed === -4 && Math.abs(t - 1) < 0.47 && y < 2.05) c = [128, 92, 62, 250];
        if (Math.abs(t - 0.8) < 0.45 && Math.abs(fixed) < 1e-6 && y < 2.0) c = [138, 100, 68, 250];
        const sc = along === 'x' ? [step * 0.62, step * 0.62, 0.005] : [step * 0.62, step * 0.62, 0.005];
        push(center, sc, c, facing);
      }
    }
  };
  const livingWall = [236, 230, 219];
  const kitchenWall = [198, 212, 192];
  wall(-4, 0, 'x', -2, '+z', livingWall, 0.01);
  wall(-4, 0, 'x', 2, '-z', livingWall, -0.01);
  wall(-2, 2, 'z', -4, '+x', livingWall, 0.01);
  wall(-2, 2, 'z', 0, '-x', livingWall, -0.01);
  wall(0, 4, 'x', -2, '+z', kitchenWall, 0.01);
  wall(0, 4, 'x', 2, '-z', kitchenWall, -0.01);
  wall(-2, 2, 'z', 4, '-x', kitchenWall, -0.01);
  wall(-2, 2, 'z', 0, '+x', kitchenWall, 0.01);

  // Furniture: soft isotropic blobs.
  const box = (center, size, color, s = 0.07) => {
    const n = Math.max(8, Math.round((size[0] * size[1] + size[1] * size[2] + size[0] * size[2]) * 90 * density));
    for (let i = 0; i < n; i++) {
      const p = [0, 1, 2].map((k) => center[k] + (rand() - 0.5) * size[k]);
      const face = Math.floor(rand() * 3);
      p[face] = center[face] + (rand() < 0.5 ? -0.5 : 0.5) * size[face];
      push(p, [s, s, s], color);
    }
  };
  box([-2.6, 0.4, 1.35], [2.1, 0.8, 0.9], [52, 88, 104]);
  box([-2, 0.37, -0.9], [1.2, 0.74, 0.8], [120, 84, 54]);
  box([2.5, 0.45, -1.68], [2.6, 0.9, 0.62], [70, 72, 76]);
  box([2.1, 0.45, 0.6], [1.6, 0.9, 0.9], [236, 236, 232]);
  return out;
}

export function syntheticSplat(density = 1) {
  return encodeSplat(syntheticSplatRecords(density));
}

/** A large random splat for sort timing (count records). */
export function stressSplat(count) {
  const rand = rng(7);
  const records = new Array(count);
  for (let i = 0; i < count; i++) {
    records[i] = {
      center: [(rand() - 0.5) * 8, rand() * 2.6, (rand() - 0.5) * 4],
      scale: [0.01 + rand() * 0.03, 0.01 + rand() * 0.03, 0.004],
      color: [rand() * 255, rand() * 255, rand() * 255, 200],
      rotation: [rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5],
    };
  }
  return encodeSplat(records);
}
