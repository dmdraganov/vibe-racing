import { content } from '@game/content';
import { buildCircuit, buildRoadWorld, createRoadRoute } from '@game/core';
import { expect, test } from 'vitest';

const config = content.circuits['bay-circuit'];
const world = buildRoadWorld(content.worlds['afterlight-bay'], config);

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
