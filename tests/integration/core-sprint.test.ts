import { content, settings, type RoadPose } from '@game/content';
import {
  buildRoadWorld,
  buildSprint,
  createCircuitRace,
  createOnlineCircuit,
} from '@game/core';
import { expect, test } from 'vitest';

const event = content.events['headland-sprint'];
const world = buildRoadWorld(event.world, event.track);
const sprint = buildSprint(world, event);
const { tickRate } = settings.physics;
const [x, y, z] = sprint.start.position;
const start = { x, y, z };

function cross({ position: [x, y, z], rotation }: RoadPose) {
  const dx = Math.sin(rotation);
  const dz = Math.cos(rotation);
  return [
    { x: x - dx, y, z: z - dz },
    { x: x + dx, y, z: z + dz },
  ] as const;
}

test('спринт идёт по графу до мыса в обратном направлении последнего участка', () => {
  expect(sprint.route.length).toBeGreaterThan(3900);
  expect(sprint.route.length).toBeLessThan(4100);
  expect(sprint.start.position).toEqual(world.graph.nodes.waterfront);
  const finish = sprint.gates.at(-1)!;
  expect(finish.position).toEqual(world.graph.nodes.headland);
  expect(Math.sin(finish.rotation)).toBeCloseTo(-1);
  expect(sprint.route.at(sprint.route.length + 50)).toEqual(
    sprint.route.at(sprint.route.length)
  );
  expect(sprint.area.roadGraph).toBe(world.graph);
  expect(sprint.spawnPoints).toHaveLength(event.track.grid.length);
  for (const [i, pose] of sprint.spawnPoints.entries()) {
    const expected = world.spawnPoints[i]!;
    expect(pose.rotation).toBeCloseTo(expected.rotation);
    for (const [j, coordinate] of pose.position.entries())
      expect(coordinate).toBeCloseTo(expected.position[j]!, 8);
  }
  const inlet = world.graph.sections.find(({ id }) => id === 'inlet-headland')!;
  expect(inlet.centerline[0]).toEqual(world.graph.nodes.headland);
});

test('точка старта, сброс, финиш и повтор спринта используют разные концы маршрута', () => {
  const race = createCircuitRace(sprint, settings.race, tickRate);
  const finish = sprint.gates.at(-1)!;
  const [before, after] = cross(finish);
  expect(race.start(before)).toBeUndefined();
  expect(race.start(start)).toEqual(sprint.spawnPoints[0]);
  for (let i = 0; i < settings.race.countdownSeconds * tickRate; i++)
    race.step(start, start);
  race.step(before, after);
  expect(race.getState()).toMatchObject({ phase: 'racing', passedGates: 0 });
  expect(race.reset()).toEqual(sprint.spawnPoints[0]);
  for (const gate of sprint.gates.slice(0, -1)) race.step(...cross(gate));
  expect(race.reset()).toEqual(sprint.gates.at(-2)!.respawn);
  race.step(after, before);
  expect(race.getState()).toMatchObject({ phase: 'racing', wrongWay: true });
  race.step(before, after);
  expect(race.getState()).toMatchObject({
    phase: 'results',
    result: { status: 'finished', completedLaps: 1 },
  });
  const [x, y, z] = race.leave().position;
  expect(race.canStart({ x, y, z })).toBe(true);
});

test('группа стартует у начала спринта и получает места после одного прохождения', () => {
  const race = createOnlineCircuit(sprint, settings.race, tickRate);
  expect(race.inStartZone(cross(sprint.gates.at(-1)!)[0])).toBe(false);
  const entrants = ['a', 'b'].map((id) => ({
    id,
    name: id,
    vehicleId: 'mx5',
    position: start,
  }));
  expect(race.start(entrants)?.size).toBe(2);
  for (let i = 0; i < settings.race.countdownSeconds * tickRate; i++)
    race.step(() => [start, start]);
  for (const gate of sprint.gates) race.step(() => cross(gate));
  expect(race.results.map(({ place }) => place)).toEqual([1, 2]);
});

test('спринт отклоняет пустую цепочку, неизвестный участок и неверное направление стыка', () => {
  for (const sections of [
    [],
    [{ section: 'unknown', reverse: false }],
    [
      ...event.sections.slice(0, -1),
      { section: 'inlet-headland', reverse: false },
    ],
  ]) {
    expect(() => buildSprint(world, { ...event, sections })).toThrow();
  }
});
