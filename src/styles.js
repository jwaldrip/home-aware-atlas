// Card styles. Colours come from the Home Assistant theme so the drawing
// reads in light and dark themes; the drafting conventions (poché walls,
// hairline furniture, square corners) are the card's own.

export const STYLES = `
:host {
  display: block;
  --atlas-paper: var(--ha-card-background, var(--card-background-color, #fbfbfa));
  --atlas-ink: var(--primary-text-color, #1d1f21);
  --atlas-muted: var(--secondary-text-color, #5c6166);
  --atlas-line: var(--divider-color, rgba(0, 0, 0, 0.14));
  --atlas-accent: var(--primary-color, #2f6f8f);
  --atlas-warn: var(--warning-color, #c2771b);
  --atlas-bad: var(--error-color, #b3261e);
  --atlas-good: var(--success-color, #2e7d4f);
  --atlas-floor: color-mix(in srgb, var(--atlas-ink) 4%, var(--atlas-paper));
  --atlas-floor-off: color-mix(in srgb, var(--atlas-ink) 9%, var(--atlas-paper));
  --atlas-radius: 4px;
  font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, system-ui, sans-serif));
  color: var(--atlas-ink);
}
* { box-sizing: border-box; }
ha-card, .card { display: block; overflow: hidden; background: var(--atlas-paper); border-radius: var(--ha-card-border-radius, 12px); }
.wrap { container-type: inline-size; position: relative; }
.title-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 14px 16px 0; }
.title-row h2 { margin: 0; font-size: 1.15rem; font-weight: 600; letter-spacing: 0; }
.title-row .meta { color: var(--atlas-muted); font-size: 0.82rem; }

.toolbar { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--atlas-line); }
.seg { display: inline-flex; border: 1px solid var(--atlas-line); border-radius: var(--atlas-radius); overflow: hidden; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
.seg button { appearance: none; border: 0; border-right: 1px solid var(--atlas-line); background: transparent; color: var(--atlas-muted); font: inherit; font-size: 0.85rem; padding: 7px 11px; display: inline-flex; gap: 6px; align-items: center; cursor: pointer; white-space: nowrap; min-height: 36px; }
.seg button:last-child { border-right: 0; }
.seg button[aria-pressed="true"] { background: var(--atlas-ink); color: var(--atlas-paper); }
.seg button:disabled { opacity: 0.45; cursor: not-allowed; }
@container (max-width: 560px) {
  /* Phones: every choice visible, no hidden horizontal scroll. Layers become two rows of three. */
  .seg.views, .seg.layers { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; overflow: visible; }
  .seg.views button, .seg.layers button { justify-content: center; padding: 7px 4px; }
  .seg.layers button:nth-child(3n) { border-right: 0; }
  .seg.layers button:nth-child(-n + 3) { border-bottom: 1px solid var(--atlas-line); }
}
.seg button:focus-visible, .b:focus-visible, .toggle:focus-visible, select:focus-visible, input:focus-visible, [role="button"]:focus-visible { outline: 2px solid var(--atlas-accent); outline-offset: 2px; }

.body { display: grid; grid-template-columns: 1fr; }
@container (min-width: 760px) {
  .body { grid-template-columns: minmax(0, 1fr) minmax(300px, 34%); }
  .side { border-left: 1px solid var(--atlas-line); border-top: 0 !important; max-height: var(--atlas-height, 640px); overflow: auto; }
}
.stage { position: relative; min-height: 420px; height: var(--atlas-height, 520px); background: var(--atlas-paper); touch-action: none; overflow: hidden; }
@container (max-width: 520px) { .stage { height: auto; aspect-ratio: 4 / 5; min-height: 420px; max-height: 78vh; } }
.side { border-top: 1px solid var(--atlas-line); padding: 14px 16px 18px; min-width: 0; }

svg.plan { position: absolute; inset: 0; width: 100%; height: 100%; display: block; user-select: none; -webkit-user-select: none; }
svg.plan.placing { cursor: crosshair; }
.plan .floor { fill: var(--atlas-floor); stroke: none; cursor: pointer; }
.plan .floor.unmapped { fill: url(#ha-hatch); }
.plan .hatch { stroke: var(--atlas-line); stroke-width: 0.03; }
.plan .floor.selected { fill: color-mix(in srgb, var(--atlas-accent) 14%, var(--atlas-paper)); }
.plan .wash { pointer-events: none; mix-blend-mode: multiply; }
.plan .sel-outline { fill: none; stroke: var(--atlas-accent); pointer-events: none; stroke-linejoin: round; }
:host([data-dark]) .plan .wash { mix-blend-mode: screen; }
.plan .objects rect { fill: none; stroke: var(--atlas-muted); opacity: 0.45; }
.plan .walls line { stroke: var(--atlas-ink); stroke-linecap: square; }
.plan .opening .cut { stroke: var(--atlas-paper); }
.plan .opening .leaf { stroke: var(--atlas-ink); }
.plan .opening .swing, .plan .opening .jamb, .plan .opening .stair, .plan .opening .tread { fill: none; stroke: var(--atlas-muted); }
.plan .opening .glass { stroke: var(--atlas-ink); }
.plan .opening .hit { fill: transparent; cursor: pointer; }
.plan .opening .state-dot { fill: var(--atlas-muted); stroke: var(--atlas-paper); stroke-width: 0.03; }
.plan .opening.s-open .state-dot { fill: var(--atlas-good); }
.plan .opening.s-closed .state-dot { fill: var(--atlas-ink); }
.plan .opening.s-unknown .state-dot { fill: var(--atlas-warn); }
.plan .opening.s-disabled { opacity: 0.35; }
.plan .opening.selected .cut { stroke: color-mix(in srgb, var(--atlas-accent) 45%, var(--atlas-paper)); }
.plan .manual { stroke: var(--atlas-accent); fill: none; cursor: pointer; }
.plan .manual.disabled { opacity: 0.35; }
.plan .manual.selected { stroke: var(--atlas-ink); }
.plan .zone polygon { fill: none; stroke: var(--atlas-accent); opacity: 0.8; pointer-events: none; }
.plan .zone-1 polygon { stroke: var(--atlas-warn); }
.plan .zone-2 polygon { stroke: var(--atlas-good); }
.plan .recent path { fill: none; stroke: var(--atlas-accent); stroke-linecap: round; pointer-events: none; }
.plan .arrowhead { fill: var(--atlas-accent); }
.plan .room-label { cursor: pointer; }
.plan .room-label text { text-anchor: middle; fill: var(--atlas-ink); paint-order: stroke; stroke: var(--atlas-paper); stroke-width: 0.08; stroke-linejoin: round; }
.plan .room-label .name { font-weight: 600; }
.plan .room-label .reading { fill: var(--atlas-muted); font-variant-numeric: tabular-nums; }
.plan .marker { cursor: pointer; }
.plan .marker .disc { fill: var(--atlas-paper); stroke: var(--atlas-muted); }
.plan .marker .glyph { fill: none; stroke: var(--atlas-muted); stroke-linecap: round; stroke-linejoin: round; }
.plan .marker.on .disc { stroke: var(--atlas-ink); }
.plan .marker.on .glyph { stroke: var(--atlas-ink); }
.plan .marker.k-light.on .disc { fill: rgb(255, 214, 140); stroke: rgb(150, 98, 20); }
.plan .marker.k-light.on .glyph { stroke: rgb(110, 70, 10); }
.plan .marker .glow { fill: rgb(255, 196, 92); opacity: 0.32; pointer-events: none; }
.plan .marker.proposed .disc { stroke: var(--atlas-accent); }
.plan .marker.focus .disc { stroke: var(--atlas-accent); stroke-width: 0.06; }
.plan .marker.missing { opacity: 0.4; }
.plan .cluster .stack { opacity: 0.85; }
.plan .cluster .count-bg { fill: var(--atlas-ink); }
.plan .cluster .cluster-n { fill: var(--atlas-paper); text-anchor: middle; font-weight: 700; font-variant-numeric: tabular-nums; }
.picker { position: absolute; z-index: 4; background: var(--atlas-paper); border: 1px solid var(--atlas-line); border-radius: 8px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18); padding: 6px 12px 8px; max-height: calc(100% - 16px); overflow: auto; }
.picker header { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 0.86rem; }
.picker .ent:last-child { border-bottom: 0; }
.plan .scale line { stroke: var(--atlas-ink); }
.plan .scale text { fill: var(--atlas-muted); }

.compass { position: absolute; top: 10px; right: 10px; width: 46px; height: 46px; border: 1px solid var(--atlas-line); border-radius: 50%; background: var(--atlas-paper); display: grid; place-items: center; font-size: 0.7rem; color: var(--atlas-muted); pointer-events: none; }
.compass i { position: absolute; inset: 3px; transform: rotate(var(--north, 0deg)); font-style: normal; }
.compass i::before { content: ""; position: absolute; left: 50%; top: 13px; width: 0; height: 0; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-bottom: 14px solid var(--atlas-ink); }
.compass i::after { content: ""; position: absolute; left: 50%; top: 27px; width: 0; height: 0; transform: translateX(-50%); border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 10px solid var(--atlas-line); }
.compass b { position: absolute; top: 0; left: 50%; transform: translateX(-50%); font-weight: 700; color: var(--atlas-ink); font-size: 0.66rem; line-height: 1; }
.compass.unconfirmed { border-style: dashed; }
.compass.unconfirmed i::before { border-bottom-color: var(--atlas-muted); }
.zoom { position: absolute; left: 10px; top: 10px; display: flex; flex-direction: column; gap: 4px; }
.zoom button { width: 36px; height: 36px; display: grid; place-items: center; border: 1px solid var(--atlas-line); border-radius: var(--atlas-radius); background: var(--atlas-paper); color: var(--atlas-ink); cursor: pointer; }
.banner { position: absolute; left: 10px; right: 10px; bottom: 10px; background: var(--atlas-ink); color: var(--atlas-paper); padding: 8px 12px; border-radius: var(--atlas-radius); font-size: 0.85rem; display: flex; gap: 10px; align-items: center; justify-content: space-between; }
.banner .b { border-color: color-mix(in srgb, var(--atlas-paper) 40%, transparent); color: var(--atlas-paper); }
.scene-host { position: absolute; inset: 0; min-height: 420px; }
.scene-msg { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; padding: 24px; color: var(--atlas-muted); }

.g { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.b { appearance: none; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--atlas-line); background: transparent; color: var(--atlas-ink); font: inherit; font-size: 0.88rem; padding: 7px 12px; border-radius: var(--atlas-radius); cursor: pointer; min-height: 36px; }
.b.primary { background: var(--atlas-ink); color: var(--atlas-paper); border-color: var(--atlas-ink); }
.b.danger { color: var(--atlas-bad); border-color: color-mix(in srgb, var(--atlas-bad) 40%, var(--atlas-line)); }
.b.danger.primary { background: var(--atlas-bad); color: #fff; border-color: var(--atlas-bad); }
.b.small { font-size: 0.8rem; padding: 4px 9px; min-height: 30px; }
.b.icon-only span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.b.icon-only { padding: 6px; }
.b[aria-pressed="true"] { background: var(--atlas-accent); color: #fff; border-color: var(--atlas-accent); }
.b:disabled { opacity: 0.5; cursor: not-allowed; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }

.side h3 { margin: 0 0 8px; font-size: 1rem; font-weight: 600; }
.side h4 { margin: 16px 0 6px; font-size: 0.78rem; font-weight: 600; color: var(--atlas-muted); }
.note, .hint { color: var(--atlas-muted); font-size: 0.85rem; line-height: 1.45; margin: 6px 0 10px; }
.reading-line { margin: 4px 0 2px; font-size: 0.9rem; }
.error { color: var(--atlas-bad); font-size: 0.88rem; margin: 0 0 10px; }
.drawer-head, .review-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.drawer-head p { margin: 0; color: var(--atlas-muted); font-size: 0.82rem; }
.ents { list-style: none; margin: 0; padding: 0; }
.ent { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--atlas-line); padding: 4px 0; }
.ent.unavailable { opacity: 0.55; }
.ent-name { appearance: none; border: 0; background: none; color: inherit; font: inherit; display: flex; gap: 10px; align-items: center; text-align: left; padding: 6px 0; cursor: pointer; min-width: 0; flex: 1; }
.ent-name span { display: flex; flex-direction: column; min-width: 0; }
.ent-name b { font-weight: 500; font-size: 0.9rem; overflow-wrap: anywhere; }
.ent-name small { color: var(--atlas-muted); font-size: 0.78rem; overflow-wrap: anywhere; }
.toggle { appearance: none; width: 44px; height: 26px; border-radius: 13px; border: 1px solid var(--atlas-line); background: var(--atlas-floor-off); position: relative; cursor: pointer; flex: none; }
.toggle span { position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: var(--atlas-paper); box-shadow: 0 1px 2px rgba(0,0,0,0.3); transition: transform 0.15s; }
.toggle[aria-checked="true"] { background: var(--atlas-accent); border-color: var(--atlas-accent); }
.toggle[aria-checked="true"] span { transform: translateX(18px); }
.room-list { list-style: none; margin: 0; padding: 0; }
.room-list button { appearance: none; width: 100%; display: flex; justify-content: space-between; gap: 10px; border: 0; border-bottom: 1px solid var(--atlas-line); background: none; color: inherit; font: inherit; padding: 9px 0; cursor: pointer; text-align: left; }
.room-list span { color: var(--atlas-muted); font-variant-numeric: tabular-nums; }
.mini-list { list-style: none; margin: 0; padding: 0; }
.mini-list li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; border-bottom: 1px solid var(--atlas-line); padding: 6px 0; font-size: 0.86rem; }
.mini-list small { color: var(--atlas-muted); font-size: 0.78rem; }
.mini-list.zones li { flex-direction: column; }
.swatch { display: inline-block; width: 0.8em; height: 0.8em; border: 1px solid var(--atlas-line); vertical-align: -0.1em; margin-left: 4px; }
.facts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; margin: 14px 0 0; }
.facts div { border-top: 1px solid var(--atlas-line); padding-top: 6px; }
.facts dt { font-size: 0.74rem; color: var(--atlas-muted); }
.facts dd { margin: 2px 0 0; font-size: 0.88rem; }

.empty { padding: 30px 20px 26px; max-width: 520px; margin: 0 auto; text-align: left; }
.empty h3 { font-size: 1.15rem; margin: 10px 0 6px; }
.empty p { color: var(--atlas-muted); line-height: 1.5; }
.empty-art { width: 100%; max-width: 280px; display: block; }
.empty-art .ea-wall { fill: none; stroke: var(--atlas-ink); stroke-width: 6; stroke-linejoin: miter; }
.empty-art .ea-gap { stroke: var(--atlas-paper); stroke-width: 8; }
.empty-art .ea-rays path { stroke: var(--atlas-accent); stroke-width: 1; opacity: 0.7; }
.empty-art .ea-eye { fill: var(--atlas-accent); }
code { font-family: var(--code-font-family, ui-monospace, monospace); font-size: 0.9em; }

.tabs { display: flex; gap: 0; border-bottom: 1px solid var(--atlas-line); margin: 6px -16px 12px; padding: 0 12px; overflow-x: auto; scrollbar-width: none; }
.tabs button { appearance: none; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--atlas-muted); font: inherit; font-size: 0.86rem; padding: 9px 9px; cursor: pointer; white-space: nowrap; min-height: 40px; }
.tabs button[aria-selected="true"] { color: var(--atlas-ink); border-bottom-color: var(--atlas-ink); font-weight: 600; }
.count { display: inline-block; min-width: 1.4em; padding: 0 4px; background: var(--atlas-bad); color: #fff; border-radius: 3px; font-size: 0.72rem; text-align: center; }
.form-list { list-style: none; margin: 0; padding: 0; }
.form-list > li { border-bottom: 1px solid var(--atlas-line); padding: 9px 0; display: grid; gap: 6px; }
.form-list > li > label { display: flex; flex-direction: column; }
.form-list small { color: var(--atlas-muted); font-size: 0.78rem; }
select, input[type="number"] { font: inherit; font-size: 0.88rem; color: var(--atlas-ink); background: var(--atlas-paper); border: 1px solid var(--atlas-line); border-radius: var(--atlas-radius); padding: 6px 8px; min-height: 36px; max-width: 100%; }
.sub { display: grid; gap: 4px; font-size: 0.8rem; color: var(--atlas-muted); margin: 0; }
.sub.warn { color: var(--atlas-warn); }
.link-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.link-title { appearance: none; border: 0; background: none; color: inherit; font: inherit; display: flex; gap: 8px; align-items: center; text-align: left; cursor: pointer; padding: 0; }
.link-title span { display: flex; flex-direction: column; }
.link-title b { font-weight: 500; font-size: 0.9rem; }
.link-row.selected { background: color-mix(in srgb, var(--atlas-accent) 8%, transparent); }
.link-row.off { opacity: 0.6; }
.link-rooms { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.82rem; color: var(--atlas-muted); }
.link-rooms select { flex: 1 1 120px; }
.check { display: inline-flex; gap: 6px; align-items: center; font-size: 0.85rem; cursor: pointer; }
.check input, .consent input { width: 18px; height: 18px; accent-color: var(--atlas-accent); }
.add-link { border: 1px dashed var(--atlas-line); border-radius: var(--atlas-radius); margin: 14px 0 0; padding: 10px; display: flex; flex-wrap: wrap; gap: 6px; }
.add-link legend { font-size: 0.8rem; color: var(--atlas-muted); padding: 0 4px; }
.dev-room header { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.dev-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.dev.proposed .ent-name small { color: var(--atlas-accent); }
.dev.placing { background: color-mix(in srgb, var(--atlas-accent) 10%, transparent); }
.add-dev { margin: 8px 0 0; }
.bulk { margin: 0 0 6px; }
.north-edit { display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap; }
.north-dial { position: relative; width: 72px; height: 72px; color: var(--atlas-muted); }
.north-dial .g { transform: rotate(var(--north)); width: 72px; height: 72px; }
.north-dial span { position: absolute; top: -4px; left: 50%; transform: translateX(-50%); font-size: 0.75rem; font-weight: 700; color: var(--atlas-ink); }
.field { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 0.88rem; }
.field input { width: 90px; }
.consent { display: flex; gap: 10px; align-items: flex-start; margin: 14px 0 6px; padding: 12px; border: 1px solid var(--atlas-line); border-radius: var(--atlas-radius); font-size: 0.85rem; line-height: 1.45; cursor: pointer; }
.consent span { display: flex; flex-direction: column; gap: 4px; color: var(--atlas-muted); }
.consent b { color: var(--atlas-ink); font-weight: 600; }
.errors { color: var(--atlas-bad); font-size: 0.85rem; padding-left: 18px; margin: 10px 0; }
.ok { color: var(--atlas-good); display: flex; align-items: center; gap: 6px; font-size: 0.88rem; }

.scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.35); z-index: 5; }
.dialog { position: absolute; z-index: 6; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(420px, calc(100% - 32px)); background: var(--atlas-paper); color: var(--atlas-ink); border-radius: 8px; padding: 18px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3); }
.dialog h3 { margin: 0 0 8px; font-size: 1.05rem; }
.dialog p { margin: 0; color: var(--atlas-muted); line-height: 1.45; font-size: 0.9rem; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
@media (prefers-reduced-motion: reduce) { .toggle span { transition: none; } }
`;
