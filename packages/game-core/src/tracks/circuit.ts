import type {
  CircuitConfig,
  DrivingAreaConfig,
  Position,
  RoadPose,
  TrackCollider,
} from '@game/content';
import { createRoadRoute, offsetRoad } from './road.ts';

export interface RaceGate extends RoadPose {
  number: number;
  width: number;
  respawn: RoadPose;
}

export function raceLayout(
  route: ReturnType<typeof createRoadRoute>,
  approach: ReturnType<typeof createRoadRoute>,
  grid: CircuitConfig['grid'],
  width: number,
  distances: readonly number[]
) {
  const startDistance = approach === route ? 0 : approach.length;
  const spawnPoints = grid.map(({ behindLine, lateral }) =>
    approach.at(startDistance - behindLine, lateral)
  );
  const gates = distances.map((distance, index): RaceGate => ({
    ...route.at(distance),
    number: index + 1,
    width,
    respawn: route.at(distance + 5),
  }));
  return {
    start: route.at(0),
    spawn: approach.at(startDistance - 9),
    spawnPoints,
    gates,
  };
}

export function roundCorners(
  corners: readonly { x: number; z: number; radius: number; height?: number }[]
): Position[] {
  return corners.flatMap(({ x, z, radius, height = 0 }, index): Position[] => {
    if (radius === 0) return [[x, height, z]];
    const previous = corners[(index + corners.length - 1) % corners.length]!;
    const next = corners[(index + 1) % corners.length]!;
    const before = Math.hypot(x - previous.x, z - previous.z);
    const after = Math.hypot(next.x - x, next.z - z);
    const ux = (x - previous.x) / before;
    const uz = (z - previous.z) / before;
    const vx = (next.x - x) / after;
    const vz = (next.z - z) / after;
    const angle = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
    const tangent = radius * Math.tan(Math.abs(angle) / 2);
    const startX = x - ux * tangent;
    const startZ = z - uz * tangent;
    const cx = startX - uz * Math.sign(angle) * radius;
    const cz = startZ + ux * Math.sign(angle) * radius;
    const initial = Math.atan2(startZ - cz, startX - cx);
    const steps = Math.ceil(Math.abs(angle) / (Math.PI / 24));
    return Array.from({ length: steps + 1 }, (_, step) => {
      const phase = initial + (angle * step) / steps;
      return [
        cx + radius * Math.cos(phase),
        height,
        cz + radius * Math.sin(phase),
      ];
    });
  });
}

export function roadBarrier(
  [x, y, z]: Position,
  [nextX, nextY, nextZ]: Position
): TrackCollider {
  const horizontal = Math.hypot(nextX - x, nextZ - z);
  const rise = nextY - y;
  return {
    position: [(x + nextX) / 2, (y + nextY) / 2 + 0.55, (z + nextZ) / 2],
    halfExtents: [0.23, 0.55, Math.hypot(horizontal, rise) / 2 + 0.06],
    rotation: Math.atan2(nextX - x, nextZ - z),
    pitch: -Math.atan2(rise, horizontal),
  };
}

export function buildCircuit(config: CircuitConfig) {
  const { id, name, surface, roadWidth, laps } = config;
  const road = roundCorners(config.corners);
  const route = createRoadRoute(road);
  const barriers = [-1, 1].flatMap((side) => {
    const edge = offsetRoad(road, (side * roadWidth) / 2);
    return edge.map((point, index) =>
      roadBarrier(point, edge[(index + 1) % edge.length]!)
    );
  });
  const { spawn, ...layout } = raceLayout(
    route,
    route,
    config.grid,
    roadWidth,
    [...config.checkpoints, 0]
  );
  const area: DrivingAreaConfig = {
    id,
    name,
    surface,
    spawn,
    road,
    roadWidth,
    barriers,
  };
  return { area, route, ...layout, laps };
}

export type Circuit = ReturnType<typeof buildCircuit>;
