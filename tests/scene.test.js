// Layout extraction, layer mapping and camera framing for the 3D views.
// Run: node --test tests/scene*.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameBox, framePoints, projectPoint, VIEWS } from '../src/scene/camera.js';
import { describe, layerOf, litLights, markersFor, roomTints } from '../src/scene/layers.js';
import { buildLayout, pointInPolygon, polygonCentroid } from '../src/scene/layout.js';
import { syntheticAtlas, syntheticStates } from './scene-fixtures.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('centroid works for either winding and concave rooms', () => {
  assert.deepEqual(polygonCentroid([[0, 0], [2, 0], [2, 2], [0, 2]]), [1, 1]);
  assert.deepEqual(polygonCentroid([[0, 2], [2, 2], [2, 0], [0, 0]]), [1, 1]);
  const L = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]];
  const [cx, cz] = polygonCentroid(L);
  assert.ok(pointInPolygon(cx, cz, L) || cx < 1.6, 'L centroid is near the corner');
});

test('builds the visible story with outward wall normals and opening orientation', () => {
  const layout = buildLayout(syntheticAtlas(), 0);
  assert.deepEqual(layout.stories, [0]);
  assert.equal(layout.rooms.length, 2);
  assert.equal(layout.clipY, null);
  assert.equal(layout.roomById.get('living').area, 'living_room');
  const north = layout.walls.find((w) => w.id === 'w_l_n');
  assert.deepEqual(north.outward.map((v) => Math.round(v) + 0), [0, -1]);
  const shared = layout.walls.find((w) => w.id === 'w_l_e');
  assert.deepEqual(shared.outward.map((v) => Math.round(v) + 0), [1, 0]);
  const win = layout.openings.find((o) => o.id === 'kitchen_window');
  close(win.yaw, Math.PI / 2);
  assert.deepEqual(layout.bounds, { min: [-4, 0, -2], max: [4, 2.6, 2] });
  const manual = layout.links.find((l) => l.id === 'manual_pass');
  assert.equal(manual.manual, true);
  assert.equal(manual.enabled, false);
  assert.deepEqual(manual.position, [0, 1.1, 0]);
});

test('multi-story models filter rooms and clip everything outside the current slab', () => {
  const atlas = syntheticAtlas();
  atlas.model.layout.rooms.push({ id: 'loft', name: 'Loft', label: 'Loft', story: 1, elevation: 2.9, floor: [[-4, -2], [0, -2], [0, 2], [-4, 2]], height: 2.4, area_m2: 16, volume_m3: 38.4 });
  atlas.model.layout.walls.push({ id: 'w_loft', room: 'loft', a: [-4, -2], b: [0, -2], height: 2.4 });
  atlas.placements.push({ entity_id: 'light.loft', room: 'loft', position: [-2, 5, 0], anchor: null, status: 'confirmed', source: 'rule' });
  const ground = buildLayout(atlas, 0);
  assert.deepEqual(ground.stories, [0, 1]);
  assert.deepEqual(ground.rooms.map((r) => r.id), ['living', 'kitchen']);
  assert.deepEqual(ground.clipY, [-0.25, 2.65]);
  const upper = buildLayout(atlas, 1);
  assert.deepEqual(upper.rooms.map((r) => r.id), ['loft']);
  assert.deepEqual(upper.walls.map((w) => w.id), ['w_loft']);
  close(upper.clipY[0], 2.65); close(upper.clipY[1], 5.35);
  assert.equal(buildLayout(atlas, 7).story, 0, 'unknown story falls back to the lowest');
  const states = { 'light.loft': { state: 'on', attributes: {} } };
  assert.ok(!markersFor('lights', atlas, ground, states).some((m) => m.entity === 'light.loft'));
  assert.ok(markersFor('lights', atlas, upper, states).some((m) => m.entity === 'light.loft'));
});

test('empty or missing models build nothing', () => {
  assert.equal(buildLayout(null).rooms.length, 0);
  assert.equal(buildLayout({ model: null }).bounds, null);
  assert.deepEqual(markersFor('lights', {}, buildLayout(null), {}), []);
});

test('classifies entities into layers by domain and device class', () => {
  const st = syntheticStates();
  assert.equal(layerOf('light.x'), 'lights');
  assert.equal(layerOf('climate.x'), 'climate');
  assert.equal(layerOf('sensor.demo_kitchen_temperature', st['sensor.demo_kitchen_temperature']), 'climate');
  assert.equal(layerOf('sensor.co2', { attributes: { device_class: 'carbon_dioxide' } }), 'air');
  assert.equal(layerOf('binary_sensor.demo_kitchen_motion', st['binary_sensor.demo_kitchen_motion']), 'occupancy');
  assert.equal(layerOf('binary_sensor.front_door', st['binary_sensor.front_door']), 'openings');
  assert.equal(layerOf('sensor.power', { attributes: { device_class: 'power' } }), null);
});

test('describes live state with tones and readable status', () => {
  const st = syntheticStates();
  assert.deepEqual(describe('light.living_ceiling', st['light.living_ceiling']).status, 'On, 70%');
  assert.equal(describe('light.living_lamp', st['light.living_lamp']).tone, 'off');
  const c = describe('climate.living', st['climate.living']);
  assert.equal(c.tone, 'heat'); assert.equal(c.value, '20.5°');
  assert.equal(describe('sensor.demo_kitchen_temperature', st['sensor.demo_kitchen_temperature']).value, '21.8°');
  assert.equal(describe('binary_sensor.kitchen_window', st['binary_sensor.kitchen_window']).tone, 'open');
  assert.equal(describe('light.gone', undefined).tone, 'unknown');
  assert.equal(describe('light.gone', { state: 'unavailable', attributes: {} }).status, 'Unavailable');
});

test('markers per layer come from placements, links and room-level entities', () => {
  const atlas = syntheticAtlas();
  const layout = buildLayout(atlas, 0);
  const st = syntheticStates();
  const ids = (layer) => markersFor(layer, atlas, layout, st).map((m) => m.key).sort();
  assert.deepEqual(ids('lights'), ['light.kitchen_pendants', 'light.living_ceiling', 'light.living_lamp']);
  assert.deepEqual(ids('climate'), ['climate.living', 'sensor.demo_kitchen_temperature']);
  assert.deepEqual(ids('air'), ['fan.kitchen_hood']);
  assert.deepEqual(ids('occupancy'), ['binary_sensor.demo_kitchen_motion', 'binary_sensor.living_occupancy']);
  assert.deepEqual(ids('openings'), ['link:door_lk', 'link:front_door', 'link:kitchen_window', 'link:manual_pass']);
  assert.deepEqual(ids('automation'), ['select.living_lighting_decision', 'switch.living_auto_lighting']);

  const openings = markersFor('openings', atlas, layout, st);
  const front = openings.find((m) => m.link === 'front_door');
  assert.equal(front.entity, 'binary_sensor.front_door');
  assert.equal(front.tone, 'closed');
  assert.deepEqual(front.position, [-4, 1, 1]);
  const inner = openings.find((m) => m.link === 'door_lk');
  assert.equal(inner.entity, null);
  assert.equal(inner.tone, 'unknown');
  assert.match(inner.name, /between Living room and Kitchen/);
  assert.equal(openings.find((m) => m.link === 'manual_pass').tone, 'disabled');

  const lamp = markersFor('lights', atlas, layout, st).find((m) => m.key === 'light.living_lamp');
  assert.equal(lamp.proposed, true);
  const auto = markersFor('automation', atlas, layout, st);
  assert.notDeepEqual(auto[0].position, auto[1].position, 'room-level markers do not overlap');
});

test('room tints follow live state per layer', () => {
  const atlas = syntheticAtlas();
  const layout = buildLayout(atlas, 0);
  const st = syntheticStates();
  const lights = roomTints('lights', atlas, layout, st);
  close(lights.get('living').strength, 178 / 255);
  assert.equal(lights.get('kitchen').strength, 1);
  const off = roomTints('lights', atlas, layout, syntheticStates({ 'light.living_ceiling': { state: 'off', attributes: {} } }));
  assert.equal(off.has('living'), false);
  assert.equal(roomTints('climate', atlas, layout, st).get('living').tone, 'heat');
  assert.equal(roomTints('occupancy', atlas, layout, st).size, 2);
  assert.equal(roomTints('air', atlas, layout, st).size, 0);
  const lit = litLights(atlas, layout, st, 6);
  assert.deepEqual(lit.map((l) => l.entity), ['light.kitchen_pendants', 'light.living_ceiling']);
});

test('framing keeps every box corner inside the view at desktop and phone aspects', () => {
  const box = { min: [-4, 0, -2], max: [4, 2.6, 2] };
  for (const aspect of [1280 / 520, 390 / 420, 0.5]) {
    for (const v of [VIEWS.dollhouse, VIEWS.photo, VIEWS.top]) {
      const f = frameBox(box, v, aspect);
      const m = viewProjection(f.position, f.target, v.fov, aspect);
      for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) {
        const p = projectPoint([x, y, z], m, 100, 100);
        assert.ok(p && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100, `corner ${[x, y, z]} out of view at aspect ${aspect}`);
      }
    }
  }
});

test('an L-shaped plan is framed by its outline, centered, and fills more than its bounding box would', () => {
  const L = [[0, 0], [9, 0], [9, 4], [4, 4], [4, 10], [0, 10]];
  const pts = L.flatMap(([x, z]) => [[x, 0, z], [x, 2.6, z]]);
  const aspect = 1280 / 560;
  const v = VIEWS.photo;
  const f = framePoints(pts, v, aspect, 1);
  const m = viewProjection(f.position, f.target, v.fov, aspect);
  const s = pts.map((p) => projectPoint(p, m, 1280, 560));
  const xs = s.map((q) => q.x), ys = s.map((q) => q.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  assert.ok(x0 >= -0.5 && x1 <= 1280.5 && y0 >= -0.5 && y1 <= 560.5, 'every outline point is in view');
  // Centered in view-angle space; perspective leaves a few pixels of asymmetry on the slack axis.
  assert.ok(Math.abs(x0 - (1280 - x1)) < 0.05 * 1280 && Math.abs(y0 - (560 - y1)) < 0.05 * 560, `projected extent is centered: ${[x0, x1, y0, y1].map(Math.round)}`);
  assert.ok(Math.min(x0, y0, 1280 - x1, 560 - y1) < 1, 'one side touches the frame edge');
  const box = frameBox({ min: [0, 0, 0], max: [9, 2.6, 10] }, v, aspect, 1);
  assert.ok(f.distance < box.distance, `outline fit ${f.distance.toFixed(2)} is closer than box fit ${box.distance.toFixed(2)}`);
});

test('projection returns null behind the camera', () => {
  const m = viewProjection([0, 0, 5], [0, 0, 0], 50, 1);
  assert.equal(projectPoint([0, 0, 10], m, 100, 100), null);
  const p = projectPoint([0, 0, 0], m, 100, 100);
  close(p.x, 50); close(p.y, 50);
});

function viewProjection(eye, target, fovDeg, aspect) {
  const f = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const fl = Math.hypot(...f); const fw = f.map((v) => v / fl);
  const up = Math.abs(fw[1]) > 0.999 ? [0, 0, -1] : [0, 1, 0];
  const r = [fw[1] * up[2] - fw[2] * up[1], fw[2] * up[0] - fw[0] * up[2], fw[0] * up[1] - fw[1] * up[0]];
  const rl = Math.hypot(...r); const rr = r.map((v) => v / rl);
  const u = [rr[1] * fw[2] - rr[2] * fw[1], rr[2] * fw[0] - rr[0] * fw[2], rr[0] * fw[1] - rr[1] * fw[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const V = [rr[0], u[0], -fw[0], 0, rr[1], u[1], -fw[1], 0, rr[2], u[2], -fw[2], 0, -dot(rr, eye), -dot(u, eye), dot(fw, eye), 1];
  const near = 0.05, far = 500, t = 1 / Math.tan((fovDeg * Math.PI) / 360);
  const P = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rI = 0; rI < 4; rI++) for (let k = 0; k < 4; k++) out[c * 4 + rI] += P[k * 4 + rI] * V[c * 4 + k];
  return out;
}
