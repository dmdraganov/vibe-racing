import type { Position, RoadPose } from '@game/content';

export function createRoadRoute(road: Position[]) {
  let length = 0;
  const segments = road.map((start, index) => {
    const end = road[(index + 1) % road.length]!;
    const dx = end[0] - start[0];
    const dz = end[2] - start[2];
    const size = Math.hypot(dx, dz);
    const offset = length;
    length += size;
    return { start, dx, dz, offset, size, rotation: Math.atan2(dx, dz) };
  });

  return {
    length,
    at(distance: number, lateral = 0): RoadPose {
      const wrapped = ((distance % length) + length) % length;
      const segment = segments.find(
        ({ offset, size }) => wrapped < offset + size
      )!;
      const { start, dx, dz, offset, size, rotation } = segment;
      const t = (wrapped - offset) / size;
      return {
        position: [
          start[0] + dx * t + (dz / size) * lateral,
          start[1],
          start[2] + dz * t - (dx / size) * lateral,
        ],
        rotation,
      };
    },
  };
}

export function offsetRoad(road: Position[], offset: number): Position[] {
  return road.map(([x, y, z], index) => {
    const [prevX, , prevZ] = road[(index + road.length - 1) % road.length]!;
    const [nextX, , nextZ] = road[(index + 1) % road.length]!;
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
