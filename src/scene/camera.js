// Camera framing math. Pure apart from plain arrays.

export const VIEWS = {
  // Azimuth is measured from +Z toward +X; elevation above the horizon. Degrees.
  dollhouse: { azimuth: 35, elevation: 52, fov: 40 },
  photo: { azimuth: 25, elevation: 28, fov: 55 },
  top: { azimuth: 0, elevation: 89, fov: 40 },
};

/** Box corners as points. */
export function boxCorners(box) {
  const out = [];
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) out.push([x, y, z]);
  return out;
}

/** Position that frames the box from a given direction. See framePoints. */
export function frameBox(box, view, aspect, margin = 1.08) {
  return framePoints(boxCorners(box), view, aspect, margin);
}

/**
 * Tightest camera from a given direction that keeps every point inside the view, with the
 * target shifted so the projected extent is centered (an L-shaped plan fills the frame
 * rather than its bounding box). aspect width/height; fov vertical degrees; margin >= 1.
 * Returns {target:[x,y,z], position:[x,y,z], distance}.
 */
export function framePoints(points, { azimuth, elevation, fov }, aspect, margin = 1.08) {
  const tanV = Math.tan((fov * Math.PI) / 360) / margin;
  const tanH = tanV * Math.max(0.2, aspect);
  const az = (azimuth * Math.PI) / 180;
  const el = (Math.min(89.5, elevation) * Math.PI) / 180;
  const back = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const right = [Math.cos(az), 0, -Math.sin(az)];
  const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
  const c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
  // For camera offset (a, b) along right/up and distance d along back, point i with
  // coordinates (r, u, t) is visible when |r - a| <= tanH (d - t) and |u - b| <= tanV (d - t).
  const local = points.map((p) => {
    const o = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    return [
      o[0] * right[0] + o[1] * right[1] + o[2] * right[2],
      o[0] * up[0] + o[1] * up[1] + o[2] * up[2],
      o[0] * back[0] + o[1] * back[1] + o[2] * back[2],
    ];
  });
  let hiR = -Infinity, loR = Infinity, hiU = -Infinity, loU = Infinity;
  for (const [r, u, t] of local) {
    hiR = Math.max(hiR, r + tanH * t); loR = Math.min(loR, r - tanH * t);
    hiU = Math.max(hiU, u + tanV * t); loU = Math.min(loU, u - tanV * t);
  }
  let distance = Math.max(0.6, (hiR - loR) / (2 * tanH), (hiU - loU) / (2 * tanV));
  let a = (hiR + loR) / 2, b = (hiU + loU) / 2;
  // The midpoint is exact on the binding axis; on the slack axis perspective skews it, so
  // center the projected extent and re-derive the distance that keeps every point in view.
  for (let pass = 0; pass < 4; pass++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [r, u, t] of local) {
      const depth = distance - t;
      x0 = Math.min(x0, (r - a) / depth); x1 = Math.max(x1, (r - a) / depth);
      y0 = Math.min(y0, (u - b) / depth); y1 = Math.max(y1, (u - b) / depth);
    }
    a += ((x0 + x1) / 2) * distance;
    b += ((y0 + y1) / 2) * distance;
    distance = 0.6;
    for (const [r, u, t] of local) distance = Math.max(distance, t + Math.abs(r - a) / tanH, t + Math.abs(u - b) / tanV);
  }
  const target = [0, 1, 2].map((k) => c[k] + a * right[k] + b * up[k]);
  const position = [0, 1, 2].map((k) => target[k] + distance * back[k]);
  return { target, position, distance };
}

/** Smoothstep easing for camera moves. */
export const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Project a world point with a column-major view-projection matrix to CSS pixels.
 * Returns null when behind the camera; otherwise {x, y, depth, inside}.
 */
export function projectPoint(p, m, width, height) {
  const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
  const y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
  const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (w <= 1e-6) return null;
  const nx = x / w, ny = y / w;
  return {
    x: (nx * 0.5 + 0.5) * width,
    y: (0.5 - ny * 0.5) * height,
    depth: z / w,
    inside: nx >= -1.05 && nx <= 1.05 && ny >= -1.05 && ny <= 1.05 && z / w <= 1,
  };
}
