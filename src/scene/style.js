// Scene overlay styles, tone palette and glyphs. Colors follow Home Assistant's own state
// variables so the 3D view reads like the rest of the dashboard, with fallbacks for demos.

export const TONES = {
  on: ['--state-light-active-color', '#ff9800'],
  heat: ['--state-climate-heat-color', '#ff8100'],
  cool: ['--state-climate-cool-color', '#2b9af9'],
  occupied: ['--state-binary_sensor-occupancy-on-color', '#2e9e6a'],
  open: ['--state-binary_sensor-door-on-color', '#e8590c'],
  closed: ['--state-binary_sensor-door-off-color', '#7b8a80'],
  clear: ['--state-inactive-color', '#8a8f94'],
  off: ['--state-inactive-color', '#8a8f94'],
  reading: ['--primary-text-color', '#3c4043'],
  passage: ['--secondary-text-color', '#727272'],
  unknown: ['--disabled-text-color', '#9e9e9e'],
  disabled: ['--disabled-text-color', '#bdbdbd'],
  selected: ['--primary-color', '#03a9f4'],
  air: ['--state-fan-active-color', '#00a5b5'],
};

/** Resolve tone colors against the host's computed theme. */
export function resolveTones(el) {
  const cs = typeof getComputedStyle === 'function' && el ? getComputedStyle(el) : null;
  const out = {};
  for (const [tone, [cssVar, fallback]] of Object.entries(TONES)) {
    const v = cs?.getPropertyValue(cssVar).trim();
    out[tone] = v && /^#|^rgb|^hsl/.test(v) ? v : fallback;
  }
  return out;
}

const P = {
  light: 'M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V17h5.2v-1.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Zm-2.6 15.5h5.2V20a1 1 0 0 1-1 1h-3.2a1 1 0 0 1-1-1v-1.5Z',
  climate: 'M12 2.5a2.5 2.5 0 0 0-2.5 2.5v8.3a4.5 4.5 0 1 0 5 0V5A2.5 2.5 0 0 0 12 2.5Zm0 2a.5.5 0 0 1 .5.5v9.4l.5.3a2.5 2.5 0 1 1-2 0l.5-.3V5a.5.5 0 0 1 .5-.5Z',
  temperature: 'M12 2.5a2.5 2.5 0 0 0-2.5 2.5v8.3a4.5 4.5 0 1 0 5 0V5A2.5 2.5 0 0 0 12 2.5Zm-1 6h2v6.2a2.2 2.2 0 1 1-2 0Z',
  humidity: 'M12 3.2S6.5 9.4 6.5 13.8a5.5 5.5 0 0 0 11 0C17.5 9.4 12 3.2 12 3.2Z',
  fan: 'M12 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8Zm.6-7.6c3 0 3.4 3.6 1.2 5.6l-.7.6a2.9 2.9 0 0 0-2.6-.5C9.4 5.6 9.7 3 12.6 3Zm7.6 10c0 3-3.6 3.4-5.6 1.2l-.6-.7c.3-.8.4-1.7.1-2.5 3.1-1.1 6.1-.9 6.1 2Zm-9 7.9c-2.8 0-3.2-3.5-1-5.4l.7-.6c.8.3 1.7.4 2.5.1 1 3.1.7 5.9-2.2 5.9ZM3.9 11c0-3 3.5-3.3 5.4-1.1l.6.7c-.3.8-.4 1.7-.1 2.5C6.7 14.2 3.9 13.9 3.9 11Z',
  air: 'M3 8.5h10.5a2.5 2.5 0 1 0-2.4-3.2M3 12h15.5a2.5 2.5 0 1 1-2.4 3.2M3 15.5h7',
  motion: 'M13.5 4.5a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0ZM10 8.4l-3 1.5V13h1.8v-1.9l1.2-.5-1.4 6.9-3.4-.6-.3 1.8 5 .9.9-4 1.9 1.8V21h1.8v-4.4l-1.9-1.9.6-2.8c.9 1.1 2.3 1.9 3.9 1.9v-1.8c-1.4 0-2.5-.8-3-1.9l-.8-1.5c-.4-.7-1.1-1.1-1.9-1.1-.3 0-.6.1-.9.2Z',
  person: 'M12 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Zm0 9c4 0 7 1.8 7 4v2H5v-2c0-2.2 3-4 7-4Z',
  door: 'M6 3h10.5a1 1 0 0 1 1 1v15.5H19V21H5v-1.5h1V4a1 1 0 0 1 1-1Zm1.5 1.5v15h8.5v-15Zm6 7a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  window: 'M4 4h16v16H4Zm1.6 1.6v5.6h5.6V5.6Zm7.2 0v5.6h5.6V5.6Zm-7.2 7.2v5.6h5.6v-5.6Zm7.2 0v5.6h5.6v-5.6Z',
  stairs: 'M3 19h5v-4h4v-4h4V7h5v2h-3v4h-4v4H10v4H3Z',
  automation: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8.3 5.1-1.8-.3a6.6 6.6 0 0 1-.6 1.5l1.1 1.5-1.8 1.8-1.5-1.1a6.6 6.6 0 0 1-1.5.6l-.3 1.8h-2.6l-.3-1.8a6.6 6.6 0 0 1-1.5-.6l-1.5 1.1-1.8-1.8 1.1-1.5a6.6 6.6 0 0 1-.6-1.5l-1.8-.3v-2.6l1.8-.3c.1-.5.3-1 .6-1.5L5.1 7.5l1.8-1.8 1.5 1.1c.5-.3 1-.5 1.5-.6l.3-1.8h2.6l.3 1.8c.5.1 1 .3 1.5.6l1.5-1.1 1.8 1.8-1.1 1.5c.3.5.5 1 .6 1.5l1.8.3Z',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  zoomIn: 'M12 5v14M5 12h14',
  zoomOut: 'M5 12h14',
  top: 'M4 6.5 12 3l8 3.5-8 3.5Zm0 0V17l8 3.5 8-3.5V6.5M12 10v10.5',
  angled: 'M12 3 4 7v10l8 4 8-4V7Zm0 2.2 5.6 2.8L12 10.8 6.4 8Z',
};

const STROKED = new Set(['air', 'fit', 'zoomIn', 'zoomOut', 'top']);

export function icon(name, size = 18) {
  const d = P[name] ?? P.automation;
  const paint = STROKED.has(name)
    ? 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'
    : 'fill="currentColor"';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path ${paint} d="${d}"/></svg>`;
}

export const CSS = `
.has3d{position:absolute;inset:0;overflow:hidden;border-radius:inherit;font-family:var(--paper-font-body1_-_font-family,inherit);
  color:var(--primary-text-color,#212121);-webkit-user-select:none;user-select:none;touch-action:none;contain:strict}
.has3d canvas{display:block;width:100%;height:100%;outline:none;cursor:grab}
.has3d canvas:active{cursor:grabbing}
.has3d canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--primary-color,#03a9f4)}
.has3d-markers{position:absolute;inset:0;pointer-events:none}
.has3d-m{position:absolute;left:0;top:0;display:flex;align-items:center;gap:4px;height:30px;min-width:30px;box-sizing:border-box;
  padding:0 6px;margin:0;border-radius:15px;border:2px solid var(--t);color:var(--t);font:600 12px/1 inherit;
  background:var(--card-background-color,#fff);box-shadow:0 1px 3px rgba(0,0,0,.28);pointer-events:auto;cursor:pointer;
  justify-content:center;will-change:transform;transition:opacity .2s}
.has3d-m[data-passive]{pointer-events:none}
.has3d-m:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.has3d-m[data-tone=on]{background:var(--t);color:#2a1a00;box-shadow:0 0 0 calc(2px + 6px*var(--lvl,1)) color-mix(in srgb,var(--t) 32%,transparent),0 1px 3px rgba(0,0,0,.3)}
.has3d-m[data-tone=heat],.has3d-m[data-tone=cool],.has3d-m[data-tone=occupied],.has3d-m[data-tone=open]{background:var(--t);color:#fff}
.has3d-m[data-proposed],.has3d-m[data-tone=unknown]{border-style:dashed}
.has3d-m[data-dim]{opacity:.45}
.has3d-m .v{white-space:nowrap}
.has3d-m .n{position:absolute;top:calc(100% + 5px);left:50%;transform:translateX(-50%);white-space:nowrap;padding:3px 7px;border-radius:6px;
  font:500 12px/1.3 inherit;color:var(--primary-text-color,#212121);background:var(--card-background-color,#fff);
  box-shadow:0 1px 4px rgba(0,0,0,.25);opacity:0;pointer-events:none;transition:opacity .12s}
.has3d-m:hover .n,.has3d-m:focus-visible .n{opacity:1}
.has3d-tools{position:absolute;right:10px;bottom:10px;display:flex;flex-direction:column;gap:6px}
.has3d-tools button{width:40px;height:40px;display:grid;place-items:center;border:0;border-radius:12px;padding:0;cursor:pointer;
  color:var(--primary-text-color,#212121);background:color-mix(in srgb,var(--card-background-color,#fff) 90%,transparent);
  box-shadow:0 1px 3px rgba(0,0,0,.25);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.has3d-tools button:hover{color:var(--primary-color,#03a9f4)}
.has3d-tools button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.has3d-tools button[aria-pressed=true]{color:var(--primary-color,#03a9f4)}
.has3d-note{position:absolute;left:10px;top:10px;max-width:calc(100% - 20px);box-sizing:border-box;padding:6px 10px;border-radius:10px;
  font:500 12px/1.4 inherit;color:var(--primary-text-color,#212121);background:color-mix(in srgb,var(--card-background-color,#fff) 92%,transparent);
  box-shadow:0 1px 3px rgba(0,0,0,.2)}
.has3d-note:empty{display:none}
.has3d-hint{position:absolute;left:10px;bottom:10px;max-width:calc(100% - 70px);font:500 12px/1.4 inherit;
  color:var(--secondary-text-color,#5f6368);opacity:.9;transition:opacity .6s;pointer-events:none}
.has3d-hint[hidden]{display:block;opacity:0}
.has3d-fallback{position:absolute;inset:0;display:grid;place-items:center;padding:24px;box-sizing:border-box;text-align:center;
  font:500 14px/1.5 inherit;color:var(--secondary-text-color,#5f6368)}
@media (prefers-reduced-motion:reduce){.has3d-m,.has3d-hint,.has3d-m .n{transition:none}}
`;
