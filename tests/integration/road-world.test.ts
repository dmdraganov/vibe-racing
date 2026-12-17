import { content, settings, type Position } from '@game/content';
import {
  buildRoadWorld,
  createFreeDrive,
  createRoadRoute,
  idleDrivingInput,
  type DrivingInput,
} from '@game/core';
import { expect, test } from 'vitest';
import { minimapPoint } from '../../apps/client/src/ui/hud/minimap.ts';

const world = buildRoadWorld(
  content.worlds['afterlight-bay'],
  content.circuits['bay-circuit']
);

function openWorld() {
  return createFreeDrive(
    settings.physics,
    world.area,
    content.vehicles.mx5.physics,
    settings.nitro,
    content.surfaces.asphalt.grip
  );
}

test('съезды открыты, а вдоль кольца участки ограждения сохранены', async () => {
  const sim = await openWorld();
  try {
    for (const [x, , z] of world.junctions) {
      const east = { x: 1, y: 0, z: 0 };
      expect(sim.castBarrierRay({ x, y: 0.5, z }, east, 20)).toBeUndefined();
      expect(
        sim.castBarrierRay({ x, y: 0.5, z: z + 11 }, east, 20)
      ).toBeCloseTo(6.77, 2);
      sim.place({ position: [x, 0, z], rotation: Math.PI / 2 });
      for (let i = 0; i < 180; i++)
        sim.step({ ...idleDrivingInput, throttle: true });
      expect(sim.getState().x).toBeGreaterThan(x + 15);
      const reset = sim.reset();
      expect(reset.z).toBeCloseTo(z, 3);
      expect(reset.x).toBeGreaterThan(x + 15);
      expect(reset.speed).toBe(0);
      expect(sim.reset()).toEqual(reset);
    }
  } finally {
    sim.dispose();
  }
});

test.each([false, true])(
  'внешний маршрут проезжается целиком, обратное направление: %s',
  async (reverse) => {
    const sim = await openWorld();
    const [[x, , entry], [, , exit]] = world.junctions as [Position, Position];
    const radius = 6;
    const quarter = (centerZ: number, startAngle: number): Position[] =>
      Array.from({ length: 10 }, (_, index) => {
        const angle = startAngle + (index * Math.PI) / 18;
        return [
          x + radius * (1 + Math.cos(angle)),
          0,
          centerZ + radius * Math.sin(angle),
        ];
      });
    const road: Position[] = [
      [x, 0, entry + 25],
      ...quarter(entry + radius, Math.PI),
      ...world.linkRoad,
      ...quarter(exit - radius, Math.PI / 2),
      [x, 0, exit - 25],
    ];
    if (reverse) road.reverse();
    const route = createRoadRoute(road, false);
    const samples = Array.from(
      { length: Math.ceil(route.length) + 1 },
      (_, station) => route.at(station)
    );
    const angle = (value: number) =>
      Math.atan2(Math.sin(value), Math.cos(value));
    let station = 0;
    let state = sim.place(route.at(0));
    try {
      for (
        let tick = 0;
        tick < 60_000 && station < route.length - 2;
        tick += 4
      ) {
        let closest = Infinity;
        let nearest = station;
        for (
          let index = Math.max(0, station - 6);
          index < Math.min(samples.length, station + 13);
          index++
        ) {
          const [x, , z] = samples[index]!.position;
          const distance = Math.hypot(x - state.x, z - state.z);
          if (distance < closest) {
            closest = distance;
            nearest = index;
          }
        }
        station = nearest;
        expect(closest).toBeLessThan(world.area.roadWidth / 2);
        const junction = station < 48 || station > route.length - 48;
        const [x, , z] = route.at(
          station + Math.max(junction ? 2 : 5, state.speed * 0.53)
        ).position;
        const error = angle(Math.atan2(x - state.x, z - state.z) - state.yaw);
        const turn = Math.abs(
          angle(route.at(station + 35).rotation - route.at(station).rotation)
        );
        const endLimit = Math.sqrt(
          36 + 10 * Math.max(0, route.length - station - 48)
        );
        const limit = Math.min(
          endLimit,
          station < 48 ? 6 : turn > 0.22 ? 17 : 39
        );
        const input: DrivingInput = {
          ...idleDrivingInput,
          throttle: state.speed < limit,
          brake: state.speed > limit + 1,
          steering: error > 0.047 ? 1 : error < -0.047 ? -1 : 0,
        };
        for (let i = 0; i < 4; i++) state = sim.step(input);
      }
      expect(station).toBeGreaterThan(route.length - 3);
      expect(
        Math.hypot(state.x - road.at(-1)![0], state.z - road.at(-1)![2])
      ).toBeLessThan(4);
    } finally {
      sim.dispose();
    }
  }
);

test('на мини-карте север сверху и масштаб по обеим осям одинаков', () => {
  expect(minimapPoint(0, 0, 1500)).toEqual({ x: 120, y: 120 });
  expect(minimapPoint(-1500, 1500, 1500)).toEqual({ x: 12, y: 12 });
  expect(minimapPoint(1500, -1500, 1500)).toEqual({ x: 228, y: 228 });
});
