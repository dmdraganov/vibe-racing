// Bake soft cavity shading from a spherical distribution of orthographic views.
// Rotating assemblies cast shadows but don't inherit fixed body-space shadows.
export function bake(parts, nodes, glass) {
  const size = 640,
    count = 48,
    scale = size / 4.86;
  const layers = [],
    depth = new Float32Array(size * size);
  for (let [id, map] of parts) {
    const node = nodes[id],
      moving = /^(wheel|steer)_/.test(node.name);
    const offset = moving
      ? nodes.find((x) => x.name === 'steer_' + node.name.slice(-2)).translation
      : [0, 0, 0];
    for (let [m, g] of map) {
      if (m === glass) continue;
      const xyz = g.p.map((p) =>
        p.map((x, j) => x + offset[j] - (j === 1 ? 0.59 : 0))
      );
      layers.push({
        g,
        moving,
        xyz,
        proj: new Float32Array(xyz.length * 3),
        lit: new Float32Array(xyz.length),
        sum: new Float32Array(xyz.length),
      });
    }
  }
  for (let step = 0; step < count; step++) {
    let h = ((step + 0.5) * 2) / count - 1,
      r = Math.sqrt(1 - h * h),
      a = 2.39996323 * step,
      c = Math.cos(a),
      s = Math.sin(a);
    depth.fill(-1e6);
    for (let { g, xyz, proj: p } of layers) {
      for (let i = 0; i < xyz.length; i++) {
        let [x, y, z] = xyz[i],
          q = x * s + z * c;
        p[3 * i] = size / 2 + scale * (x * c - z * s);
        p[3 * i + 1] = size / 2 + scale * (y * r - q * h);
        p[3 * i + 2] = scale * (q * r + y * h);
      }
      for (let i = 0; i < g.idx.length; i += 3) {
        let u = g.idx[i] * 3,
          v = g.idx[i + 1] * 3,
          w = g.idx[i + 2] * 3;
        let x = p[u],
          y = p[u + 1],
          z = p[u + 2],
          x1 = p[v],
          y1 = p[v + 1],
          x2 = p[w],
          y2 = p[w + 1];
        let dx = x1 - x,
          dy = y1 - y,
          ex = x2 - x,
          ey = y2 - y,
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 0.001) continue;
        let endX = Math.max(x, x1, x2),
          endY = Math.max(y, y1, y2),
          startX = Math.ceil(Math.min(x, x1, x2));
        for (let j = Math.ceil(Math.min(y, y1, y2)); j <= endY; j++)
          for (let k = startX; k <= endX; k++) {
            let b = ((k - x) * ey - (j - y) * ex) / det,
              f = ((j - y) * dx - (k - x) * dy) / det;
            if (b < 0 || f < 0 || b + f > 1) continue;
            let t = j * size + k;
            depth[t] = Math.max(
              depth[t],
              z + b * (p[v + 2] - z) + f * (p[w + 2] - z)
            );
          }
      }
    }
    for (let { g, moving, proj: p, lit, sum } of layers) {
      if (moving) continue;
      for (let i = 0; i < lit.length; i++) {
        let [x, y, z] = g.norm[i],
          d = (x * s + z * c) * r + y * h;
        if (d <= 0) continue;
        sum[i] += d;
        let shadow =
          depth[Math.round(p[i * 3 + 1]) * size + Math.round(p[i * 3])] -
          p[i * 3 + 2];
        lit[i] += d * (shadow < 1.12 / d ? 1 : Math.min(0.63, shadow / 158));
      }
    }
  }
  for (let { g, moving, lit, sum } of layers) {
    if (moving) continue;
    let ao = lit.map((x, i) => x / (sum[i] || 1)),
      smooth = new Float32Array(ao.length),
      weights = new Float32Array(ao.length);
    for (let i = 0; i < g.idx.length; i += 3) {
      let a = g.idx[i],
        b = g.idx[i + 1],
        c = g.idx[i + 2],
        m = (ao[a] + ao[b] + ao[c]) / 3;
      for (let k of [a, b, c]) {
        smooth[k] += m;
        weights[k]++;
      }
    }
    g.ao = ao.map(
      (x, i) =>
        0.14 + 0.86 * (0.46 * x + (0.54 * smooth[i]) / (weights[i] || 1)) ** 1.5
    );
  }
}
