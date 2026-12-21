import {
  content,
  playableVehicles,
  settings,
  type RoadPose,
  type VehicleHandling,
} from '@game/content';
import {
  buildRoadWorld,
  canRepair,
  createFreeDrive,
  idleDrivingInput,
  nearestRepair,
  repairDecision,
} from '@game/core';
import { expect, test } from 'vitest';
import { repairPrompt as describeRepair } from '../../apps/client/src/ui/hud/race-hud.ts';

const world = buildRoadWorld(
  content.worlds['afterlight-bay'],
  content.circuits['bay-circuit']
);
const roadDistance = 15 + world.area.roadWidth / 2;

function point(
  { position: [x, y, z], rotation }: RoadPose,
  dx: number,
  dz: number
) {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return { x: x + c * dx + s * dz, y, z: z - s * dx + c * dz };
}

test('по одной станции на район, вне старта и перекрёстков', () => {
  const [sx, , sz] = world.gates.at(-1)!.position;
  expect(world.repairStations.map((s) => s.district).sort()).toEqual([
    'center',
    'coast',
    'mountains',
    'outskirts',
    'port',
  ]);
  for (const {
    position: [x, , z],
    halfWidth,
    halfDepth,
  } of world.repairStations) {
    const radius = Math.hypot(halfWidth, halfDepth);
    expect(Math.hypot(sx - x, sz - z)).toBeGreaterThan(
      settings.race.activationRadius + radius
    );
    for (const [nx, , nz] of Object.values(world.graph.nodes))
      expect(Math.hypot(nx - x, nz - z)).toBeGreaterThan(
        radius + world.area.roadWidth
      );
  }
});

test('ремонт доступен у ворот на своём уровне, но не на дороге или соседнем месте', () => {
  for (const station of world.repairStations) {
    const center = point(station, 0, 0);
    expect(canRepair(world, center)).toBe(true);
    for (const sign of [-1, 1]) {
      expect(canRepair(world, { ...center, y: center.y + sign })).toBe(true);
      expect(canRepair(world, { ...center, y: center.y + sign * 1.01 })).toBe(
        false
      );
      for (const side of [-1, 1]) {
        expect(canRepair(world, point(station, sign * 3.5, side * 4))).toBe(
          true
        );
      }
      expect(canRepair(world, point(station, sign * 3.51, 0))).toBe(false);
      expect(canRepair(world, point(station, 0, sign * 4.01))).toBe(false);
    }
    const road = point(station, 0, -roadDistance);
    expect(canRepair(world, road)).toBe(false);
    expect(nearestRepair(world, road)).toEqual(station.exit);
  }
});

test('клиент разрешает ремонт до 5 км/ч включительно при полной оплате', () => {
  const station = world.repairStations[0]!;
  const car = {
    ...point(station, 0, 0),
    yaw: station.rotation,
    hp: 75,
    speed: 5 / 3.6,
    nitro: 100,
    nitroActive: false,
  };
  const cost = 25 * settings.economy.repairPerHp;
  function repairPrompt(
    track: typeof world,
    pose: typeof car,
    credits: number | undefined
  ) {
    return describeRepair(
      repairDecision(track, pose, credits, settings.economy),
      credits
    );
  }
  expect(repairPrompt(world, car, cost)).toEqual({
    enabled: true,
    text: `Ремонт за ${cost} кр.`,
  });
  const moving = { ...car, speed: 5.01 / 3.6 };
  expect(canRepair(world, moving)).toBe(true);
  expect(repairPrompt(world, moving, cost)?.enabled).toBe(false);
  expect(repairPrompt(world, car, cost - 1)?.enabled).toBe(false);
  expect(repairPrompt(world, car, undefined)?.enabled).toBe(false);
  expect(
    repairPrompt(world, { ...car, ...point(station, 0, -10) }, cost)
  ).toEqual({
    enabled: false,
    text: 'Остановитесь в жёлтой рамке',
  });
  expect(
    repairPrompt(world, { ...car, ...point(station, 0, 8) }, cost)
  ).toEqual({
    enabled: false,
    text: 'Для ремонта вернитесь в жёлтую рамку перед боксом',
  });
  expect(repairPrompt(world, { ...car, hp: 100 }, cost)?.enabled).toBe(false);
  expect(
    repairPrompt(world, { ...car, ...point(station, 0, -roadDistance) }, cost)
  ).toBeUndefined();
});

function openWorld(physics: VehicleHandling = content.vehicles.mx5.physics) {
  return createFreeDrive(
    settings.physics,
    world.area,
    physics,
    settings.nitro,
    content.surfaces.asphalt.grip
  );
}

for (const vehicle of Object.values(playableVehicles)) {
  test(`${vehicle.id}: заезд с обеих сторон, остановка, разворот и выезд на каждой станции`, async () => {
    const sim = await openWorld(vehicle.physics);
    try {
      for (const station of world.repairStations) {
        const {
          rotation,
          position: [x, , z],
        } = station;
        const c = Math.cos(rotation),
          s = Math.sin(rotation);
        for (const side of [-1, 1] as const) {
          const start = point(station, -side * 25, -roadDistance);
          let car = sim.place({
            position: [start.x, start.y, start.z],
            rotation: rotation + (side * Math.PI) / 2,
          });
          const across = () => c * (car.x - x) - s * (car.z - z);
          const depth = () => s * (car.x - x) + c * (car.z - z);
          let impact = 0;
          function drive(steering: -1 | 0 | 1, brake = false) {
            car = sim.step({
              ...idleDrivingInput,
              steering,
              throttle: brake || car.speed < 4,
              brake,
            });
            impact = Math.max(impact, sim.impactSpeed);
          }
          // Approach along the road at 4 m/s, releasing the steering before
          // the end of each turn to allow the wheels to return to centre.
          for (let i = 0; i < 500 && side * across() < -5; i++) drive(0);
          for (let i = 0; i < 180 && side * (car.yaw - rotation) > 0.24; i++)
            drive(side === 1 ? -1 : 1);
          for (let i = 0; i < 430 && depth() < -2.9; i++) drive(0);
          for (let i = 0; i < 40; i++) drive(0, true);
          expect(canRepair(world, car)).toBe(true);
          expect(car.speed * 3.6).toBeLessThanOrEqual(
            settings.economy.repairSpeedKmh
          );
          for (let i = 0; i < 300 && car.yaw - rotation < Math.PI - 0.24; i++)
            drive(1);
          for (let i = 0; i < 440 && depth() > 1 - roadDistance; i++) drive(0);
          expect(depth()).toBeLessThanOrEqual(1 - roadDistance);
          expect(impact).toBeLessThan(0.1);
        }
      }
    } finally {
      sim.dispose();
    }
  }, 20_000);
}

test('проезд с дороги до ворот открыт, рядом с воротами есть коллизия фасада', async () => {
  const sim = await openWorld();
  try {
    for (const station of world.repairStations) {
      const { rotation } = station;
      const direction = { x: Math.sin(rotation), y: 0, z: Math.cos(rotation) };
      for (const dx of [-10, -3, 0, 3, 9, 19]) {
        const start = point(station, dx, -roadDistance);
        const depth = Math.abs(dx) < 3.5 ? 6 : 4;
        expect(
          sim.castBarrierRay(
            { ...start, y: start.y + 0.5 },
            direction,
            roadDistance + depth
          )
        ).toBeUndefined();
      }
      for (const dx of [-4, 4, 13]) {
        const start = point(station, dx, 0);
        expect(
          sim.castBarrierRay({ ...start, y: start.y + 0.5 }, direction, 8)
        ).toBeCloseTo(5, 1);
      }
      const start = point(station, 0, -roadDistance);
      sim.place({ position: [start.x, start.y, start.z], rotation });
      for (let i = 0; i < 240 && !canRepair(world, sim.getState()); i++)
        sim.step({ ...idleDrivingInput, throttle: true });
      expect(canRepair(world, sim.getState())).toBe(true);
      expect(sim.getState().hp).toBe(100);
    }
  } finally {
    sim.dispose();
  }
});

test('после эвакуации со всех пяти площадок можно выехать на дорогу без удара', async () => {
  const sim = await openWorld();
  try {
    for (const station of world.repairStations) {
      sim.place(station.exit);
      expect(sim.getState().speed).toBe(0);
      expect(canRepair(world, sim.getState())).toBe(false);
      const exit = point(station, 9, -2);
      expect(sim.getState().x).toBeCloseTo(exit.x, 3);
      expect(sim.getState().z).toBeCloseTo(exit.z, 3);
      const road = point(station, 9, -roadDistance);
      const distanceToRoad = () => {
        const { x, z } = sim.getState();
        return Math.hypot(x - road.x, z - road.z);
      };
      for (let i = 0; i < 240 && distanceToRoad() >= 0.5; i++)
        sim.step({ ...idleDrivingInput, throttle: true });
      const { y, hp } = sim.getState();
      expect(distanceToRoad()).toBeLessThan(0.5);
      expect(y).toBeCloseTo(road.y);
      expect(hp).toBe(100);
    }
  } finally {
    sim.dispose();
  }
});
