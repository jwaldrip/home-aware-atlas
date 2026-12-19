// A clickable stand-in for the Home Aware Scan app: the walk, naming,
// doorways, north, export and build, ending in a real import into the card
// beside it. Drawn from the same fictional house as the rest of the demo.

import { LAYOUT } from "./data.js";

const STEPS = [
  { id: "walk", title: "Walk each room", body: "Hold the phone at chest height and walk the edges. Walls, doors and windows appear as you pass them." },
  { id: "name", title: "Name the rooms", body: "Each room gets the type the phone detected. Give it the name you use, so it matches your Home Assistant areas." },
  { id: "doors", title: "Check the doorways", body: "Tap any doorway the scan got wrong. Missed passages can be added later in Home Assistant, by hand." },
  { id: "north", title: "Set north, if you know it", body: "Optional. Type the bearing from a map. The app never reads the compass on its own, and Home Assistant asks you to confirm it before the sun is used." },
  { id: "export", title: "Save the scan", body: "The .hascan folder holds camera frames and depth. It stays on this phone and your own computer, never Home Assistant." },
  { id: "build", title: "Build on your computer", body: "The converter turns the scan into a .haatlas file: the measured layout and an optional photographic scene." },
  { id: "import", title: "Import to the card", body: "Open the Atlas card as an administrator and import the file. Nothing guides your home until you review and save." },
];

const NS = "http://www.w3.org/2000/svg";
const ground = LAYOUT.rooms.filter((r) => r.story === 0);
const ids = new Set(ground.map((r) => r.id));
const walls = LAYOUT.walls.filter((w) => ids.has(w.room));
const openings = LAYOUT.openings.filter((o) => o.rooms.some((r) => ids.has(r)));
const centre = (f) => [f.reduce((s, p) => s + p[0], 0) / f.length, f.reduce((s, p) => s + p[1], 0) / f.length];

export function mountScan({ phone, steps, onImport, onStep }) {
  let step = 0;
  let revealed = 1;
  let timer = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  steps.innerHTML = STEPS.map((s, i) => `<li><button type="button" data-step="${i}"><b>${String(i + 1).padStart(2, "0")}</b>${s.title}</button></li>`).join("");
  steps.addEventListener("click", (e) => {
    const b = e.target.closest("[data-step]");
    if (b) go(Number(b.dataset.step));
  });

  phone.innerHTML = `<div class="notch"></div><div class="screen"><header><span>Home Aware Scan</span><span data-count></span></header><svg viewBox="-1 -1.2 11 9.6" role="img" aria-label="Scan in progress"></svg><div class="ph-msg" aria-live="polite"></div></div>`;
  const svg = phone.querySelector("svg");
  const msg = phone.querySelector(".ph-msg");
  const count = phone.querySelector("[data-count]");

  function el(tag, attrs, parent = svg) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.appendChild(n);
    return n;
  }

  function draw() {
    svg.replaceChildren();
    const s = STEPS[step].id;
    const shown = ground.slice(0, s === "walk" ? revealed : ground.length);
    const shownIds = new Set(shown.map((r) => r.id));
    for (const r of shown) el("polygon", { points: r.floor.map((p) => p.join(",")).join(" "), fill: "rgba(223,232,217,0.08)" });
    const current = shown[shown.length - 1];
    if (s === "walk" && current) {
      const [cx, cz] = centre(current.floor);
      for (const [x, z] of current.floor) el("line", { x1: cx, y1: cz, x2: x, y2: z, stroke: "#4f8f7a", "stroke-width": 0.04, opacity: 0.7 });
      el("circle", { cx, cy: cz, r: 0.22, fill: "#f2c12e" });
    }
    for (const w of walls) if (shownIds.has(w.room)) el("line", { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], stroke: "#e9efe6", "stroke-width": 0.14, "stroke-linecap": "square" });
    for (const o of openings) {
      if (!o.rooms.some((r) => shownIds.has(r))) continue;
      const [x, , z] = o.center;
      const t = [-o.normal[2], o.normal[0]];
      const h = o.width / 2;
      el("line", { x1: x - t[0] * h, y1: z - t[1] * h, x2: x + t[0] * h, y2: z + t[1] * h, stroke: "#111614", "stroke-width": 0.18 });
      if (s === "doors" && o.kind !== "window") el("circle", { cx: x, cy: z, r: 0.26, fill: o.kind === "door" ? "#f2c12e" : "#4f8f7a", stroke: "#111614", "stroke-width": 0.05 });
      if (o.kind === "window") el("line", { x1: x - t[0] * h, y1: z - t[1] * h, x2: x + t[0] * h, y2: z + t[1] * h, stroke: "#2f6d8c", "stroke-width": 0.05 });
    }
    if (["name", "doors", "north", "export", "build", "import"].includes(s)) {
      for (const r of shown) {
        const [x, z] = centre(r.floor);
        const t = el("text", { x, y: z, "text-anchor": "middle", "font-size": 0.42, fill: "#fff", "font-family": "system-ui, sans-serif" });
        t.textContent = r.name;
        if (s === "name") {
          const u = el("text", { x, y: z + 0.5, "text-anchor": "middle", "font-size": 0.3, fill: "#8fa596", "font-family": "ui-monospace, monospace" });
          u.textContent = r.label;
        }
      }
    }
    if (s === "north") {
      const g = el("g", { transform: "translate(9 -0.4) rotate(-32)" });
      const label = el("text", { x: 9, y: 0.75, "text-anchor": "middle", "font-size": 0.34, fill: "#f2c12e", "font-family": "ui-monospace, monospace" });
      label.textContent = "32° typed";
      el("circle", { cx: 0, cy: 0, r: 0.55, fill: "none", stroke: "#8fa596", "stroke-width": 0.04 }, g);
      el("path", { d: "M0 -0.5 0.18 0.1 -0.18 0.1Z", fill: "#f2c12e" }, g);
    }
    count.textContent = s === "walk" ? `${revealed} of ${ground.length} rooms` : `${ground.length} rooms`;
    const info = STEPS[step];
    const action =
      s === "walk" ? (revealed < ground.length ? "Next room" : "Done walking") : s === "import" ? "Send to the card" : s === "build" ? "I built the file" : "Continue";
    msg.innerHTML = `<b>${info.title}</b>${info.body}<button type="button" class="ph-act">${action}</button>`;
    msg.querySelector(".ph-act").addEventListener("click", advance);
    steps.querySelectorAll("button").forEach((b, i) => {
      b.toggleAttribute("data-done", i < step);
      if (i === step) b.setAttribute("aria-current", "step");
      else b.removeAttribute("aria-current");
    });
  }

  function advance() {
    if (STEPS[step].id === "walk" && revealed < ground.length) {
      revealed++;
      return draw();
    }
    if (STEPS[step].id === "import") return onImport();
    go(step + 1);
  }

  function go(i) {
    clearInterval(timer);
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    if (STEPS[step].id === "walk") revealed = 1;
    draw();
    onStep?.(STEPS[step].id);
    if (STEPS[step].id === "walk" && !reduced) {
      timer = setInterval(() => {
        if (revealed >= ground.length || STEPS[step].id !== "walk") return clearInterval(timer);
        revealed++;
        draw();
      }, 1600);
    }
  }

  go(0);
  return { go, get step() { return STEPS[step].id; } };
}
