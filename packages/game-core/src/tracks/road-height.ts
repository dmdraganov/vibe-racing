import type { RoadGraph } from '@game/content';

// The body is planar within a step. Only a road within reach of its current
// elevation can move that plane, so crossing decks do not become junctions.
export function createRoadHeight(
  graph: RoadGraph | undefined
): (x: number, y: number, z: number) => number {
  if (
    !graph?.sections.some(({ centerline }) =>
      centerline.some((p) => p[1] !== 0)
    )
  ) {
    return (_x, y) => y;
  }
  const segments = graph.sections.flatMap(({ centerline, width }) => {
    const reach = width / 2 + 1;
    return centerline.slice(1).flatMap(([x, y, z], index) => {
      const start = centerline[index]!;
      const dx = x - start[0];
      const dz = z - start[2];
      const lengthSq = dx * dx + dz * dz;
      if (lengthSq === 0 || (start[1] === 0 && y === 0)) return [];
      return [
        {
          start,
          dx,
          dz,
          rise: y - start[1],
          lengthSq,
          reachSq: reach ** 2,
          minX: Math.min(start[0], x) - reach,
          maxX: Math.max(start[0], x) + reach,
          minZ: Math.min(start[2], z) - reach,
          maxZ: Math.max(start[2], z) + reach,
        },
      ];
    });
  });
  return (x: number, y: number, z: number) => {
    let height = y;
    let best = Infinity;
    for (const {
      start,
      dx,
      dz,
      rise,
      lengthSq,
      reachSq,
      minX,
      maxX,
      minZ,
      maxZ,
    } of segments) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      const rx = x - start[0];
      const rz = z - start[2];
      const t = Math.max(0, Math.min(1, (rx * dx + rz * dz) / lengthSq));
      const horizontal = (rx - t * dx) ** 2 + (rz - t * dz) ** 2;
      const candidate = start[1] + t * rise;
      const vertical = Math.abs(candidate - y);
      const distance = horizontal + vertical ** 2;
      if (horizontal > reachSq || vertical > 1 || distance >= best) continue;
      height = candidate;
      best = distance;
    }
    return height;
  };
}
