// World barrier on the SA / NSW land border: the player cannot cross, and is turned back.
// Feed it data/land_border.geojson converted to game metres (see MAP_SPEC.md).
export function makeBarrier(lines, { margin = 4, cell = 2000 } = {}) {
  const grid = new Map();
  for (const l of lines) for (let i = 1; i < l.length; i++) {
    const s = [l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]];
    for (let x = Math.floor((Math.min(s[0], s[2]) - margin) / cell); x <= Math.floor((Math.max(s[0], s[2]) + margin) / cell); x++)
      for (let z = Math.floor((Math.min(s[1], s[3]) - margin) / cell); z <= Math.floor((Math.max(s[1], s[3]) + margin) / cell); z++) {
        const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s);
      }
  }
  function near(x0, z0, x1, z1) {
    const out = new Set();
    for (let x = Math.floor((Math.min(x0, x1) - margin) / cell); x <= Math.floor((Math.max(x0, x1) + margin) / cell); x++)
      for (let z = Math.floor((Math.min(z0, z1) - margin) / cell); z <= Math.floor((Math.max(z0, z1) + margin) / cell); z++)
        for (const s of grid.get(x + ',' + z) || []) out.add(s);
    return out;
  }
  // prev and next are {x, z}; heading is atan2(dx, dz) in radians.
  // Returns null if the move is allowed, else {x, z, heading} to apply (and zero/reverse velocity).
  return function check(prev, next, heading) {
    for (const [ax, az, bx, bz] of near(prev.x, prev.z, next.x, next.z)) {
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
      const side = (p) => dx * (p.z - az) - dz * (p.x - ax);
      const mx = next.x - prev.x, mz = next.z - prev.z;
      const a = mx * (az - prev.z) - mz * (ax - prev.x), b = mx * (bz - prev.z) - mz * (bx - prev.x);
      const crosses = side(prev) * side(next) < 0 && a * b <= 0;
      const t = Math.max(0, Math.min(1, ((next.x - ax) * dx + (next.z - az) * dz) / len2));
      const d = (p, u) => Math.hypot(p.x - ax - u * dx, p.z - az - u * dz);
      const tp = Math.max(0, Math.min(1, ((prev.x - ax) * dx + (prev.z - az) * dz) / len2));
      const tooClose = d(next, t) < margin && d(next, t) < d(prev, tp);
      if (crosses || tooClose) return { x: prev.x, z: prev.z, heading: heading + Math.PI };
    }
    return null;
  };
}
