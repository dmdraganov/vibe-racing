import type {
  DirectedSection,
  Position,
  RaceEventConfig,
  RoadGraph,
} from '@game/content';
import { raceLayout, type Circuit } from './circuit.ts';
import { createRoadRoute } from './road.ts';
import type { RoadWorld } from './road-world.ts';

type SprintEvent = Extract<
  RaceEventConfig,
  { sections: readonly DirectedSection[] }
>;

function directedRoute(graph: RoadGraph, sections: readonly DirectedSection[]) {
  const roads = new Map(graph.sections.map((road) => [road.id, road]));
  const points: Position[] = [];
  let origin: string | undefined;
  let node: string | undefined;
  for (const { section, reverse } of sections) {
    const road = roads.get(section);
    if (!road) throw new Error(`Unknown sprint section ${section}`);
    const from = reverse ? road.to : road.from;
    origin ??= from;
    if (node !== undefined && node !== from)
      throw new Error(`Disconnected sprint section ${section}`);
    node = reverse ? road.from : road.to;
    const line = reverse ? road.centerline.toReversed() : road.centerline;
    // Omit the repeated junction, never connect coincident X/Z across levels.
    points.push(...(points.length ? line.slice(1) : line));
  }
  if (!origin || points.length < 2) throw new Error('Empty sprint route');
  if (origin === node) throw new Error('Closed sprint route');
  return { route: createRoadRoute(points, false), origin };
}

/** Reuse the world's driving area; only the event path is open. */
export function buildSprint(world: RoadWorld, event: SprintEvent): Circuit {
  if (event.world.id !== world.area.id)
    throw new Error(`Wrong world for sprint ${event.id}`);
  const { route, origin } = directedRoute(world.graph, event.sections);
  const start = route.at(0);
  const { grid } = event.track;
  const width = world.area.roadWidth;
  // Follow the connected approach backwards for the grid, without wrapping
  // negative distances around to the finish of the open route.
  const approaches = world.graph.sections.flatMap(
    ({ from, to, centerline }) => {
      if (to === origin) return [createRoadRoute(centerline, false)];
      if (from === origin)
        return [createRoadRoute(centerline.toReversed(), false)];
      return [];
    }
  );
  const approach = approaches.find(
    (path) => Math.cos(path.at(path.length).rotation - start.rotation) > 0.99
  );
  if (
    !approach ||
    !grid.length ||
    grid.some(({ behindLine }) => behindLine > approach.length)
  )
    throw new Error(`Missing straight approach for sprint ${event.id}`);
  // Keep the distance between gates within 180 m, including the final leg.
  const count = Math.ceil(route.length / 180);
  const distances = Array.from(
    { length: count },
    (_, index) => ((index + 1) / count) * route.length
  );
  const { spawn, ...layout } = raceLayout(
    route,
    approach,
    grid,
    width,
    distances
  );
  return { area: { ...world.area, spawn }, route, ...layout, laps: 1 };
}
