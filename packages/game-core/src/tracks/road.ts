import type { Position, RoadPose } from '@game/content';

export function createRoadRoute(road: Position[], closed = true) {
  let length = 0;
  const starts = closed ? road : road.slice(0, -1);
  const segments = starts.map((start, index) => {
    const end = road[(index + 1) % road.length]!;
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const dz = end[2] - start[2];
    const size = Math.hypot(dx, dz);
    const offset = length;
    length += size;
    return { start, dx, dy, dz, offset, size, rotation: Math.atan2(dx, dz) };
  });

  return {
    length,
    at(distance: number, lateral = 0): RoadPose {
      const wrapped = closed
        ? ((distance % length) + length) % length
        : Math.min(length, Math.max(0, distance));
      const segment =
        segments.find(({ offset, size }) => wrapped < offset + size) ??
        segments.at(-1)!;
      const { start, dx, dy, dz, offset, size, rotation } = segment;
      const t = (wrapped - offset) / size;
      return {
        position: [
          start[0] + dx * t + (dz / size) * lateral,
          start[1] + dy * t,
          start[2] + dz * t - (dx / size) * lateral,
        ],
        rotation,
      };
    },
    slice(from: number, to: number): Position[] {
      return [
        this.at(from).position,
        ...segments
          .filter(({ offset }) => offset > from && offset < to)
          .map(({ start }) => start),
        this.at(to).position,
      ];
    },
  };
}

export function offsetRoad(
  road: Position[],
  offset: number,
  closed = true
): Position[] {
  return road.map(([x, y, z], index) => {
    const previous = road[(index + road.length - 1) % road.length]!;
    const next = road[(index + 1) % road.length]!;
    const [prevX, , prevZ] =
      !closed && index === 0 ? [2 * x - next[0], y, 2 * z - next[2]] : previous;
    const [nextX, , nextZ] =
      !closed && index === road.length - 1
        ? [2 * x - previous[0], y, 2 * z - previous[2]]
        : next;
    const before = Math.hypot(x - prevX, z - prevZ);
    const after = Math.hypot(nextX - x, nextZ - z);
    const ax = (z - prevZ) / before;
    const az = (prevX - x) / before;
    const bx = (nextZ - z) / after;
    const bz = (x - nextX) / after;
    const miter = offset / (1 + ax * bx + az * bz);
    return [x + (ax + bx) * miter, y, z + (az + bz) * miter];
  });
}
