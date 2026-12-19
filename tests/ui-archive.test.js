import test from "node:test";
import assert from "node:assert/strict";
import { checkAtlasArchive, preflightAtlasFile, ArchiveError } from "../src/archive.js";
import { AtlasClient, AtlasError } from "../src/api.js";
import { demoArchiveBytes } from "../docs/demo/adapter.js";

const enc = new TextEncoder();

/**
 * Minimal stored-ZIP writer for building good and hostile archives.
 * entries: [{ name, data, listed = true, localName }]; `gap` inserts junk
 * bytes before the entry's local header.
 */
function zip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  let listed = 0;
  for (const e of entries) {
    if (e.gap) {
      chunks.push(new Uint8Array(e.gap));
      offset += e.gap;
    }
    const data = typeof e.data === "string" ? enc.encode(e.data) : e.data;
    const n = enc.encode(e.localName ?? e.name);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, n.length, true);
    chunks.push(new Uint8Array(h.buffer), n, data);
    if (e.listed !== false) {
      const cn = enc.encode(e.name);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint32(20, data.length, true);
      c.setUint32(24, data.length, true);
      c.setUint16(28, cn.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), cn);
      listed++;
    }
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, listed, true);
  end.setUint16(10, listed, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
}

const atlas = { name: "atlas.json", data: '{"format":"home-aware-atlas"}' };
const splat = { name: "scene.splat", data: new Uint8Array(64) };
const refuses = (buf, pattern, name) => assert.throws(() => checkAtlasArchive(buf, name), (e) => e instanceof ArchiveError && pattern.test(e.message));

test("archive: atlas.json alone, or with scene.splat, passes", () => {
  assert.deepEqual(checkAtlasArchive(zip([atlas])).names, ["atlas.json"]);
  assert.deepEqual(checkAtlasArchive(zip([atlas, splat]), "home.haatlas").names, ["atlas.json", "scene.splat"]);
  assert.deepEqual(checkAtlasArchive(demoArchiveBytes().buffer, "terrace.haatlas").names, ["atlas.json"], "the demo's archive is genuine");
});

test("archive: raw scans and camera frames are refused before upload", () => {
  refuses(zip([atlas]), /raw scan/, "walk.hascan.zip");
  refuses(zip([atlas]), /Choose a \.haatlas/, "walk.zip");
  refuses(zip([atlas, { name: "frames/f0001.jpg", data: "jpeg" }]), /only hold atlas\.json and scene\.splat/);
  refuses(zip([{ name: "scan.json", data: "{}" }]), /only hold/);
  refuses(zip([splat]), /no atlas\.json/);
});

test("archive: hidden, duplicated or mismatched members are refused", () => {
  refuses(zip([atlas, { name: "frames/f0001.jpg", data: "jpeg", listed: false }]), /unlisted data|directory/);
  refuses(zip([{ name: "frames/f0001.jpg", data: "jpeg", listed: false }, atlas]), /unlisted data/);
  refuses(zip([atlas, { ...splat, gap: 8 }]), /unlisted data/);
  refuses(zip([atlas, { ...atlas }]), /twice/);
  refuses(zip([{ ...atlas, localName: "frames/a.jpg" }]), /disagree/);
  refuses(new Uint8Array([0x50, 0x4b, 5, 6, ...new Array(18).fill(0)]).buffer, /only hold|nothing else/);
  refuses(enc.encode("not a zip at all, just text").buffer, /not a \.haatlas/);
  const tampered = new Uint8Array(zip([atlas]));
  tampered[tampered.length - 22 + 16] += 1; // central directory offset off by one
  refuses(tampered.buffer, /directory/);
});

test("archive: the client never sends a request for a refused file", async () => {
  const calls = [];
  const hass = { fetchWithAuth: async (...a) => (calls.push(a), new Response("{}")) };
  const client = new AtlasClient(() => hass);
  const raw = new File([zip([atlas, { name: "frames/f0001.jpg", data: "jpeg" }])], "walk.haatlas");
  await assert.rejects(client.importArchive(raw, 0), (e) => e instanceof AtlasError && /only hold/.test(e.message));
  await assert.rejects(client.importArchive(new File([zip([atlas])], "walk.hascan.zip"), 0), (e) => e instanceof AtlasError && /raw scan/.test(e.message));
  assert.equal(calls.length, 0);
  await client.importArchive(new File([zip([atlas, splat])], "home.haatlas"), 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].body.byteLength, new File([zip([atlas, splat])], "x").size);
  await assert.rejects(preflightAtlasFile(null), ArchiveError);
});
