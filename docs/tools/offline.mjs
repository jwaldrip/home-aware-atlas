// Builds docs/demo-offline.html: the demo page as one self-contained file,
// with the released card, the demo's in-memory Home Assistant, the styles,
// the mark and the images inlined. It opens straight from disk and makes no
// network requests. Run after `npm run build` (or point ATLAS_DIST at a bundle):
//
//   node docs/tools/offline.mjs [output.html]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DOCS = path.join(ROOT, "docs");
const DIST = process.env.ATLAS_DIST ? path.resolve(process.env.ATLAS_DIST) : path.join(ROOT, "dist/home-aware-atlas.js");
const OUT = path.resolve(process.argv[2] || path.join(DOCS, "demo-offline.html"));
if (!fs.existsSync(DIST)) throw new Error(`Build the card first (npm run build); missing ${DIST}`);

// One module: the released card first, then the demo wiring.
const bundled = await build({
  stdin: { contents: `import ${JSON.stringify(DIST)};\nimport "./demo/page.js";\n`, resolveDir: DOCS, loader: "js" },
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
  logLevel: "silent",
});
const script = bundled.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const dataUri = (file) => {
  const ext = path.extname(file).slice(1);
  const type = { png: "image/png", svg: "image/svg+xml", webp: "image/webp" }[ext];
  return `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
};

let html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
const css = fs.readFileSync(path.join(DOCS, "assets/atlas.css"), "utf8");
html = html.replace(/<link rel="stylesheet" href="assets\/atlas\.css">/, () => `<style>${css}</style>`);
html = html.replace(/<script type="module" src="home-aware-atlas\.js"><\/script>\s*<script type="module" src="demo\/page\.js"><\/script>/, () => `<script type="module">${script}</script>`);
html = html.replace(/(src|href)="((?:assets|images)\/[^"]+\.(?:png|svg|webp))"/g, (m, attr, rel) => `${attr}="${dataUri(path.join(DOCS, rel))}"`);
html = html.replace(/href="guide\.html"/g, 'href="https://jwaldrip.github.io/home-aware-atlas/guide.html"');
html = html.replace(/href="\.\/"/g, 'href="#title"');

const leftovers = [...html.matchAll(/(?:src|href)="(?!data:|https:|#)([^"]+)"/g)].map((m) => m[1]);
if (leftovers.length) throw new Error(`Unresolved local references: ${leftovers.join(", ")}`);
if (!html.includes('<script type="module">')) throw new Error("The page scripts were not inlined.");

fs.writeFileSync(OUT, html);
console.log(`wrote ${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KiB)`);
