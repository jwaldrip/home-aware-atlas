// Wires the Pages demo: the live card in the opening sheet and the
// scan-to-Atlas walk. Both cards are the real component; their Home
// Assistant is the in-memory stand-in from adapter.js.

import { createDemo } from "./adapter.js";
import { mountScan } from "./scan.js";

await customElements.whenDefined("home-aware-atlas");

const live = document.getElementById("live-card");
if (live) {
  live.setConfig({ type: "custom:home-aware-atlas", title: "Terrace house, fictional" });
  window.atlasDemo = createDemo(live, { start: "saved" });
  document.querySelectorAll("[data-walk-out]").forEach((b) =>
    b.addEventListener("click", () => {
      const occupied = window.atlasDemo.states["binary_sensor.demo_living_room_motion"].state === "on";
      window.atlasDemo.setState("binary_sensor.demo_living_room_motion", occupied ? "off" : "on");
      b.textContent = occupied ? "Walk back in" : "Walk out of the front room";
    }),
  );
}

const walkCard = document.getElementById("walk-card");
const phone = document.getElementById("phone");
const steps = document.getElementById("walk-steps");
if (walkCard && phone && steps) {
  walkCard.setConfig({ type: "custom:home-aware-atlas", title: "Atlas card" });
  let walk = createDemo(walkCard, { start: "empty" });
  const cli = document.getElementById("walk-cli");
  mountScan({
    phone,
    steps,
    onStep(id) {
      cli?.toggleAttribute("data-active", id === "build");
      if (id !== "import" && walk.atlas.model) {
        walk.destroy();
        walk = createDemo(walkCard, { start: "empty" });
        walkCard.load();
      }
    },
    onImport() {
      walkCard.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
      return walkCard.importAtlas(walk.archive());
    },
  });
}
