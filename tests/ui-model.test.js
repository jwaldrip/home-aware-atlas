import test from "node:test";
import assert from "node:assert/strict";
import {
  centroid,
  pointInPolygon,
  roomAt,
  stories,
  storyBounds,
  draftFrom,
  putBody,
  validateDraft,
  setMembership,
  mergeProposals,
  confirmPlacements,
  placeEntity,
  setAnchor,
  anchorOptions,
  updateLink,
  addManualLink,
  removeManualLink,
  safeSplatPath,
  setNorth,
  windowBearing,
  compassWord,
  linkState,
  linkGeometry,
} from "../src/model.js";

// A tiny synthetic two-room layout: a square and a room with a slanted wall.
const model = {
  layout: {
    rooms: [
      { id: "lounge", name: "Lounge", label: "Lounge", story: 0, elevation: 0, floor: [[0, 0], [4, 0], [4, 3], [0, 3]], height: 2.5, area_m2: 12, volume_m3: 30 },
      { id: "den", name: "Den", label: "Den", story: 0, elevation: 0, floor: [[4, 0], [7, 0], [7, 3], [4.5, 3]], height: 2.5, area_m2: 8.25, volume_m3: 20.6 },
      { id: "attic", name: "Attic", label: "Attic", story: 1, elevation: 2.8, floor: [[0, 0], [4, 0], [4, 3], [0, 3]], height: 2, area_m2: 12, volume_m3: 24 },
    ],
    walls: [{ id: "w1", room: "lounge", a: [0, 0], b: [4, 0], height: 2.5 }],
    openings: [
      { id: "door_a", kind: "door", rooms: ["lounge", "den"], center: [4, 1, 1.5], normal: [1, 0, 0], width: 0.8, height: 2 },
      { id: "win_a", kind: "window", rooms: ["lounge", "outside"], center: [2, 1.4, 0], normal: [0, 0, -1], width: 1.2, height: 1.2 },
      { id: "arch", kind: "opening", rooms: ["den", "outside"], center: [7, 1, 1.5], normal: [1, 0, 0], width: 1.4, height: 2.1 },
    ],
    objects: [{ id: "sofa", room: "lounge", category: "sofa", center: [1, 0.4, 2], size: [2, 0.8, 0.9], yaw_deg: 0 }],
  },
};
const payload = () => ({
  revision: 4,
  model,
  membership: { lounge: "living", den: null },
  placements: [
    { entity_id: "light.lounge", room: "lounge", position: [2, 2.4, 1.5], anchor: null, status: "proposed", source: "rule" },
    { entity_id: "cover.lounge_blind", room: "lounge", position: [2, 1.4, 0.1], anchor: null, status: "proposed", source: "camera" },
  ],
  links: [
    { id: "door_a", rooms: ["lounge", "den"], kind: "door", enabled: true, contact: null },
    { id: "win_a", rooms: ["lounge", "outside"], kind: "window", enabled: true, contact: null },
    { id: "arch", rooms: ["den", "outside"], kind: "opening", enabled: true, contact: null },
  ],
  north_deg: 10,
  north_confirmed: false,
  active: false,
});

test("geometry: centroid, containment and story bounds", () => {
  assert.deepEqual(centroid([[0, 0], [4, 0], [4, 2], [0, 2]]), [2, 1]);
  assert.deepEqual(centroid([[0, 0], [0, 2], [4, 2], [4, 0]]), [2, 1], "either winding");
  assert.ok(pointInPolygon(4.6, 2.9, model.layout.rooms[1].floor), "inside the slanted room");
  assert.ok(!pointInPolygon(4.1, 2.9, model.layout.rooms[1].floor), "outside the slanted edge");
  assert.equal(roomAt({ model }, 0, 5, 1).id, "den");
  assert.equal(roomAt({ model }, 1, 5, 1), null, "a point over another story is not in a room");
  assert.deepEqual(stories({ model }), [0, 1]);
  const b = storyBounds({ model }, 0, 0);
  assert.deepEqual([b.minX, b.minZ, b.maxX, b.maxZ], [0, 0, 7, 3]);
});

test("draft: PUT body carries exactly the seven agreed fields and mapped rooms only", () => {
  const body = putBody(draftFrom(payload()));
  assert.deepEqual(Object.keys(body).sort(), ["active", "links", "membership", "north_confirmed", "north_deg", "placements", "revision"]);
  assert.deepEqual(body.membership, { lounge: "living" });
  assert.equal(body.revision, 4);
  assert.deepEqual(Object.keys(body.links[0]).sort(), ["contact", "enabled", "id", "kind", "rooms"]);
  assert.deepEqual(Object.keys(body.placements[0]).sort(), ["anchor", "entity_id", "position", "room", "source", "status"]);
});

test("draft: passages and stairs never carry a contact, doors and windows may", () => {
  let d = draftFrom(payload());
  d = updateLink(d, "door_a", { contact: "binary_sensor.den_door" });
  d = updateLink(d, "arch", { contact: "binary_sensor.anything" });
  const body = putBody(d);
  assert.equal(body.links.find((l) => l.id === "door_a").contact, "binary_sensor.den_door");
  assert.equal(body.links.find((l) => l.id === "arch").contact, null);
  const forced = { ...d, links: d.links.map((l) => (l.id === "arch" ? { ...l, contact: "binary_sensor.x" } : l)) };
  assert.equal(putBody(forced).links.find((l) => l.id === "arch").contact, null);
  assert.ok(validateDraft(forced, payload()).some((e) => /only doors and windows/.test(e)));
});

test("validate: duplicate area, duplicate entity, missing or repeated opening, bad manual link", () => {
  const p = payload();
  let d = setMembership(draftFrom(p), "den", "living");
  assert.ok(validateDraft(d, p).some((e) => /same area/.test(e)));
  d = draftFrom(p);
  d.placements.push({ ...d.placements[0] });
  assert.ok(validateDraft(d, p).some((e) => /placed twice/.test(e)));
  d = draftFrom(p);
  d.links = d.links.filter((l) => l.id !== "win_a");
  assert.ok(validateDraft(d, p).some((e) => /win_a must appear exactly once/.test(e)));
  d = draftFrom(p);
  d.links.push({ id: "extra", rooms: ["lounge", "den"], kind: "opening", enabled: true, contact: null });
  assert.ok(validateDraft(d, p).some((e) => /manual_/.test(e)));
  d = draftFrom(p);
  d.links.push({ id: "manual_9", rooms: ["lounge", "den"], kind: "door", enabled: true, contact: null });
  assert.ok(validateDraft(d, p).some((e) => /opening or stairs/.test(e)));
  assert.deepEqual(validateDraft(draftFrom(p), p), []);
});

test("validate: contact must be a door, window or opening binary sensor", () => {
  const p = payload();
  const states = {
    "binary_sensor.den_door": { state: "off", attributes: { device_class: "door" } },
    "binary_sensor.motion": { state: "off", attributes: { device_class: "motion" } },
  };
  assert.deepEqual(validateDraft(updateLink(draftFrom(p), "door_a", { contact: "binary_sensor.den_door" }), p, states), []);
  assert.ok(validateDraft(updateLink(draftFrom(p), "door_a", { contact: "binary_sensor.motion" }), p, states).some((e) => /not a door/.test(e)));
  assert.ok(validateDraft(updateLink(draftFrom(p), "door_a", { contact: "switch.lamp" }), p, states).some((e) => /not a binary sensor/.test(e)));
});

test("manual links: unique manual ids, only manual links can be removed", () => {
  let d = draftFrom(payload());
  d = addManualLink(d, "lounge", "den", "stairs");
  d = addManualLink(d, "lounge", "attic", "door");
  const ids = d.links.map((l) => l.id);
  assert.ok(ids.includes("manual_1") && ids.includes("manual_2"));
  assert.equal(d.links.find((l) => l.id === "manual_2").kind, "opening", "unknown kind falls back to opening");
  assert.equal(removeManualLink(d, "door_a").links.length, d.links.length, "a measured opening is never removed");
  assert.equal(removeManualLink(d, "manual_1").links.length, d.links.length - 1);
  assert.deepEqual(validateDraft(d, payload()), []);
});

test("proposals: confirmed and user placements survive a fresh /propose answer", () => {
  const kept = [
    { entity_id: "light.a", room: "lounge", position: [1, 2, 1], anchor: null, status: "confirmed", source: "rule" },
    { entity_id: "light.b", room: "lounge", position: [1, 2, 1], anchor: null, status: "proposed", source: "rule" },
    { entity_id: "light.c", room: "den", position: [5, 2, 1], anchor: null, status: "proposed", source: "user" },
  ];
  const fresh = [
    { entity_id: "light.a", room: "den", position: [9, 9, 9], anchor: null, status: "proposed", source: "rule" },
    { entity_id: "light.d", room: "den", position: [5, 2, 2], anchor: null, status: "proposed", source: "camera" },
  ];
  const merged = mergeProposals(kept, fresh);
  assert.deepEqual(merged.map((p) => p.entity_id), ["light.a", "light.c", "light.d"]);
  assert.equal(merged[0].room, "lounge", "a confirmed spot is not moved by a proposal");
});

test("placement: confirm per room or all, move by hand, anchor a blind to its exterior window", () => {
  const p = payload();
  let d = confirmPlacements(draftFrom(p), "den");
  assert.ok(d.placements.every((x) => x.status === "proposed"));
  d = confirmPlacements(d, "lounge");
  assert.ok(d.placements.every((x) => x.status === "confirmed"));
  d = placeEntity(draftFrom(p), "light.lounge", "den", [5.123456, 2.4, 1]);
  const moved = d.placements.find((x) => x.entity_id === "light.lounge");
  assert.deepEqual(moved, { entity_id: "light.lounge", room: "den", position: [5.123, 2.4, 1], anchor: null, status: "confirmed", source: "user" });

  const options = anchorOptions(p, "lounge");
  assert.equal(options[0].id, "win_a", "exterior windows are offered first");
  d = setAnchor(draftFrom(p), p, "cover.lounge_blind", "win_a");
  const blind = d.placements.find((x) => x.entity_id === "cover.lounge_blind");
  assert.equal(blind.anchor, "win_a");
  assert.deepEqual(blind.position, [2, 1.4, 0], "moved onto the window centre");
  assert.equal(blind.status, "confirmed");
  const d0 = draftFrom(p);
  assert.equal(setAnchor(d0, p, "cover.lounge_blind", "arch"), d0, "an anchor outside the room is ignored");
  assert.equal(setAnchor(d, p, "cover.lounge_blind", null).placements.find((x) => x.entity_id === "cover.lounge_blind").anchor, null);
  const bad = { ...d, placements: d.placements.map((x) => ({ ...x, anchor: "nowhere" })) };
  assert.ok(validateDraft(bad, p).some((e) => /unknown nowhere/.test(e)));
});

test("membership: changing or clearing a room's area drops its placements; save refuses unmapped placements", () => {
  const p = payload();
  let d = confirmPlacements(draftFrom(p), null);
  assert.equal(d.placements.length, 2);
  assert.equal(setMembership(d, "lounge", "living").placements.length, 2, "the same area keeps them");
  assert.equal(setMembership(d, "lounge", "kitchen_area").placements.length, 0, "a new area drops confirmed devices of the old one");
  assert.equal(setMembership(d, "lounge", null).placements.length, 0, "unmapping drops them too");
  assert.equal(setMembership(d, "den", "den_area").placements.length, 2, "other rooms are untouched");
  const orphan = { ...d, membership: {} };
  assert.ok(validateDraft(orphan, p).some((e) => /not mapped to an area/.test(e)));
});

test("north: any change to the bearing withdraws the confirmation", () => {
  let d = { ...draftFrom(payload()), north_deg: 10, north_confirmed: true };
  assert.equal(setNorth(d, 10).north_confirmed, true, "same bearing keeps it");
  assert.equal(setNorth(d, 370).north_confirmed, true, "370 is 10");
  d = setNorth(d, 12);
  assert.deepEqual([d.north_deg, d.north_confirmed], [12, false]);
  assert.equal(setNorth(d, -90).north_deg, 270);
});

test("link state: disabled, open passage, unknown door, contact on and off", () => {
  assert.equal(linkState({ kind: "door", enabled: false }, {}), "disabled");
  assert.equal(linkState({ kind: "opening", enabled: true }, {}), "open");
  assert.equal(linkState({ kind: "stairs", enabled: true }, {}), "open");
  assert.equal(linkState({ kind: "door", enabled: true, contact: null }, {}), "unknown");
  assert.equal(linkState({ kind: "door", enabled: true, contact: "b.d" }, { "b.d": { state: "unavailable" } }), "unknown");
  assert.equal(linkState({ kind: "door", enabled: true, contact: "b.d" }, { "b.d": { state: "on" } }), "open");
  assert.equal(linkState({ kind: "window", enabled: true, contact: "b.d" }, { "b.d": { state: "off" } }), "closed");
});

test("manual links draw between room centres; measured ones use the opening", () => {
  const p = payload();
  assert.equal(linkGeometry(p, p.links[0]).kind, "measured");
  const g = linkGeometry(p, { id: "manual_1", rooms: ["lounge", "den"], kind: "opening" });
  assert.equal(g.kind, "manual");
  assert.deepEqual(g.from, [2, 1.5]);
});

test("splat path: only the same-origin private path for the current revision", () => {
  assert.equal(safeSplatPath("/api/home_aware/atlas/scene.splat?rev=4", 4), "/api/home_aware/atlas/scene.splat?rev=4");
  assert.equal(safeSplatPath("/api/home_aware/atlas/scene.splat?rev=3", 4), null, "stale revision");
  assert.equal(safeSplatPath("https://elsewhere.example/api/home_aware/atlas/scene.splat?rev=4", 4), null);
  assert.equal(safeSplatPath("//elsewhere.example/api/home_aware/atlas/scene.splat?rev=4", 4), null);
  assert.equal(safeSplatPath("/api/home_aware/atlas/scene.splat?rev=4&x=1", 4), null);
  assert.equal(safeSplatPath(null, 4), null);
});

test("window bearing follows the bundle formula", () => {
  // north_deg is the bearing of local -Z, so a window facing -Z faces north_deg.
  assert.equal(windowBearing(30, 0, -1), 30);
  assert.equal(windowBearing(0, 1, 0), 90);
  assert.equal(windowBearing(350, 0, 1), 170);
  assert.equal(compassWord(windowBearing(0, -1, 0)), "W");
});
