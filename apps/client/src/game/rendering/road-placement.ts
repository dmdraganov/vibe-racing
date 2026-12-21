import type { Position, RoadPose } from '@game/content';

// Local +X is right, +Z is forward along the road or into the service bay.
export function localPosition({ position: [x, y, z], rotation }: RoadPose) {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return (dx: number, dy: number, dz: number): Position => [
    x + cos * dx + sin * dz,
    y + dy,
    z - sin * dx + cos * dz,
  ];
}

export function straightLength(road: readonly Position[], start: RoadPose) {
  const [x, , z] = start.position;
  const cos = Math.cos(start.rotation);
  const sin = Math.sin(start.rotation);
  let length = 0;
  for (const [px, , pz] of road) {
    const dx = px - x;
    const dz = pz - z;
    const distance = dx * sin + dz * cos;
    if (Math.abs(dx * cos - dz * sin) > 1e-5 || distance < length) break;
    length = distance;
  }
  return length;
}
