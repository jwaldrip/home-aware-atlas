import test from "node:test";
import assert from "node:assert/strict";
import { AtlasClient, AtlasError, MAX_ARCHIVE } from "../src/api.js";
import { demoArchiveBytes } from "../docs/demo/adapter.js";

function fakeHass(handler) {
  const calls = [];
  return {
    calls,
    hass: {
      async fetchWithAuth(path, init) {
        calls.push({ path, init });
        return handler(path, init);
      },
    },
  };
}
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("api: every request goes through fetchWithAuth on the private same-origin path", async () => {
  const { hass, calls } = fakeHass(() => json(200, { revision: 0, model: null }));
  const client = new AtlasClient(() => hass);
  assert.deepEqual(await client.get(), { revision: 0, model: null });
  assert.equal(calls[0].path, "/api/home_aware/atlas");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.cache, "no-store");
});

test("api: import posts raw bytes with the revision; oversized archives never leave the browser", async () => {
  const { hass, calls } = fakeHass(() => json(200, { revision: 1 }));
  const client = new AtlasClient(() => hass);
  const bytes = demoArchiveBytes();
  const file = new File([bytes], "demo.haatlas");
  await client.importArchive(file, 4);
  assert.equal(calls[0].path, "/api/home_aware/atlas?rev=4");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["Content-Type"], "application/octet-stream");
  assert.equal(calls[0].init.body.byteLength, bytes.length);
  const big = { size: MAX_ARCHIVE + 1, arrayBuffer: async () => new ArrayBuffer(0) };
  await assert.rejects(client.importArchive(big, 4), (e) => e instanceof AtlasError && e.status === 413);
  assert.equal(calls.length, 1);
});

test("api: propose, save and delete use the agreed shapes", async () => {
  const { hass, calls } = fakeHass((path, init) => (init.method === "DELETE" ? new Response(null, { status: 204 }) : json(200, { placements: [] })));
  const client = new AtlasClient(() => hass);
  await client.propose(3, { a: "x" });
  assert.equal(calls[0].path, "/api/home_aware/atlas/propose");
  assert.deepEqual(JSON.parse(calls[0].init.body), { revision: 3, membership: { a: "x" } });
  await client.save({ revision: 3 });
  assert.equal(calls[1].init.method, "PUT");
  await client.remove(3);
  assert.equal(calls[2].path, "/api/home_aware/atlas?rev=3");
});

test("api: stale, denied and server errors carry their meaning", async () => {
  const cases = [
    [409, { error: "stale revision" }, (e) => e.stale && /stale revision/.test(e.message)],
    [403, { error: "admin only" }, (e) => e.denied && !e.stale],
    [401, {}, (e) => e.denied],
    [500, "not json", (e) => !e.denied && /500/.test(e.message)],
  ];
  for (const [status, body, check] of cases) {
    const { hass } = fakeHass(() => (typeof body === "string" ? new Response(body, { status }) : json(status, body)));
    await assert.rejects(new AtlasClient(() => hass).get(), (e) => e instanceof AtlasError && check(e));
  }
  await assert.rejects(new AtlasClient(() => ({})).get(), (e) => e instanceof AtlasError && e.status === 0);
});

test("api: the scene downloads only from the expected private path", async () => {
  const { hass, calls } = fakeHass(() => new Response(new Uint8Array(64)));
  const client = new AtlasClient(() => hass);
  const buf = await client.splat("/api/home_aware/atlas/scene.splat?rev=7", 7);
  assert.equal(buf.byteLength, 64);
  await assert.rejects(client.splat("https://evil.example/scene.splat", 7));
  await assert.rejects(client.splat("/api/home_aware/atlas/scene.splat?rev=6", 7));
  assert.equal(calls.length, 1);
});
