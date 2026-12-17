import type { DrivingAreaConfig, RoadPose } from '@game/content';

export function nearestRoadPose(
  road: DrivingAreaConfig['road'],
  x: number,
  z: number
): RoadPose | undefined {
  let closest: RoadPose | undefined;
  let closestDistance = Infinity;
  for (const [index, start] of road.entries()) {
    const end = road[(index + 1) % road.length]!;
    const dx = end[0] - start[0];
    const dz = end[2] - start[2];
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq === 0) continue;

    const t = Math.max(
      0,
      Math.min(1, ((x - start[0]) * dx + (z - start[2]) * dz) / lengthSq)
    );
    const px = start[0] + dx * t;
    const pz = start[2] + dz * t;
    const distance = (x - px) ** 2 + (z - pz) ** 2;
    if (distance < closestDistance) {
      closestDistance = distance;
      closest = {
        position: [px, start[1] + (end[1] - start[1]) * t, pz],
        rotation: Math.atan2(dx, dz),
      };
    }
  }
  return closest;
}
