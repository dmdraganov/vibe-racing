import { content } from '@game/content';
import { buildCircuit, buildRoadWorld, createRoadRoute } from '@game/core';
import { expect, test } from 'vitest';

const config = content.circuits['bay-circuit'];
const world = buildRoadWorld(content.worlds['afterlight-bay'], config);

test('будущий спринт: waterfront → docks → breakwater → headland', () => {
  const legs = [
    ...world.circuitSections
      .slice(
        0,
        world.circuitSections.findIndex((s) => s.from === 'docks')
      )
      .map((s) => s.id),
    'dockside-docks',
    'inlet-headland',
  ];
  let node = 'waterfront';
  let distance = 0;
  for (const id of legs) {
    const section = world.graph.sections.find((s) => s.id === id)!;
    const reverse = id === 'inlet-headland';
    expect(reverse ? section.to : section.from).toBe(node);
    node = reverse ? section.from : section.to;
    distance += createRoadRoute(section.centerline, false).length;
  }
  expect(node).toBe('headland');
  expect(distance).toBeGreaterThan(3900);
  expect(distance).toBeLessThan(4100);
});

test('summit плавно поднимается на 24 м и возвращается к уровню развязки', () => {
  const { road } = world.roads.find((r) => r.id === 'summit')!;
  expect(road[0]![1]).toBe(0);
  expect(road.at(-1)![1]).toBe(0);
  expect(Math.max(...road.map((p) => p[1]))).toBeCloseTo(24, 1);
  let grade = 0;
  for (const [i, [x, y, z]] of road.slice(1).entries()) {
    const [px, py, pz] = road[i]!;
    const next = (y - py) / Math.hypot(x - px, z - pz);
    expect(Math.abs(next - grade)).toBeLessThan(0.007);
    grade = next;
  }
});

test('16–18 км дорог без пересечений в одном уровне вне узлов', () => {
  const total = world.graph.sections.reduce(
    (sum, { centerline }) => sum + createRoadRoute(centerline, false).length,
    0
  );
  expect(total).toBeGreaterThanOrEqual(16000);
  expect(total).toBeLessThanOrEqual(18000);
  expect(world.roads.flatMap((r) => r.openings)).toHaveLength(8);
  // Sample the ribbons every two metres. Skip the first and last road width
  // at T junctions, where the joining road necessarily meets its parent.
  const width = world.area.roadWidth;
  const samples = world.roads.map(({ route, closed }) => {
    const inset = closed ? 0 : width;
    return Array.from(
      { length: Math.ceil((route.length - 2 * inset) / 2) },
      (_, i) => route.at(inset + i * 2).position
    );
  });
  for (const [i, points] of samples.entries()) {
    for (let j = i; j < samples.length; j++) {
      const others = samples[j]!;
      let minimum = Infinity;
      for (const [index, [x, y, z]] of points.entries()) {
        const same = i === j;
        const limit =
          same && world.roads[i]!.closed
            ? Math.min(others.length, others.length + index - width)
            : others.length;
        for (let k = same ? index + width : 0; k < limit; k++) {
          const other = others[k]!;
          if (Math.abs(x - other[0]) > width + 2 || Math.abs(y - other[1]) >= 5)
            continue;
          minimum = Math.min(minimum, Math.hypot(x - other[0], z - other[2]));
        }
      }
      expect(
        minimum,
        `${world.roads[i]!.id} / ${world.roads[j]!.id}`
      ).toBeGreaterThan(width + 2);
    }
  }
});

test('сеть связывает пять районов и лежит внутри границ Afterlight Bay', () => {
  const { graph, halfSize } = world;
  const sections = graph.sections;
  expect(new Set(sections.map(({ id }) => id)).size).toBe(sections.length);
  expect(new Set(sections.map(({ district }) => district))).toEqual(
    new Set(['coast', 'center', 'port', 'outskirts', 'mountains'])
  );
  const reachable = new Set([world.circuitSections[0]!.from]);
  for (let pass = 0; pass < sections.length; pass++) {
    for (const { from, to } of sections) {
      if (reachable.has(from) || reachable.has(to)) {
        reachable.add(from);
        reachable.add(to);
      }
    }
  }
  expect(reachable).toEqual(new Set(Object.keys(graph.nodes)));
  for (const { from, to, centerline, width, surface } of sections) {
    expect(centerline[0]).toEqual(graph.nodes[from]);
    expect(centerline.at(-1)).toEqual(graph.nodes[to]);
    expect(width).toBeGreaterThanOrEqual(10);
    expect(width).toBeLessThanOrEqual(16);
    expect(Object.hasOwn(content.surfaces, surface)).toBe(true);
    for (const [index, [x, y, z]] of centerline.entries()) {
      expect(Math.max(Math.abs(x), Math.abs(z)) + width / 2).toBeLessThan(
        halfSize
      );
      expect(y).toBeGreaterThanOrEqual(0);
      if (index > 0) {
        const [px, py, pz] = centerline[index - 1]!;
        const horizontal = Math.hypot(x - px, z - pz);
        expect(horizontal).toBeGreaterThan(0);
        expect(Math.abs(y - py) / horizontal).toBeLessThan(0.07);
      }
    }
  }
});

test('гонка в общем мире сохраняет длину, стартовую решётку и ворота', () => {
  const { route, gates, spawnPoints, laps } = buildCircuit(config);
  const total = world.circuitSections.reduce(
    (length, { centerline }) =>
      length + createRoadRoute(centerline, false).length,
    0
  );
  expect(total).toBeCloseTo(route.length, 6);
  expect(world.gates).toEqual(gates);
  expect(world.spawnPoints).toEqual(spawnPoints);
  expect(world.laps).toBe(laps);
});
