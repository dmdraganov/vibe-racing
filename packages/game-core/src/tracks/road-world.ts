import type {
  CircuitConfig,
  DrivingAreaConfig,
  Position,
  RoadGraph,
  RoadWorldConfig,
  TrackCollider,
} from '@game/content';
import { buildCircuit, roadBarrier, roundCorners } from './circuit.ts';
import { createRoadRoute, offsetRoad } from './road.ts';

function wallWithOpenings(
  start: Position,
  end: Position,
  openings: Position[],
  halfWidth: number
): TrackCollider[] {
  const dx = end[0] - start[0];
  const dz = end[2] - start[2];
  const length = Math.hypot(dx, dz);
  const at = (s: number): Position => [
    start[0] + (dx * s) / length,
    0,
    start[2] + (dz * s) / length,
  ];
  const hits = openings
    .flatMap(([x, , z]) => {
      const ox = x - start[0];
      const oz = z - start[2];
      const along = (ox * dx + oz * dz) / length;
      const across = (ox * dz - oz * dx) / length;
      return Math.abs(across) < 1e-5 && along > 0 && along < length
        ? [along]
        : [];
    })
    .sort((a, b) => a - b);
  if (!hits.length) return [roadBarrier(start, end)];

  const walls: TrackCollider[] = [];
  let last = 0;
  for (const hit of hits) {
    if (hit - halfWidth <= last || hit + halfWidth >= length) {
      throw new Error('A road junction must fit inside a straight section');
    }
    walls.push(roadBarrier(at(last), at(hit - halfWidth)));
    last = hit + halfWidth;
  }
  walls.push(roadBarrier(at(last), end));
  return walls;
}

export function buildRoadWorld(config: RoadWorldConfig, track: CircuitConfig) {
  const circuit = buildCircuit(track);
  const { route } = circuit;
  const { roadWidth: width, road, surface } = circuit.area;
  const halfWidth = width / 2;
  const graph: RoadGraph = { nodes: {}, sections: [] };
  if (config.circuit[0]?.distance !== 0) {
    throw new Error('The circuit must start at the start/finish line');
  }
  const { from, to, points } = config.link;
  const circuitSections = config.circuit.map(
    ({ id, distance, district }, index) => {
      const next = config.circuit[index + 1];
      if (
        Object.hasOwn(graph.nodes, id) ||
        !(distance < (next?.distance ?? route.length))
      ) {
        throw new Error(`Invalid circuit road node ${id}`);
      }
      const centerline = route.slice(distance, next?.distance ?? route.length);
      graph.nodes[id] = centerline[0]!;
      return {
        id: `circuit-${id}`,
        from: id,
        to: next?.id ?? config.circuit[0]!.id,
        centerline,
        width,
        surface,
        district,
      };
    }
  );
  graph.sections.push(...circuitSections);

  const start = graph.nodes[from];
  const end = graph.nodes[to];
  if (!start || !end || from === to || points.length < 2) {
    throw new Error(
      'The outer road must connect two different nodes on the circuit'
    );
  }
  // Junction approaches meet the east side of the circuit at right angles.
  const waypoints = points.map((point, index) => ({
    ...point,
    z: index === 0 ? start[2] : index === points.length - 1 ? end[2] : point.z,
  }));
  for (const [index, point] of waypoints.entries()) {
    const previous = waypoints[index - 1];
    if (previous?.x === point.x && previous.z === point.z) {
      throw new Error('Consecutive road points must be distinct');
    }
  }
  const link = roundCorners([
    { x: start[0], z: start[2], radius: 0 },
    ...waypoints,
    { x: end[0], z: end[2], radius: 0 },
  ]);
  let previous = {
    id: from,
    district: circuitSections.find((section) => section.from === from)!
      .district,
  };
  let offset = 0;
  for (const point of waypoints) {
    if (!point.node) continue;
    const next = link.findIndex(([x, , z]) => x === point.x && z === point.z);
    if (next <= offset || Object.hasOwn(graph.nodes, point.node.id)) {
      throw new Error(`Invalid outer road node ${point.node.id}`);
    }
    graph.nodes[point.node.id] = link[next]!;
    graph.sections.push({
      id: `link-${previous.id}`,
      from: previous.id,
      to: point.node.id,
      centerline: link.slice(offset, next + 1),
      width,
      surface,
      district: previous.district,
    });
    offset = next;
    previous = point.node;
  }
  graph.sections.push({
    id: `link-${previous.id}`,
    from: previous.id,
    to,
    centerline: link.slice(offset),
    width,
    surface,
    district: previous.district,
  });

  const junctions = [start, end];
  const linkRoute = createRoadRoute(link, false);
  const linkRoad = linkRoute.slice(halfWidth, linkRoute.length - halfWidth);
  const openings = junctions.map(([x, y, z]): Position => [
    x + halfWidth,
    y,
    z,
  ]);
  const barriers = [-halfWidth, halfWidth].flatMap((side) => {
    const boundary = offsetRoad(road, side);
    const outer = offsetRoad(linkRoad, side, false);
    return [
      ...boundary.flatMap((point, index) =>
        wallWithOpenings(
          point,
          boundary[(index + 1) % boundary.length]!,
          openings,
          halfWidth
        )
      ),
      ...outer
        .slice(0, -1)
        .map((point, index) => roadBarrier(point, outer[index + 1]!)),
    ];
  });
  const area: DrivingAreaConfig = {
    ...circuit.area,
    id: config.id,
    name: config.name,
    barriers,
    roadGraph: graph,
  };
  return {
    ...circuit,
    area,
    graph,
    circuitSections,
    halfSize: config.halfSize,
    junctions,
    junctionStations: config.circuit
      .filter(({ id }) => id === from || id === to)
      .map(({ distance }) => distance),
    linkRoad,
  };
}

export type RoadWorld = ReturnType<typeof buildRoadWorld>;
