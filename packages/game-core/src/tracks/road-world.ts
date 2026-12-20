import type {
  CircuitConfig,
  DrivingAreaConfig,
  Position,
  RoadGraph,
  RoadWorldConfig,
} from '@game/content';
import { buildCircuit, roadBarrier, roundCorners } from './circuit.ts';
import { drivewayHalfWidth, placeRepair } from './repair.ts';
import { createRoadRoute, offsetRoad } from './road.ts';

type Axis = ReturnType<typeof createRoadRoute>;
interface Road {
  id: string;
  road: Position[];
  route: Axis;
  closed: boolean;
  openings: { station: number; side: number }[];
  driveways: { station: number; side: number }[];
}

// Paint and barriers use the same cuts, including on the parent of a branch.
function roadEdges(
  { road, route, closed, openings, driveways }: Road,
  half: number
) {
  const allCuts = [
    ...openings.map((cut) => ({ ...cut, size: half })),
    ...driveways.map((cut) => ({ ...cut, size: drivewayHalfWidth })),
  ].sort((a, b) => a.station - b.station);
  return [-1, 1].flatMap((side) => {
    const cuts = allCuts.filter((cut) => cut.side === side);
    if (!cuts.length) return [{ road, closed, side }];
    let start = 0;
    const edges = [];
    for (const { station, size } of cuts) {
      if (station - size <= start || station + size >= route.length)
        throw new Error('Overlapping junctions or insufficient approach');
      edges.push({
        road: route.slice(start, station - size),
        closed: false,
        side,
      });
      start = station + size;
    }
    edges.push({ road: route.slice(start, route.length), closed: false, side });
    return edges;
  });
}

// Preserve horizontal vertices (including graph nodes) and level approaches.
function withCrest(
  axis: Position[],
  height: number,
  apron: number
): Position[] {
  const span = createRoadRoute(axis, false).length - 2 * apron;
  if (
    axis.some((p) => p[1] !== 0) ||
    !(height > 0 && (Math.PI * height) / span < 0.07)
  )
    throw new Error('Invalid crest height or grade');
  const result = [axis[0]!];
  let station = 0;
  for (let i = 1; i < axis.length; i++) {
    const [x, , z] = axis[i - 1]!;
    const [ex, , ez] = axis[i]!;
    const length = Math.hypot(ex - x, ez - z);
    const steps = Math.ceil(length / 20);
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const s = station + t * length - apron;
      const y =
        s <= 0 || s >= span ? 0 : height * Math.sin((Math.PI * s) / span) ** 2;
      result.push(
        step === steps ? [ex, y, ez] : [x + (ex - x) * t, y, z + (ez - z) * t]
      );
    }
    station += length;
  }
  return result;
}

export function buildRoadWorld(config: RoadWorldConfig, track: CircuitConfig) {
  const circuit = buildCircuit(track);
  const { route } = circuit;
  const { roadWidth: width, road, surface } = circuit.area;
  const half = width / 2;
  const graph: RoadGraph = { nodes: {}, sections: [] };
  const ring: Road = {
    id: track.id,
    road,
    route,
    closed: true,
    openings: [],
    driveways: [],
  };
  const roads = [ring];
  const services: ReturnType<typeof placeRepair>[] = [];
  const nodes = new Map<string, { parent: Road; station: number }>();
  function register(
    id: string,
    position: Position,
    parent: Road,
    station: number
  ) {
    if (nodes.has(id) || id === '__proto__')
      throw new Error(`Duplicate road node ${id}`);
    graph.nodes[id] = position;
    nodes.set(id, { parent, station });
  }
  if (config.circuit[0]?.distance !== 0)
    throw new Error('The circuit must start at the start/finish line');
  const circuitSections = config.circuit.map(
    ({ id, distance, district }, index) => {
      const next = config.circuit[index + 1];
      if (!(distance < (next?.distance ?? route.length)))
        throw new Error(`Invalid circuit road node ${id}`);
      const centerline = route.slice(distance, next?.distance ?? route.length);
      register(id, centerline[0]!, ring, distance);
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

  function approach(id: string, point: { x: number; z: number }) {
    const node = nodes.get(id);
    if (!node) throw new Error(`Unknown junction ${id}`);
    const { parent, station } = node;
    const [x, height, z] = graph.nodes[id]!;
    const { rotation } = parent.route.at(station);
    const dx = Math.cos(rotation);
    const dz = -Math.sin(rotation);
    const lateral = (point.x - x) * dx + (point.z - z) * dz;
    const side = Math.sign(lateral);
    // Snap rounded content coordinates to the exact normal of the through road.
    if (
      Math.abs(lateral) <= half ||
      Math.abs((point.x - x) * dz - (point.z - z) * dx) > 0.1
    )
      throw new Error(`Expected perpendicular approach at ${id}`);
    for (const delta of [-half, half]) {
      const [px, py, pz] = parent.route.at(station + delta).position;
      if (
        Math.hypot(px - x + dz * delta, py - height, pz - z - dx * delta) > 1e-5
      )
        throw new Error(`Junction ${id} requires a flat straight`);
    }
    parent.openings.push({ station, side });
    point.x = x + lateral * dx;
    point.z = z + lateral * dz;
    return { x, z, height, radius: 0 };
  }

  for (const { id, from, to, points, district, crestHeight } of config.links) {
    if (
      from === to ||
      points.length < 2 ||
      roads.some((road) => road.id === id)
    )
      throw new Error(`Invalid road link ${id}`);
    const waypoints = points.map((point) => ({ ...point }));
    if (points.some(({ node, radius }) => node && radius !== 0))
      throw new Error(`Road nodes must be on the centerline of ${id}`);
    const start = approach(from, waypoints[0]!);
    const end = approach(to, waypoints.at(-1)!);
    const flat = roundCorners([start, ...waypoints, end]);
    const axis =
      crestHeight === undefined ? flat : withCrest(flat, crestHeight, 40);
    for (const [a, b] of [
      [axis[0]!, axis[1]!],
      [axis.at(-1)!, axis.at(-2)!],
    ] as const) {
      if (a[1] !== b[1] || Math.hypot(a[0] - b[0], a[2] - b[2]) <= half)
        throw new Error(`Insufficient flat approach on ${id}`);
    }
    const full = createRoadRoute(axis, false);
    const road = full.slice(half, full.length - half);
    const link: Road = {
      id,
      road,
      route: createRoadRoute(road, false),
      closed: false,
      openings: [],
      driveways: [],
    };
    roads.push(link);
    let previous = { id: from, district };
    let offset = 0;
    let station = -half;
    let sectionStart = station;
    function section(next: string, index: number) {
      const sectionId = `${id}-${previous.id}`;
      graph.sections.push({
        id: sectionId,
        from: previous.id,
        to: next,
        centerline: axis.slice(offset, index + 1),
        width,
        surface,
        district: previous.district,
      });
      for (const site of config.services) {
        if (site.section !== sectionId) continue;
        const center = sectionStart + site.distance;
        const start = center - drivewayHalfWidth;
        const end = center + drivewayHalfWidth;
        const span = link.route.slice(start, end);
        if (
          start <= sectionStart ||
          end >= station ||
          span.length !== 2 ||
          span[0]![1] !== span[1]![1]
        )
          throw new Error(`Service requires a flat straight on ${sectionId}`);
        link.driveways.push({ station: center, side: site.side });
        const edge = link.route.at(center, site.side * half);
        services.push(placeRepair(previous.district, edge, site.side));
      }
      sectionStart = station;
      offset = index;
    }
    for (let i = 1; i < axis.length; i++) {
      const [x, , z] = axis[i]!;
      const [px, , pz] = axis[i - 1]!;
      const length = Math.hypot(x - px, z - pz);
      if (!(length > 0)) throw new Error(`Degenerate road segment on ${id}`);
      station += length;
      const node = waypoints.find(
        (p) => p.node && p.x === x && p.z === z
      )?.node;
      if (!node) continue;
      register(node.id, axis[i]!, link, station);
      section(node.id, i);
      previous = node;
    }
    section(to, axis.length - 1);
  }
  if (!services.length || services.length !== config.services.length)
    throw new Error('Missing repair station or unknown service section');
  for (const { openings } of roads)
    openings.sort((a, b) => a.station - b.station);
  const edges = roads.flatMap((road) => roadEdges(road, half));
  const barriers = edges.flatMap(({ road, closed, side }) => {
    const edge = offsetRoad(road, side * half, closed);
    if (closed) edge.push(edge[0]!);
    return edge.slice(1).map((end, i) => roadBarrier(edge[i]!, end));
  });
  const serviceWalls = new Set(services.flatMap(({ walls }) => walls));
  for (const service of services) barriers.push(...service.barriers);
  barriers.push(...serviceWalls);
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
    repairStations: services.map(({ station }) => station),
    serviceModels: config.serviceModels,
    serviceWalls,
    circuitSections,
    halfSize: config.halfSize,
    roads,
    edges,
  };
}

export type RoadWorld = ReturnType<typeof buildRoadWorld>;
