// Renders the documentation images from the real card and the fictional demo
// house, in an isolated headless Chromium. Run after `npm run build`:
//
//   node docs/tools/screens.mjs
//
// Writes docs/images/*.png. No network, no real Home Assistant.

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = process.env.ATLAS_DIST ? path.resolve(process.env.ATLAS_DIST) : path.join(ROOT, "dist/home-aware-atlas.js");
const OUT = path.join(ROOT, "docs/images");
if (!fs.existsSync(DIST)) throw new Error("Build first: npm run build");
fs.mkdirSync(OUT, { recursive: true });

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#e3ebdd;font-family:"Avenir Next",system-ui,sans-serif}
home-aware-atlas{display:block;width:1200px;--ha-card-border-radius:0}
</style></head><body><home-aware-atlas id="c"></home-aware-atlas><script type="module">
import "/home-aware-atlas.js";
import { createDemo } from "/demo/adapter.js";
const card = document.getElementById("c");
card.setConfig({ type: "custom:home-aware-atlas", title: "Terrace house, fictional", height: 640 });
window.demo = createDemo(card, { start: "saved" });
</script></body></html>`;

const types = { ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/") return res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
  if (u.pathname === "/home-aware-atlas.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end(fs.readFileSync(DIST));
  const file = path.join(ROOT, "docs", path.normalize(u.pathname).replace(/^(\.\.[/\\])+/, ""));
  if (u.pathname.startsWith("/demo/") && fs.existsSync(file)) return res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" }).end(fs.readFileSync(file));
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

function shell() {
  const bundled = chromium.executablePath();
  if (bundled && fs.existsSync(bundled)) return undefined;
  for (const root of [process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), "Library/Caches/ms-playwright"), path.join(os.homedir(), ".cache/ms-playwright")].filter(Boolean)) {
    if (!fs.existsSync(root)) continue;
    for (const d of fs.readdirSync(root).filter((x) => x.startsWith("chromium_headless_shell-")).sort().reverse()) {
      for (const rel of ["chrome-headless-shell-mac-arm64/chrome-headless-shell", "chrome-headless-shell-linux64/chrome-headless-shell"]) {
        const exe = path.join(root, d, rel);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  throw new Error("Install a headless Chromium: npx playwright install chromium-headless-shell");
}

const browser = await chromium.launch({ headless: true, executablePath: shell(), args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.5 });
await page.goto(base);
await page.locator("svg.plan").waitFor();
const card = page.locator("#c");
const shot = async (name) => {
  await page.waitForTimeout(400);
  await card.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`wrote docs/images/${name}.png`);
};

await page.locator('[data-action="layer"][data-layer="climate"]').click();
await page.locator('[data-action="select"][data-room="front"]').click();
await shot("plan-climate");
await page.locator('[data-action="deselect"]').click();

await page.locator('[data-action="layer"][data-layer="lights"]').click();
await page.locator('[data-action="view"][data-view="dollhouse"]').click();
await page.locator(".scene-host canvas").waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
await shot("dollhouse");

await page.locator('[data-action="view"][data-view="photo"]').click();
await page.locator(".scene-host canvas").waitFor({ timeout: 60000 });
await page.waitForTimeout(5000);
await shot("photo");

await page.locator('[data-action="view"][data-view="plan"]').click();
await page.locator('[data-action="review"]').click();
await page.locator('[data-action="tab"][data-tab="links"]').click();
await page.locator('[data-action="focus-link"][data-link="study_door"]').click();
await shot("review-connections");

await browser.close();
server.close();
