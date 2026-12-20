import type {
  DistrictId,
  Position,
  RoadPose,
  TrackCollider,
} from '@game/content';
import { roadBarrier } from './circuit.ts';
import type { RoadWorld } from './road-world.ts';

type Point = { x: number; y: number; z: number };
type Station = RoadPose & {
  district: DistrictId;
  exit: RoadPose;
  halfWidth: number;
  halfDepth: number;
};

export const drivewayHalfWidth = 15;

// Local +Z points from the road edge towards the open bay.
export function placeRepair(
  district: DistrictId,
  { position: [x, y, z], rotation: heading }: RoadPose,
  side: 1 | -1
) {
  const rotation = heading + (side * Math.PI) / 2;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  function point(u: number, v: number, height = 0): Position {
    const across = u - 4.5;
    const depth = v + 15;
    return [
      x + across * cos + depth * sin,
      y + height,
      z - across * sin + depth * cos,
    ];
  }
  const station: Station = {
    district,
    position: point(0, 0),
    rotation,
    exit: { position: point(9, -2), rotation: heading - (side * Math.PI) / 2 },
    halfWidth: 3.5,
    halfDepth: 4,
  };
  const left = 4.5 - drivewayHalfWidth;
  const right = 4.5 + drivewayHalfWidth;
  const barriers = [
    roadBarrier(point(left, -15), point(left, 5)),
    roadBarrier(point(right, -15), point(right, 5)),
    roadBarrier(point(left, 5), point(-4.5, 5)),
    roadBarrier(point(13.5, 5), point(right, 5)),
  ];
  function wall(
    u: number,
    v: number,
    width: number,
    depth: number,
    bottom = 0
  ): TrackCollider {
    const halfHeight = (5 - bottom) / 2;
    return {
      position: point(u, v, bottom + halfHeight),
      halfExtents: [width / 2, halfHeight, depth / 2],
      rotation,
    };
  }
  const walls = [
    wall(-4, 10, 1, 10),
    wall(4, 10, 1, 10),
    wall(13.35, 10, 0.3, 10),
    wall(4.5, 14.85, 18, 0.3),
    wall(9, 5.15, 9, 0.3),
    // Leave the opening clear but stop the car at the lift posts and bench.
    wall(-2.5, 9.6, 0.48, 0.56),
    wall(2.5, 9.6, 0.48, 0.56),
    wall(0, 14.2, 5.8, 1),
    wall(0, 5.15, 7, 0.3, 4),
  ];
  return { station, barriers, walls };
}

export function nearestRepair(world: RoadWorld, pose: Point): RoadPose {
  let nearest = world.repairStations[0]!;
  let distance = Infinity;
  for (const station of world.repairStations) {
    const [x, y, z] = station.position;
    const d = Math.hypot(x - pose.x, y - pose.y, z - pose.z);
    if (d < distance) {
      distance = d;
      nearest = station;
    }
  }
  return nearest.exit;
}

export function repairLocation(world: RoadWorld, pose: Point) {
  for (const station of world.repairStations) {
    const [x, y, z] = station.position;
    if (Math.abs(y - pose.y) > 1) continue;
    const dx = pose.x - x;
    const dz = pose.z - z;
    const cos = Math.cos(station.rotation);
    const sin = Math.sin(station.rotation);
    const across = dx * cos - dz * sin;
    const depth = dx * sin + dz * cos;
    if (Math.abs(across) <= station.halfWidth + 1e-8) {
      if (Math.abs(depth) <= station.halfDepth + 1e-8) return 'marked';
      if (depth > station.halfDepth && depth <= 15) return 'bay';
    }
    if (
      Math.abs(across - 4.5) <= drivewayHalfWidth &&
      depth >= -15 &&
      depth <= 5
    )
      return 'apron';
  }
}

export function canRepair(world: RoadWorld, pose: Point): boolean {
  return repairLocation(world, pose) === 'marked';
}
