// Browser check for the 3D views in an isolated headless Chromium (never a user's browser).
// Not part of `node --test`: it bundles src/scene.js with esbuild, serves it on loopback and
// drives both modes at desktop and phone sizes with synthetic data.
//
//   node tests/scene-browser.mjs                 # synthetic scenes only
//   SCENE_SAMPLE=a.haatlas,b.haatlas node tests/scene-browser.mjs
//   SCENE_ARTIFACTS=dir                          # where screenshots go (default: a temp dir)
//   SCENE_CHROMIUM=path/to/chrome-headless-shell # a cached headless shell, when Playwright's own is absent
//   SCENE_MIN_MODEL_COVERAGE=0.8                 # share of each sample's projected rooms its splats must draw
//
// Exits non-zero on the first failed check and prints the evidence it measured.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.env.SCENE_ARTIFACTS ?? mkdtempSync(path.join(tmpdir(), 'scene-browser-'));
mkdirSync(out, { recursive: true });
const log = (...a) => console.log(...a);

// --- Bundle and serve ----------------------------------------------------------------------
const bundle = await esbuild.build({
  stdin: {
    contents: `import { mountScene } from '../src/scene.js';
      import * as fx from './scene-fixtures.js';
      window.__scene = { mountScene, fx };`,
    resolveDir: here,
    sourcefile: 'harness.js',
  },
  bundle: true, format: 'esm', target: 'es2022', write: false, minify: true,
});
const js = bundle.outputFiles[0].text;
log(`bundle: ${(js.length / 1024).toFixed(0)} KiB`);

const samples = (process.env.SCENE_SAMPLE ?? '').split(',').filter(Boolean).map((file) => {
  const files = unzip(readFileSync(file));
  const s = { name: path.basename(file, '.haatlas'), atlas: JSON.parse(files.get('atlas.json').toString('utf8')), splat: files.get('scene.splat') ?? null };
  log(`sample ${s.name}: ${s.atlas.layout.rooms.map((r) => r.name).join(', ')}, splat ${s.splat?.length ?? 0} bytes`);
  return s;
});

const page = (h) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;background:#f5f5f2;font-family:system-ui,sans-serif}
#card{margin:0;background:#fafafa;border-radius:12px;--card-background-color:#ffffff;--primary-color:#03a9f4}
#host{position:relative;min-height:420px;height:${h}px}</style>
<div id="card"><div id="host"></div></div><script type="module" src="/scene.js"></script>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/scene.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(js); }
  const sm = /^\/sample\/(\d+)\.(json|splat)$/.exec(url.pathname);
  const sample = sm && samples[Number(sm[1])];
  if (sample && sm[2] === 'splat' && sample.splat) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(sample.splat); }
  if (sample && sm[2] === 'json') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(sample.atlas)); }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(page(Number(url.searchParams.get('h')) || 520));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.SCENE_CHROMIUM || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
const DESKTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

async function open(ctxOptions, h, init) {
  const ctx = await browser.newContext(ctxOptions);
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()}`); });
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(`${base}/?h=${h}`);
  await p.waitForFunction(() => window.__scene);
  return { ctx, p };
}

// Mount from fixtures inside the page. spec: {mode, layer, splat:'synthetic'|'sample'|'stress'|null, sample:index}
async function mount(p, spec) {
  return p.evaluate(async (spec) => {
    const { mountScene, fx } = window.__scene;
    window.__events = [];
    let atlas = fx.syntheticAtlas();
    let splat = null;
    if (spec.sample != null) {
      const model = await (await fetch(`/sample/${spec.sample}.json`)).json();
      const rooms = model.layout.rooms;
      const membership = Object.fromEntries(rooms.map((r) => [r.id, `${r.id}_area`]));
      const first = rooms[0];
      const second = rooms[1] ?? rooms[0];
      const cx = (r) => r.floor.reduce((s, [x]) => s + x, 0) / r.floor.length;
      const cz = (r) => r.floor.reduce((s, [, z]) => s + z, 0) / r.floor.length;
      atlas = {
        ...fx.syntheticAtlas(), model, membership,
        placements: [
          { entity_id: 'light.living_ceiling', room: first.id, position: [cx(first), first.elevation + first.height - 0.1, cz(first)], anchor: null, status: 'confirmed', source: 'rule' },
          { entity_id: 'light.kitchen_pendants', room: second.id, position: [cx(second), second.elevation + 2.1, cz(second)], anchor: null, status: 'confirmed', source: 'rule' },
        ],
        links: model.layout.openings.map((o) => ({ id: o.id, rooms: o.rooms, kind: o.kind, enabled: true, contact: null })),
        rooms: {},
      };
    }
    if (spec.splat === 'synthetic') splat = fx.syntheticSplat(1);
    if (spec.splat === 'stress') splat = fx.stressSplat(400000);
    if (spec.splat === 'sample') splat = await (await fetch(`/sample/${spec.sample}.splat`)).arrayBuffer();
    const t0 = performance.now();
    window.__atlas = atlas;
    window.__view = mountScene(document.getElementById('host'), spec.mode, {
      atlas, story: 0, states: fx.syntheticStates(), layer: spec.layer ?? 'lights', selected: null, splat,
      onRoom: (id) => window.__events.push(['room', id]),
      onEntity: (id) => window.__events.push(['entity', id]),
    });
    const mountMs = performance.now() - t0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { mountMs, bytes: splat?.byteLength ?? 0 };
  }, spec);
}

const debug = (p) => p.evaluate(() => { const d = window.__view.debug; delete d.project; return d; });
const settle = (p, ms = 700) => p.waitForTimeout(ms);
const project = (p, pt) => p.evaluate((pt) => window.__view.debug.project(pt), pt);
const hostBox = (p) => p.locator('#host').boundingBox();

// Image metrics computed in the page from a Playwright screenshot. Besides whole-image coverage
// it measures coverage inside the model's own projected silhouette (floor, ceiling and wall
// faces of every room on the shown story), so a sparse capture is told apart from framing.
async function imageStats(p, png, regions = []) {
  return p.evaluate(async ({ b64, regions }) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const bg = [d[0], d[1], d[2]];
    const mask = new OffscreenCanvas(img.width, img.height);
    const mg = mask.getContext('2d');
    const k = img.width / document.getElementById('host').clientWidth;
    const view = window.__view.debug;
    const canProject = typeof view.project === 'function';
    const poly = (pts) => {
      const s = pts.map((pt) => view.project(pt));
      if (s.some((q) => !q)) return;
      mg.beginPath();
      s.forEach((q, i) => (i ? mg.lineTo(q.x * k, q.y * k) : mg.moveTo(q.x * k, q.y * k)));
      mg.closePath();
      mg.fill();
    };
    mg.fillStyle = '#fff';
    for (const r of canProject ? window.__atlas?.model?.layout?.rooms ?? [] : []) {
      if ((Number(r.story) || 0) !== view.story) continue;
      const lo = r.elevation, hi = r.elevation + r.height;
      poly(r.floor.map(([x, z]) => [x, lo, z]));
      poly(r.floor.map(([x, z]) => [x, hi, z]));
      r.floor.forEach(([x, z], i) => { const [x2, z2] = r.floor[(i + 1) % r.floor.length]; poly([[x, lo, z], [x2, lo, z2], [x2, hi, z2], [x, hi, z]]); });
    }
    const m = mg.getImageData(0, 0, img.width, img.height).data;
    let changed = 0, inMask = 0, coveredInMask = 0;
    const hues = new Set();
    for (let i = 0; i < d.length; i += 4) {
      const diff = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
      const content = diff > 30;
      if (content) { changed++; hues.add(((d[i] >> 5) << 6) | ((d[i + 1] >> 5) << 3) | (d[i + 2] >> 5)); }
      if (m[i + 3]) { inMask++; if (content) coveredInMask++; }
    }
    const avg = (x, y, r) => {
      const s = [0, 0, 0]; let n = 0;
      for (let yy = Math.max(0, y - r); yy < Math.min(img.height, y + r); yy++) for (let xx = Math.max(0, x - r); xx < Math.min(img.width, x + r); xx++) {
        const i = (yy * img.width + xx) * 4; s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++;
      }
      return s.map((v) => Math.round(v / Math.max(1, n)));
    };
    return {
      width: img.width, height: img.height,
      coverage: changed / (img.width * img.height),
      modelFill: inMask / (img.width * img.height),
      modelCoverage: inMask ? coveredInMask / inMask : 0,
      colorBins: hues.size,
      regions: regions.map(([x, y, r]) => avg(Math.round(x), Math.round(y), r)),
    };
  }, { b64: png.toString('base64'), regions });
}

async function shot(p, name, regions) {
  const box = await hostBox(p);
  const png = await p.screenshot({ clip: box });
  writeFileSync(path.join(out, `${name}.png`), png);
  const scale = (await p.evaluate(() => devicePixelRatio));
  const st = await imageStats(p, png, (regions ?? []).map(([x, y, r]) => [x * scale, y * scale, r * scale]));
  log(`  ${name}.png ${st.width}x${st.height} coverage ${(st.coverage * 100).toFixed(1)}%, model silhouette ${(st.modelFill * 100).toFixed(1)}% of view and ${(st.modelCoverage * 100).toFixed(1)}% drawn, colorBins ${st.colorBins}`);
  return st;
}

const azimuth = (d) => Math.atan2(d.camera.position[0] - d.camera.target[0], d.camera.position[2] - d.camera.target[2]) * 180 / Math.PI;
const distance = (d) => Math.hypot(...d.camera.position.map((v, i) => v - d.camera.target[i]));
const elevation = (d) => Math.asin((d.camera.position[1] - d.camera.target[1]) / distance(d)) * 180 / Math.PI;

async function markersInside(p) {
  return p.evaluate(() => {
    const host = document.getElementById('host').getBoundingClientRect();
    const all = [...document.querySelectorAll('#host .has3d-m')];
    const shown = all.filter((m) => getComputedStyle(m).visibility !== 'hidden');
    const inside = shown.filter((m) => { const r = m.getBoundingClientRect(); return r.left >= host.left - 1 && r.right <= host.right + 1 && r.top >= host.top - 1 && r.bottom <= host.bottom + 1; });
    return { total: all.length, shown: shown.length, inside: inside.length, tones: Object.fromEntries(all.map((m) => [m.dataset.entity ?? m.getAttribute('aria-label'), m.dataset.tone])) };
  });
}

// --- Dollhouse, desktop --------------------------------------------------------------------
{
  log('dollhouse @ desktop 1280x520');
  const { ctx, p } = await open(DESKTOP, 520);
  await mount(p, { mode: 'dollhouse' });
  await settle(p);
  let d = await debug(p);
  assert.equal(d.state, 'ready'); assert.equal(d.rooms, 2);
  log(`  frames ${d.frames} calls ${d.calls} geometries ${d.memory.geometries} markers ${d.markers}`);
  const living = await project(p, [-2, 0, -0.3]);
  const kitchen = await project(p, [2.9, 0, 1.2]);
  const before = await shot(p, 'dollhouse-desktop', [[living.x, living.y, 12]]);
  assert.ok(before.modelCoverage > 0.9 && before.modelFill > 0.2, 'model is drawn and fills the view');
  let m = await markersInside(p);
  log(`  markers total ${m.total} shown ${m.shown} inside ${m.inside}`, m.tones);
  assert.equal(m.total, 3); assert.equal(m.inside, 3);

  // Live state: turn the living ceiling off.
  await p.evaluate(() => window.__view.update({ states: window.__scene.fx.syntheticStates({ 'light.living_ceiling': { state: 'off', attributes: { friendly_name: 'Living ceiling' } } }) }));
  await settle(p, 250);
  m = await markersInside(p);
  assert.equal(m.tones['light.living_ceiling'], 'off');
  const after = await shot(p, 'dollhouse-desktop-light-off', [[living.x, living.y, 12]]);
  const delta = before.regions[0].reduce((s, v, i) => s + Math.abs(v - after.regions[0][i]), 0);
  log(`  living floor rgb ${before.regions[0]} -> ${after.regions[0]} (delta ${delta})`);
  assert.ok(delta >= 12, 'floor tint follows the light');

  // Layer switch.
  await p.evaluate(() => window.__view.update({ layer: 'climate' }));
  await settle(p, 200);
  m = await markersInside(p);
  log(`  climate markers`, m.tones);
  assert.deepEqual(Object.keys(m.tones).sort(), ['climate.living', 'sensor.demo_kitchen_temperature']);
  await p.evaluate(() => window.__view.update({ layer: 'openings' }));
  await settle(p, 200);
  await shot(p, 'dollhouse-desktop-openings');
  m = await markersInside(p);
  assert.equal(m.total, 4);

  // View controls.
  d = await debug(p);
  const d0 = distance(d);
  await p.getByRole('button', { name: 'Zoom in' }).click();
  await settle(p);
  d = await debug(p);
  log(`  zoom in: distance ${d0.toFixed(2)} -> ${distance(d).toFixed(2)}`);
  assert.ok(distance(d) < d0 * 0.85);
  await p.getByRole('button', { name: 'Top-down view' }).click();
  await settle(p);
  d = await debug(p);
  log(`  top view: elevation ${elevation(d).toFixed(1)}`);
  assert.ok(elevation(d) > 85 && d.topView);
  assert.equal(await p.getByRole('button', { name: 'Angled view' }).getAttribute('aria-pressed'), 'true');
  await shot(p, 'dollhouse-desktop-top');
  await p.getByRole('button', { name: 'Angled view' }).click();
  await settle(p);
  d = await debug(p);
  const az0 = azimuth(d);
  const box = await hostBox(p);
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 220, box.y + box.height / 2, { steps: 12 });
  await p.mouse.up();
  await settle(p);
  d = await debug(p);
  log(`  drag: azimuth ${az0.toFixed(1)} -> ${azimuth(d).toFixed(1)}`);
  assert.ok(Math.abs(azimuth(d) - az0) > 15);
  await p.locator('#host canvas').focus();
  const az1 = azimuth(d);
  await p.keyboard.press('ArrowLeft');
  await settle(p, 250);
  d = await debug(p);
  log(`  ArrowLeft: azimuth ${az1.toFixed(1)} -> ${azimuth(d).toFixed(1)}`);
  assert.ok(Math.abs(azimuth(d) - az1) > 5);
  await p.keyboard.press('f');
  await settle(p);

  // Selection: click the kitchen floor, then a marker.
  const k = await project(p, [2.9, 0, 1.2]);
  await p.mouse.click(box.x + k.x, box.y + k.y);
  await settle(p);
  let events = await p.evaluate(() => window.__events);
  log('  events after floor click', events);
  assert.deepEqual(events.at(-1), ['room', 'kitchen']);
  d = await debug(p);
  log(`  camera after select target ${d.camera.target.map((v) => v.toFixed(2))}`);
  assert.ok(d.camera.target[0] > 1, 'camera framed the kitchen');
  await shot(p, 'dollhouse-desktop-kitchen-selected');
  await p.evaluate(() => window.__view.update({ layer: 'lights' }));
  await settle(p, 300);
  await p.locator('#host .has3d-m[data-entity="light.kitchen_pendants"]').click();
  events = await p.evaluate(() => window.__events);
  assert.deepEqual(events.at(-1), ['entity', 'light.kitchen_pendants']);

  // Story change.
  await p.evaluate(() => {
    const atlas = window.__scene.fx.syntheticAtlas({ revision: 4 });
    atlas.model.layout.rooms.push({ id: 'loft', name: 'Loft', label: 'Loft', story: 1, elevation: 2.9, floor: [[-4, -2], [0, -2], [0, 2], [-4, 2]], height: 2.4, area_m2: 16, volume_m3: 38.4 });
    window.__view.update({ atlas, story: 1, selected: null });
  });
  await settle(p);
  d = await debug(p);
  log(`  story 1: rooms ${d.rooms} story ${d.story}`);
  assert.equal(d.rooms, 1); assert.equal(d.story, 1);
  void kitchen;
  await ctx.close();
}

// --- Dollhouse, phone ----------------------------------------------------------------------
{
  log('dollhouse @ phone 390x480 dpr3');
  const { ctx, p } = await open(PHONE, 480);
  await mount(p, { mode: 'dollhouse' });
  await settle(p);
  const st = await shot(p, 'dollhouse-phone');
  assert.equal(st.width, 390 * 3);
  assert.ok(st.modelCoverage > 0.9 && st.modelFill > 0.2);
  const m = await markersInside(p);
  log(`  markers shown ${m.shown} inside ${m.inside}`);
  assert.equal(m.inside, m.total);
  const tools = await p.locator('#host .has3d-tools button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height, r.right, r.bottom]; }));
  log('  tool buttons', tools);
  assert.ok(tools.every(([w, h, r, b]) => w >= 40 && h >= 40 && r <= 390 && b <= 480 + 1));
  const box = await hostBox(p);
  const liv = await project(p, [-2.2, 0, -0.6]);
  await p.touchscreen.tap(box.x + liv.x, box.y + liv.y);
  await settle(p);
  const events = await p.evaluate(() => window.__events);
  log('  tap events', events);
  assert.deepEqual(events.at(-1), ['room', 'living']);
  await ctx.close();
}

// --- Photo, synthetic splat ----------------------------------------------------------------
{
  log('photo @ desktop with synthetic splat');
  const { ctx, p } = await open(DESKTOP, 520);
  const r = await mount(p, { mode: 'photo', splat: 'synthetic' });
  await settle(p, 900);
  let d = await debug(p);
  log(`  bytes ${r.bytes} splats ${d.splats} drawn ${d.drawnSplats} sorts ${d.sorts} sort ${d.sortMs.toFixed(2)} ms mount ${r.mountMs.toFixed(0)} ms`);
  assert.equal(d.state, 'ready'); assert.equal(d.splats, r.bytes / 32);
  assert.ok(d.drawnSplats > 0 && d.sorts > 0);
  const note = await p.locator('#host .has3d-note').textContent();
  assert.equal(note, '');
  const sofa = await project(p, [-2.6, 0.75, 1.35]);
  const st = await shot(p, 'photo-synthetic-desktop', [[sofa.x, sofa.y, 6]]);
  log(`  sofa region rgb ${st.regions[0]}`);
  assert.ok(st.modelCoverage > 0.8 && st.colorBins > 20, 'splats cover the projected rooms');
  const sorts0 = d.sorts;
  const box = await hostBox(p);
  await p.mouse.move(box.x + 640, box.y + 260);
  await p.mouse.down();
  await p.mouse.move(box.x + 400, box.y + 230, { steps: 10 });
  await p.mouse.up();
  await settle(p, 900);
  d = await debug(p);
  log(`  after orbit: sorts ${sorts0} -> ${d.sorts}, drawn ${d.drawnSplats}`);
  assert.ok(d.sorts > sorts0);
  await shot(p, 'photo-synthetic-desktop-orbit');
  const m = await markersInside(p);
  log(`  markers shown ${m.shown}`);
  assert.ok(m.shown >= 2);
  // Live state over the photographic view.
  await p.evaluate(() => window.__view.update({ states: window.__scene.fx.syntheticStates({ 'light.kitchen_pendants': { state: 'off', attributes: {} } }) }));
  await settle(p, 200);
  assert.equal((await markersInside(p)).tones['light.kitchen_pendants'], 'off');
  // Waiting for a splat: note shows, model renders.
  await p.evaluate(() => window.__view.update({ splat: null }));
  await settle(p, 300);
  log(`  without splat: "${await p.locator('#host .has3d-note').textContent()}"`);
  assert.match(await p.locator('#host .has3d-note').textContent(), /Loading the photographic scene/);
  await p.evaluate(() => window.__view.update({ splat: new ArrayBuffer(31) }));
  await settle(p, 200);
  d = await debug(p);
  assert.equal(d.state, 'splat-error');
  log(`  malformed splat: "${await p.locator('#host .has3d-note').textContent()}"`);
  await ctx.close();
}

// --- Photo, CLI sample ---------------------------------------------------------------------
const minModelCoverage = Number(process.env.SCENE_MIN_MODEL_COVERAGE ?? 0.8);
for (const [index, sample] of samples.entries()) {
  if (!sample.splat) continue;
  for (const [label, opts, h] of [['desktop', DESKTOP, 560], ['phone', PHONE, 480]]) {
    log(`photo @ ${label} with ${sample.name}`);
    const { ctx, p } = await open(opts, h);
    const t0 = Date.now();
    const r = await mount(p, { mode: 'photo', splat: 'sample', sample: index });
    await settle(p, 1500);
    const d = await debug(p);
    log(`  bytes ${r.bytes} splats ${d.splats} drawn ${d.drawnSplats} sort ${d.sortMs.toFixed(2)} ms mount ${r.mountMs.toFixed(0)} ms`);
    assert.equal(d.state, 'ready');
    assert.equal(d.splats, r.bytes / 32);
    const st = await shot(p, `photo-${sample.name}-${label}`);
    log(`  first screenshot ${Date.now() - t0} ms after mount started`);
    // A complete capture draws over most of its own projected rooms from the framed view;
    // SCENE_MIN_MODEL_COVERAGE lowers the bar for captures known to have holes.
    assert.ok(st.modelCoverage >= minModelCoverage && st.colorBins > 20, `${sample.name} draws ${(st.modelCoverage * 100).toFixed(1)}% of its projected rooms`);
    // Animated move without input in the loop: frames the renderer manages per second.
    const pace = await p.evaluate(async () => {
      const v = window.__view;
      const f0 = v.debug.frames;
      const t0 = performance.now();
      document.querySelector('#host [data-action="zoomIn"]').click();
      await new Promise((r) => setTimeout(r, 1000));
      const d = v.debug;
      return { frames: d.frames - f0, ms: performance.now() - t0, frameMs: d.frameMs, scale: d.motionScale };
    });
    log(`  fly-to: ${pace.frames} frames in ${pace.ms.toFixed(0)} ms, frame ${pace.frameMs.toFixed(0)} ms, motion scale ${pace.scale.toFixed(2)}`);
    // Continuous drag: frame pacing and adaptive resolution while moving.
    const box = await hostBox(p);
    await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
    await p.mouse.down();
    const f0 = (await debug(p)).frames;
    const m0 = Date.now();
    for (let i = 1; i <= 30; i++) await p.mouse.move(box.x + box.width * (0.6 - i * 0.008), box.y + box.height * 0.5 - i);
    const moving = await debug(p);
    await p.mouse.up();
    log(`  dragging: ${moving.frames - f0} frames in ${Date.now() - m0} ms, frame ${moving.frameMs.toFixed(0)} ms, render scale ${moving.scale.toFixed(2)}`);
    await p.waitForFunction(() => window.__view.debug.scale === 1, null, { timeout: 15000 });
    const still = await debug(p);
    log(`  settled: render scale ${still.scale.toFixed(2)}, sorts ${still.sorts}, drawn ${still.drawnSplats}`);
    assert.equal(still.scale, 1, 'a still view is redrawn at full resolution');
    await shot(p, `photo-${sample.name}-${label}-orbit`);
    await p.locator('#host canvas').focus();
    for (let i = 0; i < 6; i++) await p.keyboard.press('+');
    await settle(p, 1200);
    await shot(p, `photo-${sample.name}-${label}-close`);
    await ctx.close();
  }
}

// --- Unsupported graphics ------------------------------------------------------------------
{
  log('unsupported WebGL 2');
  const { ctx, p } = await open(DESKTOP, 520, () => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : orig.call(this, type, ...rest); };
  });
  await mount(p, { mode: 'photo', splat: 'synthetic' });
  const d = await debug(p);
  const text = await p.locator('#host .has3d-fallback').textContent();
  const canvases = await p.locator('#host canvas').count();
  log(`  state ${d.state}, canvases ${canvases}, "${text}"`);
  assert.equal(d.state, 'unsupported'); assert.equal(canvases, 0);
  await p.evaluate(() => { window.__view.update({ layer: 'air' }); window.__view.destroy(); });
  assert.equal(await p.locator('#host *').count(), 0);
  await shot(p, 'unsupported');
  await ctx.close();
}

// --- Dispose ---------------------------------------------------------------------------------
{
  log('dispose on detach');
  const { ctx, p } = await open(DESKTOP, 520);
  await mount(p, { mode: 'photo', splat: 'synthetic' });
  await settle(p, 500);
  const live = await debug(p);
  const res = await p.evaluate(async () => {
    const v = window.__view;
    v.destroy();
    const f0 = v.debug.frames;
    await new Promise((r) => setTimeout(r, 400));
    v.update({ layer: 'air' });
    v.destroy();
    return { left: document.getElementById('host').childElementCount, f0, f1: v.debug.frames, d: v.debug };
  });
  log(`  live memory ${JSON.stringify(live.memory)} -> after ${JSON.stringify(res.d.memory)}, host children ${res.left}, frames ${res.f0} -> ${res.f1}`);
  assert.equal(res.left, 0); assert.equal(res.f0, res.f1); assert.equal(res.d.state, 'destroyed');
  assert.equal(res.d.memory.geometries, 0); assert.equal(res.d.memory.textures, 0);
  // Mount and destroy repeatedly; contexts are released.
  const n = await p.evaluate(async () => {
    const { mountScene, fx } = window.__scene;
    const splat = fx.syntheticSplat(0.5);
    for (let i = 0; i < 20; i++) {
      const v = mountScene(document.getElementById('host'), i % 2 ? 'photo' : 'dollhouse', { atlas: fx.syntheticAtlas(), states: fx.syntheticStates(), layer: 'lights', splat });
      await new Promise((r) => requestAnimationFrame(r));
      v.destroy();
    }
    return document.getElementById('host').childElementCount;
  });
  assert.equal(n, 0);
  log('  20 mount/destroy cycles clean');
  await ctx.close();
}

// --- 400k splats --------------------------------------------------------------------------
{
  log('photo @ desktop with 400k random splats');
  const { ctx, p } = await open(DESKTOP, 520);
  const r = await mount(p, { mode: 'photo', splat: 'stress' });
  await settle(p, 1000);
  await shot(p, 'photo-stress-desktop');
  const box = await hostBox(p);
  await p.mouse.move(box.x + 700, box.y + 260);
  await p.mouse.down();
  const f0 = (await debug(p)).frames;
  const m0 = Date.now();
  for (let i = 1; i <= 30; i++) await p.mouse.move(box.x + 700 - i * 8, box.y + 260);
  const moving = await debug(p);
  await p.mouse.up();
  await p.waitForFunction(() => window.__view.debug.scale === 1, null, { timeout: 30000 });
  const d = await debug(p);
  log(`  splats ${d.splats} drawn ${d.drawnSplats} mount ${r.mountMs.toFixed(0)} ms, sort ${d.sortMs.toFixed(1)} ms`);
  log(`  dragging: ${moving.frames - f0} frames in ${Date.now() - m0} ms, frame ${moving.frameMs.toFixed(0)} ms, render scale ${moving.scale.toFixed(2)}; settled scale ${d.scale.toFixed(2)}`);
  assert.equal(d.splats, 400000);
  assert.equal(d.scale, 1);
  await shot(p, 'photo-stress-desktop-orbit');
  await ctx.close();
}

await browser.close();
server.close();
log(`console errors: ${errors.length ? errors.join(' | ') : 'none'}`);
assert.equal(errors.length, 0);
log(`artifacts: ${out}`);
log('scene browser checks passed');

// Minimal ZIP reader for the .haatlas archive (stored and deflated members).
function unzip(buf) {
  const files = new Map();
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    files.set(name, method === 0 ? Buffer.from(raw) : inflateRawSync(raw));
    p += 46 + nameLen + extra + comment;
  }
  return files;
}
