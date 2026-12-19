import { content, settings } from '@game/content';
import { buildCircuit } from '@game/core';
import { expect, test } from 'vitest';

const config = content.circuits['bay-circuit'];
const { area, route, gates, spawnPoints, laps } = buildCircuit(config);

test('Bay Circuit имеет замкнутую асфальтовую дорогу и упорядоченные ворота', () => {
  expect(Object.hasOwn(content.surfaces, config.surface)).toBe(true);
  expect(route.length).toBeGreaterThan(2400);
  expect(route.length).toBeLessThan(2600);
  expect(route.at(route.length)).toEqual(route.at(0));
  expect(laps).toBe(2);
  expect(area.roadWidth).toBeGreaterThanOrEqual(10);
  expect(area.roadWidth).toBeLessThanOrEqual(16);
  expect(area.barriers).toHaveLength(area.road.length * 2);
  expect(gates.length).toBeGreaterThanOrEqual(12);
  expect(gates.length).toBeLessThanOrEqual(16);
  const distances = [0, ...config.checkpoints, route.length];
  for (const [index, gate] of gates.entries()) {
    expect(gate.number).toBe(index + 1);
    expect(gate.width).toBe(area.roadWidth);
    expect(Number.isFinite(gate.rotation)).toBe(true);
    expect(distances[index + 1]! - distances[index]!).toBeGreaterThan(10);
  }
  expect(gates.at(-1)?.position).toEqual(route.at(0).position);
});

test('на стартовой решётке помещаются четыре машины любого профиля', () => {
  const vehicles = Object.values(content.vehicles);
  const width = Math.max(...vehicles.map(({ physics }) => physics.width));
  const length = Math.max(...vehicles.map(({ physics }) => physics.length));
  expect(spawnPoints).toHaveLength(settings.maxPlayers);
  const {
    position: [startX, , startZ],
    rotation,
  } = route.at(0);
  for (const [index, pose] of spawnPoints.entries()) {
    const [x, , z] = pose.position;
    expect(pose.rotation).toBeCloseTo(rotation);
    // The start straight points north.
    expect(z + length / 2).toBeLessThan(startZ);
    expect(Math.abs(x - startX) + width / 2).toBeLessThan(
      area.roadWidth / 2 - 0.23
    );
    for (const other of spawnPoints.slice(index + 1)) {
      const dx = Math.abs(x - other.position[0]);
      const dz = Math.abs(z - other.position[2]);
      expect(dx > width || dz > length).toBe(true);
    }
  }
});
