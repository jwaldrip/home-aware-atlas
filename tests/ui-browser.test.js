// End-to-end browser tests: the real bundle, driven in an isolated headless
// Chromium through the Pages demo's stand-in Home Assistant (docs/demo).
// Nothing here touches a real Home Assistant or the network.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let server;
let browser;
let base;
let bundle;

const HARNESS = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:12px;background:#ececec}</style></head>
<body><home-aware-atlas id="card"></home-aware-atlas><script type="module">
import "/home-aware-atlas.js";
import { createDemo } from "/demo/adapter.js";
const q = new URLSearchParams(location.search);
const card = document.getElementById("card");
card.setConfig({ type: "custom:home-aware-atlas", title: "Atlas" });
window.moreInfo = [];
addEventListener("hass-more-info", (e) => moreInfo.push(e.detail.entityId));
window.demo = createDemo(card, { start: q.get("start") || "saved", admin: !q.has("nonadmin") });
</script></body></html>`;

function findChromium() {
  const bundled = chromium.executablePath();
  if (bundled && fs.existsSync(bundled)) return undefined; // Playwright's own pinned build
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), "Library/Caches/ms-playwright"), path.join(os.homedir(), ".cache/ms-playwright")].filter(Boolean);
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs.readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
    for (const d of dirs) {
      for (const rel of ["chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-mac-x64/chrome-headless-shell", "chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux/headless_shell"]) {
        const exe = path.join(root, d, rel);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  throw new Error("No headless Chromium found. Run: npx playwright install chromium-headless-shell");
}

before(async () => {
  if (process.env.CI) {
    // CI tests the release asset it already built, never a fresh bundle.
    const dist = process.env.ATLAS_DIST ? path.resolve(process.env.ATLAS_DIST) : path.join(ROOT, "dist/home-aware-atlas.js");
    if (!fs.existsSync(dist)) throw new Error("CI: dist/home-aware-atlas.js is missing. The interactions job must run against the release bundle.");
    bundle = fs.readFileSync(dist);
  } else {
    const out = await build({ entryPoints: [path.join(ROOT, "src/index.js")], bundle: true, format: "esm", target: "es2022", write: false, logLevel: "silent" });
    bundle = out.outputFiles[0].contents;
  }
  server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/harness.html") return res.writeHead(200, { "Content-Type": "text/html" }).end(HARNESS);
    if (url.pathname === "/home-aware-atlas.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(bundle);
    if (url.pathname.startsWith("/demo/") && !url.pathname.includes("..")) {
      const file = path.join(ROOT, "docs", url.pathname);
      if (fs.existsSync(file)) return res.writeHead(200, { "Content-Type": "text/javascript" }).end(fs.readFileSync(file));
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true, executablePath: findChromium(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
});

after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r) ?? r());
});

async function open(query = "", viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/GL Driver|WebGL|GPU stall/.test(m.text()) && errors.push(m.text()));
  await page.goto(`${base}/harness.html${query}`);
  return { page, context, errors };
}

/** The demo's genuine synthetic .haatlas, built in the page. */
const archive = async (page) => Buffer.from(await page.evaluate(() => window.demo.archiveBytes()));

const living = (page) =>
  page.evaluate(() => {
    const s = window.demo.states;
    return { light: s["light.living_room"].state, decision: s["sensor.home_aware_living_room_lighting"].state };
  });

test("live card: preview without a device call, enable lighting, a manual off holds while occupied", async () => {
  const { page, context, errors } = await open();
  await page.locator('.room-label[data-room="front"]').click();
  await page.locator(".drawer h3", { hasText: "Front room" }).waitFor();
  assert.deepEqual(await living(page), { light: "off", decision: "would turn on" });
  await page.locator('.toggle[data-entity="switch.home_aware_living_room_lighting"]').click();
  await page.waitForFunction(() => window.demo.states["light.living_room"].state === "on");
  await page.locator('.toggle[data-entity="light.living_room"]').click();
  await page.waitForFunction(() => window.demo.states["sensor.home_aware_living_room_lighting"].state === "held");
  await page.waitForTimeout(1600);
  assert.deepEqual(await living(page), { light: "off", decision: "held" });
  assert.equal(await page.locator('.toggle[data-entity="light.living_room"]').getAttribute("aria-checked"), "false", "the toggle shows the real state");
  await page.locator('.ent-name[data-entity="climate.downstairs"]').click();
  assert.deepEqual(await page.evaluate(() => window.moreInfo), ["climate.downstairs"], "native more-info opens");
  const writes = await page.evaluate(() => window.demo.calls.filter((c) => c.method !== "GET").length);
  assert.equal(writes, 0, "ordinary controls never write to the Atlas API");
  assert.deepEqual(errors, []);
  await context.close();
});

test("import, review, map, connect, place, anchor, save, guide and delete", async () => {
  const { page, context, errors } = await open("?start=empty");
  await page.locator(".empty h3", { hasText: "No layout yet" }).waitFor();
  assert.equal(await page.locator("[data-file]").getAttribute("accept"), ".haatlas");
  const chooserP = page.waitForEvent("filechooser");
  await page.locator('[data-action="import"]').click();
  const chooser = await chooserP;
  // Repaint while the chooser is open; the first import must still go through.
  await page.evaluate(() => window.demo.setState("binary_sensor.demo_living_room_motion", "off"));
  await page.waitForTimeout(200);
  await chooser.setFiles({ name: "home.haatlas", mimeType: "application/octet-stream", buffer: await archive(page) });
  await page.locator(".review h3", { hasText: "Review the import" }).waitFor();
  assert.equal((await page.evaluate(() => window.demo.calls.find((c) => c.method === "POST"))).path, "/api/home_aware/atlas?rev=0");
  await page.locator('select[data-field="membership"][data-room="front"]').selectOption("living_room");
  await page.waitForFunction(() => window.demo.calls.some((c) => c.path === "/api/home_aware/atlas/propose"));
  await page.locator('select[data-field="membership"][data-room="shower"]').selectOption("shower_room");

  await page.locator('[data-action="tab"][data-tab="links"]').click();
  await page.locator('select[data-field="contact"][data-link="front_door"]').selectOption("binary_sensor.front_door");
  assert.equal(await page.locator('select[data-field="contact"][data-link="front_kitchen"]').count(), 0, "an open passage offers no contact");
  await page.locator('select[data-field="new-a"]').selectOption("study");
  await page.locator('select[data-field="new-b"]').selectOption("front");
  await page.locator('[data-action="add-link"]').click();
  await page.locator('[data-link-row="manual_1"]').waitFor();
  await page.locator('[data-link-row="bath_door"] input[data-field="enabled"]').uncheck();

  await page.locator('[data-action="tab"][data-tab="devices"]').click();
  await page.locator('[data-action="place"][data-entity="light.living_floor_lamp"]').click();
  const pt = await page.evaluate(() => {
    const svg = document.querySelector("home-aware-atlas").shadowRoot.querySelector("svg.plan");
    const p = new DOMPoint(1.2, 1.1).matrixTransform(svg.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.locator('select[data-field="anchor"][data-entity="cover.living_room_blind"]').selectOption("front_bay");
  await page.locator('select[data-field="add-device"][data-room="shower"]').selectOption("light.shower");
  // The shower is upstairs: switch level and tap inside it.
  await page.locator('[data-action="story"][data-story="1"]').click();
  const up = await page.evaluate(() => {
    const svg = document.querySelector("home-aware-atlas").shadowRoot.querySelector("svg.plan");
    const p = new DOMPoint(7.6, 1.2).matrixTransform(svg.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await page.mouse.click(up.x, up.y);
  await page.locator('[data-action="confirm-all"]').click();

  await page.locator('[data-action="tab"][data-tab="north"]').click();
  await page.locator('input[data-field="north"]').fill("28");
  await page.locator('input[data-field="north"]').dispatchEvent("change");
  await page.locator('input[data-field="north-confirmed"]').check();
  await page.locator('[data-action="tab"][data-tab="save"]').click();
  assert.equal(await page.locator(".errors li").count(), 0);
  assert.equal(await page.locator('input[data-field="active"]').isChecked(), false, "guiding stays off unless chosen");
  await page.locator('[data-action="save"]').click();
  await page.locator(".overview").waitFor();

  const put = await page.evaluate(() => window.demo.calls.filter((c) => c.method === "PUT").at(-1).body);
  assert.deepEqual(Object.keys(put).sort(), ["active", "links", "membership", "north_confirmed", "north_deg", "placements", "revision"]);
  assert.equal(put.active, false);
  assert.equal(put.north_deg, 28);
  assert.equal(put.north_confirmed, true);
  assert.equal(put.membership.front, "living_room");
  assert.equal(put.membership.shower, "shower_room", "an area without a Home Aware room is kept");
  assert.ok(Object.values(put.membership).every(Boolean), "mapped rooms only");
  const link = (id) => put.links.find((l) => l.id === id);
  assert.equal(link("front_door").contact, "binary_sensor.front_door");
  assert.equal(link("front_kitchen").contact, null);
  assert.equal(link("stairs").contact, null);
  assert.equal(link("bath_door").enabled, false);
  assert.deepEqual(link("manual_1"), { id: "manual_1", rooms: ["study", "front"], kind: "opening", enabled: true, contact: null });
  const place = (id) => put.placements.find((p) => p.entity_id === id);
  assert.equal(place("light.living_floor_lamp").source, "user");
  assert.ok(Math.abs(place("light.living_floor_lamp").position[0] - 1.2) < 0.02);
  assert.equal(place("cover.living_room_blind").anchor, "front_bay");
  assert.equal(place("light.shower").room, "shower");
  assert.ok(put.placements.every((p) => p.status === "confirmed"));

  await page.locator('[data-action="activate"]').click();
  await page.locator(".dialog h3", { hasText: "Let Home Aware use this layout?" }).waitFor();
  await page.locator('[data-action="dialog-confirm"]').click();
  await page.waitForFunction(() => window.demo.atlas.active === true);
  await page.locator(".title-row .meta", { hasText: "Guiding" }).waitFor();

  await page.locator('[data-action="delete"]').click();
  await page.locator(".dialog h3", { hasText: "Delete the Atlas?" }).waitFor();
  await page.locator('button[data-action="dialog-cancel"]').click();
  assert.equal(await page.evaluate(() => window.demo.atlas.model !== null), true, "cancel keeps the Atlas");
  await page.locator('[data-action="delete"]').click();
  await page.locator('[data-action="dialog-confirm"]').click();
  await page.locator(".empty h3", { hasText: "No layout yet" }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test("replacing an Atlas asks first; a change elsewhere marks the review stale and blocks Save", async () => {
  const { page, context } = await open();
  await page.locator('[data-action="import"]').click();
  await page.locator(".dialog h3", { hasText: "Replace the current Atlas?" }).waitFor();
  await page.locator('button[data-action="dialog-cancel"]').click();
  assert.equal(await page.evaluate(() => window.demo.calls.some((c) => c.method === "POST")), false, "nothing uploads before the person confirms");

  await page.locator('[data-action="review"]').click();
  await page.locator(".review").waitFor();
  await page.evaluate(() => window.demo.externalSave());
  await page.locator(".side .error", { hasText: "changed somewhere else" }).waitFor();
  await page.locator('[data-action="tab"][data-tab="save"]').click();
  assert.equal(await page.locator('[data-action="save"]').isDisabled(), true);
  await page.locator('[data-action="reload-review"]').click();
  await page.locator(".overview").waitFor();
  await context.close();
});

test("replace through the real file chooser survives a repaint while the chooser is open", async () => {
  const { page, context, errors } = await open();
  await page.locator("svg.plan").waitFor();
  await page.locator('[data-action="import"]').click();
  await page.locator(".dialog h3", { hasText: "Replace the current Atlas?" }).waitFor();
  const chooserP = page.waitForEvent("filechooser");
  await page.locator('button[data-action="dialog-confirm"]').click();
  const chooser = await chooserP;
  // The dialog closing and a live state change both repaint the card while the chooser is open.
  await page.evaluate(() => window.demo.setState("binary_sensor.demo_living_room_motion", "off"));
  await page.waitForTimeout(300);
  await chooser.setFiles({ name: "new.haatlas", mimeType: "application/octet-stream", buffer: await archive(page) });
  await page.locator(".review h3", { hasText: "Review the import" }).waitFor();
  const post = await page.evaluate(() => window.demo.calls.find((c) => c.method === "POST" && c.path.startsWith("/api/home_aware/atlas?")));
  assert.equal(post.path, "/api/home_aware/atlas?rev=3", "the revision chosen at the click is sent");
  assert.deepEqual(errors, []);
  await context.close();
});

test("a file chosen after the Atlas changed elsewhere is refused and nothing is imported", async () => {
  const { page, context } = await open();
  await page.locator("svg.plan").waitFor();
  await page.locator('[data-action="import"]').click();
  const chooserP = page.waitForEvent("filechooser");
  await page.locator('button[data-action="dialog-confirm"]').click();
  const chooser = await chooserP;
  await page.evaluate(() => window.demo.externalSave());
  await page.waitForFunction(() => document.querySelector("home-aware-atlas").payload?.revision === 4);
  await chooser.setFiles({ name: "late.haatlas", mimeType: "application/octet-stream", buffer: await archive(page) });
  await page.locator('.side [role="status"]', { hasText: "changed while that was open" }).waitFor();
  assert.equal(await page.locator(".review").count(), 0);
  assert.equal(await page.evaluate(() => window.demo.calls.some((c) => c.method === "POST")), false, "no upload was even attempted");
  assert.equal(await page.evaluate(() => window.demo.atlas.revision), 4, "the server kept the other change");
  await context.close();
});

test("a raw scan is refused in the browser and never uploaded", async () => {
  const { page, context } = await open("?start=empty");
  await page.locator(".empty h3").waitFor();
  const bytes = await archive(page);
  const chooserP = page.waitForEvent("filechooser");
  await page.locator('[data-action="import"]').click();
  await (await chooserP).setFiles({ name: "walk.hascan.zip", mimeType: "application/zip", buffer: bytes });
  await page.locator(".error", { hasText: "raw scan" }).waitFor();
  assert.equal(await page.evaluate(() => window.demo.calls.some((c) => c.method === "POST")), false);
  await context.close();
});

test("a dialog confirms only the revision it was opened on", async () => {
  const { page, context } = await open();
  await page.locator("svg.plan").waitFor();
  await page.locator('[data-action="delete"]').click();
  await page.locator(".dialog h3", { hasText: "Delete the Atlas?" }).waitFor();
  await page.evaluate(() => window.demo.externalSave());
  await page.locator('button[data-action="dialog-confirm"]').click();
  await page.locator('.side [role="status"]', { hasText: "changed while that was open" }).waitFor();
  assert.equal(await page.evaluate(() => window.demo.atlas.model !== null), true, "nothing was deleted");
  assert.equal(await page.evaluate(() => window.demo.calls.some((c) => c.method === "DELETE")), false);

  await page.locator('[data-action="activate"]').click();
  await page.evaluate(() => window.demo.externalSave());
  await page.locator('button[data-action="dialog-confirm"]').click();
  await page.locator('.side [role="status"]', { hasText: "changed while that was open" }).waitFor();
  assert.equal(await page.evaluate(() => window.demo.atlas.active), false, "guiding was not turned on");
  await context.close();
});

test("review: a new bearing withdraws north confirmation; remapping a room drops its devices", async () => {
  const { page, context } = await open();
  await page.locator('[data-action="review"]').click();
  await page.locator('[data-action="tab"][data-tab="north"]').click();
  assert.equal(await page.locator('input[data-field="north-confirmed"]').isChecked(), true);
  await page.locator('input[data-field="north"]').fill("40");
  await page.locator('input[data-field="north"]').dispatchEvent("change");
  await page.waitForFunction(() => document.querySelector("home-aware-atlas").review.draft.north_confirmed === false);
  await page.locator('input[data-field="north-confirmed"]:not(:checked)').waitFor();
  await page.locator('[data-action="tab"][data-tab="rooms"]').click();
  await page.locator('select[data-field="membership"][data-room="front"]').selectOption("");
  const left = await page.evaluate(() => document.querySelector("home-aware-atlas").review.draft.placements.filter((p) => p.room === "front").length);
  assert.equal(left, 0, "no confirmed devices survive in an unmapped room");
  await context.close();
});

test("same-revision events refresh live indexes without disturbing a review", async () => {
  const { page, context } = await open();
  await page.locator('[data-action="layer"][data-layer="occupancy"]').click();
  const before = await page.locator("[data-recent]").count();
  await page.locator('[data-action="review"]').click();
  await page.locator('[data-action="tab"][data-tab="north"]').click();
  await page.locator('input[data-field="north"]').fill("44");
  await page.locator('input[data-field="north"]').dispatchEvent("change");
  await page.evaluate(() => window.demo.walk("living_room", "kitchen"));
  await page.waitForFunction(() => document.querySelector("home-aware-atlas").payload.recent.length === 3);
  assert.equal(await page.locator(".side .error").count(), 0, "not marked stale");
  assert.equal(await page.locator('input[data-field="north"]').inputValue(), "44", "the draft is kept");
  await page.locator('[data-action="cancel-review"]').first().click();
  await page.waitForFunction((n) => document.querySelector("home-aware-atlas").shadowRoot.querySelectorAll("[data-recent]").length > n, before);
  await context.close();
});

test("losing access clears geometry and controls; non-admins never fetch", async () => {
  const { page, context } = await open();
  await page.locator("svg.plan").waitFor();
  await page.evaluate(() => window.demo.deny());
  await page.locator(".private h3", { hasText: "Atlas is private" }).waitFor();
  assert.equal(await page.locator("svg.plan").count(), 0);
  assert.equal(await page.evaluate(() => document.querySelector("home-aware-atlas").payload), null);
  await context.close();

  const nonadmin = await open("?nonadmin=1");
  await nonadmin.page.locator(".private h3").waitFor();
  await nonadmin.page.waitForTimeout(300);
  assert.equal(await nonadmin.page.locator("svg.plan").count(), 0);
  assert.equal(await nonadmin.page.evaluate(() => window.demo.calls.length), 0, "a non-admin card never asks the private API");
  await nonadmin.context.close();
});

test("co-located markers open a picker that reaches every device", async () => {
  const { page, context } = await open("", { width: 390, height: 844 });
  await page.locator('[data-action="layer"][data-layer="automation"]').click();
  const cluster = page.locator(".cluster").first();
  await cluster.waitFor();
  const ids = (await cluster.getAttribute("data-cluster")).split(" ");
  const fit = await cluster.evaluate((g) => {
    const badge = g.querySelector(".count-bg").getBoundingClientRect();
    const text = g.querySelector(".cluster-n").getBoundingClientRect();
    const disc = g.querySelector(".disc:not(.stack)").getBoundingClientRect();
    return { badge: [badge.left, badge.top, badge.right, badge.bottom], text: [text.left, text.top, text.right, text.bottom], disc: disc.width };
  });
  assert.ok(fit.text[0] >= fit.badge[0] - 1 && fit.text[2] <= fit.badge[2] + 1 && fit.text[1] >= fit.badge[1] - 1 && fit.text[3] <= fit.badge[3] + 1, `count ${JSON.stringify(fit.text)} inside badge ${JSON.stringify(fit.badge)}`);
  assert.ok(fit.disc < 60, `cluster disc stays marker sized (${fit.disc}px)`);
  await cluster.click();
  await page.locator(".picker").waitFor();
  for (const id of ids) assert.equal(await page.locator(`.picker [data-entity="${id}"]`).count() > 0, true, id);
  await page.locator(`.picker .ent-name[data-entity="${ids[0]}"]`).click();
  assert.deepEqual(await page.evaluate(() => window.moreInfo), [ids[0]]);
  await page.keyboard.press("Escape");
  await page.locator(".picker").waitFor({ state: "detached" });
  await context.close();
});

test("phone and tablet: no horizontal overflow, the stage keeps its 420px floor, 3D mounts or explains", async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    const { page, context, errors } = await open("", viewport);
    await page.locator("svg.plan").waitFor();
    await page.locator('[data-action="select"][data-room="kitchen"]').click();
    await page.locator(".drawer").waitFor();
    const m = await page.evaluate(() => {
      const root = document.querySelector("home-aware-atlas").shadowRoot;
      const stage = root.querySelector("[data-stage]").getBoundingClientRect();
      return { scroll: document.documentElement.scrollWidth, width: innerWidth, stage: stage.height };
    });
    assert.ok(m.scroll <= m.width, `no page overflow at ${viewport.width}px`);
    assert.ok(m.stage >= 420, `stage ${m.stage}px at ${viewport.width}px`);
    await page.locator('[data-action="view"][data-view="dollhouse"]').click();
    await page.waitForFunction(() => {
      const r = document.querySelector("home-aware-atlas").shadowRoot;
      return r.querySelector(".scene-host canvas") || /could not start/.test(r.querySelector("[data-scene-msg]")?.textContent || "");
    }, null, { timeout: 20000 });
    await page.locator('[data-action="view"][data-view="plan"]').click();
    await page.locator("svg.plan").waitFor();
    assert.deepEqual(errors, []);
    await context.close();
  }
});
