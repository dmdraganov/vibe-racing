import type { DrivingAreaConfig, RoadPose } from '@game/content';

export function nearestSafeRoadPose(
  area: DrivingAreaConfig,
  x: number,
  z: number,
  yaw: number,
  clearance: number
): RoadPose | undefined {
  let closest: RoadPose | undefined;
  let closestDistance = Infinity;
  let closestAlignment = -Infinity;
  let closestSection = '';
  for (const { id, centerline } of area.roadGraph!.sections) {
    for (let index = 1; index < centerline.length; index++) {
      const start = centerline[index - 1]!;
      const end = centerline[index]!;
      const dx = end[0] - start[0];
      const dz = end[2] - start[2];
      const length = Math.hypot(dx, dz);
      if (!length) continue;
      const along = ((x - start[0]) * dx + (z - start[2]) * dz) / length;
      const projected = Math.max(0, Math.min(length, along));
      const forward = Math.atan2(dx, dz);
      const heading = Math.cos(forward - yaw);
      const rotation = heading >= 0 ? forward : Math.atan2(-dx, -dz);
      const alignment = Math.abs(heading);
      for (const station of [
        projected,
        projected - clearance,
        projected + clearance,
      ]) {
        if (station < 0 || station > length) continue;
        const px = start[0] + (dx * station) / length;
        const pz = start[2] + (dz * station) / length;
        const distance = (x - px) ** 2 + (z - pz) ** 2;
        const tied = Math.abs(distance - closestDistance) < 1e-8;
        if (
          tied
            ? alignment < closestAlignment ||
              (alignment === closestAlignment && id >= closestSection)
            : distance > closestDistance
        )
          continue;

        const blocked = area.barriers.some(
          ({ position, rotation = 0, halfExtents }) => {
            const rx = px - position[0];
            const rz = pz - position[2];
            const sin = Math.sin(rotation);
            const cos = Math.cos(rotation);
            const side = Math.max(
              0,
              Math.abs(rx * cos - rz * sin) - halfExtents[0]
            );
            const front = Math.max(
              0,
              Math.abs(rx * sin + rz * cos) - halfExtents[2]
            );
            return side ** 2 + front ** 2 < clearance ** 2;
          }
        );
        if (blocked) continue;
        closest = {
          position: [
            px,
            start[1] + ((end[1] - start[1]) * station) / length,
            pz,
          ],
          rotation,
        };
        closestDistance = distance;
        closestAlignment = alignment;
        closestSection = id;
      }
    }
  }
  return closest;
}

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
