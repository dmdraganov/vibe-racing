import { content, settings, type DrivingAreaConfig } from '@game/content';
import {
  createFreeDrive,
  idleDrivingInput,
  type DrivingInput,
  type FreeDrive,
} from '@game/core';
import { afterEach, expect, test } from 'vitest';
import { sparkRate } from '../../apps/client/src/game/effects/sparks.ts';

const { mx5, gtr } = content.vehicles;
const wallX = 9;
const area: DrivingAreaConfig = {
  ...content.drivingAreas['practice-yard'],
  spawn: { position: [0, 0, 0], rotation: 0 },
  barriers: [{ position: [wallX + 1, 0.5, 0], halfExtents: [1, 1, 2000] }],
};
const beside = wallX - mx5.physics.width / 2;
const throttle = { throttle: true } as const;
const drives: FreeDrive[] = [];

async function launch(
  { x = -500, speed = 25, angle = 0 },
  vehicle: typeof mx5 | typeof gtr = mx5
) {
  const drive = await createFreeDrive(
    settings.physics,
    area,
    vehicle.physics,
    settings.nitro,
    content.surfaces.asphalt.grip
  );
  drives.push(drive);
  const yaw = (angle * Math.PI) / 180;
  drive.restore({
    ...drive.snapshot(),
    x,
    yaw,
    velocityX: speed * Math.sin(yaw),
    velocityZ: speed * Math.cos(yaw),
  });
  return drive;
}

function run(drive: FreeDrive, ticks: number, input: Partial<DrivingInput>) {
  const speeds = [drive.getState().speed];
  for (let i = 0; i < ticks; i++)
    speeds.push(drive.step({ ...idleDrivingInput, ...input }).speed);
  return speeds;
}

afterEach(() => {
  for (const drive of drives.splice(0)) drive.dispose();
});

test.each([mx5, gtr])(
  '$id: прижатая к стене машина теряет скорость даже под газом',
  async (vehicle) => {
    const x = wallX - vehicle.physics.width / 2;
    const free = run(await launch({}, vehicle), 120, throttle);
    const pressed = await launch({ x }, vehicle);
    const scraping = run(pressed, 120, { ...throttle, steering: 1 });
    expect(free.at(-1)).toBeGreaterThan(28);
    expect(scraping.at(-1)).toBeLessThan(24);
    expect(pressed.contact?.normalX).toBeCloseTo(-1);
    // Rubbing is not a hit and must not break the car.
    expect(pressed.getState().hp).toBe(100);
  }
);

test('чем круче угол удара, тем больше потеря скорости', async () => {
  const left = [];
  for (const angle of [10, 20, 30, 45]) {
    const drive = await launch({ x: 5, angle });
    left.push(run(drive, 60, {}).at(-1)!);
  }
  expect(left[0]).toBeLessThan(24);
  expect(left).toEqual([...left].sort((a, b) => b - a));
  expect(left[3]).toBeLessThan(left[0]! * 0.6);
});

test.each([10, 20, 45])(
  'после удара под %i° машина встаёт вдоль стены и разгоняется без рывка',
  async (angle) => {
    const drive = await launch({ x: 5, angle });
    const speeds = run(drive, 150, throttle);
    expect(Math.abs(drive.getState().yaw)).toBeLessThan(0.05);
    for (let i = 1; i < speeds.length; i++)
      expect(speeds[i]! - speeds[i - 1]!).toBeLessThanOrEqual(
        mx5.physics.acceleration / settings.physics.tickRate
      );
  }
);

test('перегрузка в повороте ограничена сцеплением, на скорости радиус растёт', async () => {
  const radii = [];
  for (const speed of [15, 25, 40]) {
    const drive = await launch({ speed });
    for (const grip of [1, 0.65]) {
      let previous = drive.snapshot();
      let turned = 0;
      let travelled = 0;
      for (let i = 0; i < 60; i++) {
        drive.step({ ...idleDrivingInput, steering: -1 }, grip);
        const next = drive.snapshot();
        const change = Math.hypot(
          next.velocityX - previous.velocityX,
          next.velocityZ - previous.velocityZ
        );
        expect(change * settings.physics.tickRate).toBeLessThan(
          settings.physics.tireAcceleration * grip + 1.5
        );
        turned += Math.abs(next.yaw - previous.yaw);
        travelled += next.speed / settings.physics.tickRate;
        previous = next;
      }
      if (grip === 1) radii.push(travelled / turned);
    }
  }
  expect(radii[1]).toBeGreaterThan(radii[0]!);
  expect(radii[2]).toBeGreaterThan(radii[1]! * 1.8);
});

test('искры летят от точки трения, контакт соперника определяется по его позе', async () => {
  const drive = await launch({ x: beside });
  run(drive, 60, { ...throttle, steering: 1 });
  const own = drive.contact!;
  expect(own.x).toBeCloseTo(wallX, 1);
  expect(own.velocityZ).toBeGreaterThan(15);
  expect(sparkRate(own)).toBeGreaterThan(1);
  const remote = drive.contactAt(drive.snapshot(), mx5.physics)!;
  expect(remote.x).toBeCloseTo(wallX, 1);
  expect(remote.normalX).toBeCloseTo(-1);
  expect(sparkRate(remote)).toBeGreaterThan(0);
  const away = { ...drive.snapshot(), x: beside - 1 };
  expect(drive.contactAt(away, mx5.physics)).toBeUndefined();

  const hit = await launch({ x: 6, angle: 30 });
  let burst = 0;
  for (let i = 0; i < 30; i++) {
    hit.step(idleDrivingInput);
    if (hit.contact) burst = Math.max(burst, sparkRate(hit.contact));
  }
  expect(burst).toBeGreaterThan(20);
  // Resting against the wall is silent.
  expect(sparkRate({ ...own, velocityX: 0, velocityZ: 0, impact: 0 })).toBe(0);
});

test('удар и трение повторяются одинаково после восстановления снимка', async () => {
  const drive = await launch({ x: 6, angle: 20 });
  run(drive, 4, throttle);
  const saved = drive.snapshot();
  run(drive, 60, throttle);
  const first = drive.snapshot();
  drive.restore(saved);
  run(drive, 60, throttle);
  const second = drive.snapshot();
  for (const key of ['x', 'z', 'yaw', 'speed', 'yawRate'] as const)
    expect(second[key]).toBeCloseTo(first[key], 2);
});
