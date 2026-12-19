// Camera framing math. Pure apart from plain arrays.

export const VIEWS = {
  // Azimuth is measured from +Z toward +X; elevation above the horizon. Degrees.
  dollhouse: { azimuth: 35, elevation: 52, fov: 40 },
  photo: { azimuth: 25, elevation: 28, fov: 55 },
  top: { azimuth: 0, elevation: 89, fov: 40 },
};

/**
 * Position that frames the box from a given direction.
 * box {min,max}; aspect width/height; fovDeg vertical; margin multiplier.
 * Returns {target:[x,y,z], position:[x,y,z], distance}.
 */
export function frameBox(box, { azimuth, elevation, fov }, aspect, margin = 1.08) {
  const target = [0, 1, 2].map((k) => (box.min[k] + box.max[k]) / 2);
  const tanV = Math.tan((fov * Math.PI) / 360) / margin;
  const tanH = tanV * Math.max(0.2, aspect);
  const az = (azimuth * Math.PI) / 180;
  const el = (Math.min(89.5, elevation) * Math.PI) / 180;
  // Camera basis looking from the view direction toward the target.
  const back = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const right = [Math.cos(az), 0, -Math.sin(az)];
  const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  // Smallest distance keeping every corner inside both half-angles.
  let distance = 0.6;
  for (const x of [box.min[0], box.max[0]]) for (const y of [box.min[1], box.max[1]]) for (const z of [box.min[2], box.max[2]]) {
    const o = [x - target[0], y - target[1], z - target[2]];
    const toward = o[0] * back[0] + o[1] * back[1] + o[2] * back[2];
    const h = Math.abs(o[0] * right[0] + o[1] * right[1] + o[2] * right[2]);
    const v = Math.abs(o[0] * up[0] + o[1] * up[1] + o[2] * up[2]);
    distance = Math.max(distance, toward + h / tanH, toward + v / tanV);
  }
  const position = [
    target[0] + distance * Math.cos(el) * Math.sin(az),
    target[1] + distance * Math.sin(el),
    target[2] + distance * Math.cos(el) * Math.cos(az),
  ];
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
