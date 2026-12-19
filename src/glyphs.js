// Stroke glyphs drawn for this card on a 24 unit grid. Used inside the plan
// (markers) and on buttons, so the card never depends on an icon font loading.

export const GLYPHS = {
  light: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.8.6 1.1 1.4 1.1 2.2h5c0-.8.3-1.6 1.1-2.2A6 6 0 0 0 12 3Z",
  climate: "M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0ZM12 9v7",
  air: "M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7",
  occupancy: "M12 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM7 21v-6l-1.5-1.5V10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v3.5L17 15v6M12 13v8",
  opening: "M5 21V4h9v17M14 6l5 1.5V21H5M11 13h1",
  switch: "M7 7h10a5 5 0 0 1 0 10H7A5 5 0 0 1 7 7ZM16 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z",
  sensor: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4",
  plan: "M3 4h18v16H3ZM11 4v7H3M11 15v5M15 11h6",
  dollhouse: "M12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8",
  photo: "M4 7h3l2-3h6l2 3h3v13H4ZM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z",
  upload: "M12 15V3M7 8l5-5 5 5M4 15v5h16v-5",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3",
  check: "M4 12.5 9 17.5 20 6.5",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5Z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  close: "M6 6l12 12M18 6 6 18",
  review: "M5 4h10l4 4v12H5ZM9 12l2 2 4-4M14 4v5h5",
  power: "M12 3v8M7 6.3a7 7 0 1 0 10 0",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v6M12 7.5v.5",
  link: "M9 15 15 9M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1",
  stairs: "M3 20h4v-4h4v-4h4V8h4V4",
};

/** Inline SVG markup for a glyph. Callers pass a trusted glyph name only. */
export function glyph(name, size = 18, extra = "") {
  const d = GLYPHS[name] || GLYPHS.sensor;
  return `<svg class="g" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" focusable="false" ${extra}><path d="${d}"/></svg>`;
}
