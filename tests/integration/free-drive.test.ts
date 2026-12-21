import { content, settings, type DrivingAreaConfig } from '@game/content';
import {
  createFreeDrive,
  idleDrivingInput,
  type DrivingInput,
  type FreeDrive,
} from '@game/core';
import { afterEach, expect, test } from 'vitest';

const area = content.drivingAreas['practice-yard'];
const mx5 = content.vehicles.mx5.physics;
const drives: FreeDrive[] = [];

async function setup(config: DrivingAreaConfig = area, initialHp?: number) {
  const drive = await createFreeDrive(
    settings.physics,
    config,
    mx5,
    settings.nitro,
    content.surfaces.asphalt.grip,
    initialHp
  );
  drives.push(drive);
  return drive;
}

function step(drive: FreeDrive, ticks: number, input: Partial<DrivingInput>) {
  const command = { ...idleDrivingInput, ...input };
  for (let i = 0; i < ticks; i++) drive.step(command);
  return drive.getState();
}

afterEach(() => {
  for (const drive of drives.splice(0)) drive.dispose();
});

const corridor: DrivingAreaConfig = {
  ...area,
  spawn: { position: [0, 0, 0], rotation: 0 },
  barriers: [
    { position: [0, 0.5, 11], halfExtents: [100, 1, 1] },
    { position: [0, 0.5, -11], halfExtents: [100, 1, 1] },
  ],
};

function hitWall(drive: FreeDrive, velocityZ: number, velocityX = 0) {
  drive.restore({
    ...drive.snapshot(),
    z: Math.sign(velocityZ) * (10 - mx5.length / 2),
    velocityX,
    velocityZ,
  });
  return drive.step(idleDrivingInput);
}

test('урон зависит от нормальной скорости до удара и ограничен 35 HP', async () => {
  const drive = await setup(corridor);
  expect(hitWall(drive, 4, 30).hp).toBe(100);
  expect(hitWall(drive, 12, 30).hp).toBe(88);
  expect(hitWall(drive, -40).hp).toBe(53);
  expect(drive.reset().hp).toBe(53);
  expect(drive.place(corridor.spawn, true).hp).toBe(53);
  const straight = await setup(corridor);
  expect(hitWall(straight, 12).hp).toBe(88);
  expect(straight.impactSpeed).toBeCloseTo(12 - (0.12 + 0.0008 * 12 ** 2) / 60);
});

test('повторный урон через 30 шагов учитывает ограждение и снимок', async () => {
  const drive = await setup(corridor);
  expect(hitWall(drive, 12).hp).toBe(88);
  const saved = drive.snapshot();
  expect(hitWall(drive, -12).hp).toBe(76);
  drive.restore(saved);
  step(drive, 28, {});
  expect(hitWall(drive, 12).hp).toBe(88);
  expect(hitWall(drive, 12).hp).toBe(76);
});

test('границы HP меняют тягу и предел скорости, ремонт восстанавливает их', async () => {
  const drive = await setup(corridor, 10);
  expect(drive.getState().hp).toBe(10);
  for (const [hp, factor] of [
    [1, 0.7],
    [19, 0.7],
    [20, 0.85],
    [49, 0.85],
    [50, 0.95],
    [79, 0.95],
    [80, 1],
    [100, 1],
  ] as const) {
    drive.setHp(hp);
    drive.restore({ ...drive.snapshot(), velocityZ: 10 });
    const thrust =
      mx5.acceleration * factor * (1 - 10 / (mx5.topSpeed * factor));
    expect(step(drive, 1, { throttle: true }).speed).toBeCloseTo(
      10 + (thrust - 0.2) / 60,
      5
    );
  }
});

test('при 10 HP нитро усиливает тягу, выше предела машина замедляется плавно', async () => {
  const drive = await setup(corridor, 10);
  drive.restore({ ...drive.snapshot(), velocityZ: 10 });
  for (const nitro of [false, true, false]) {
    const v = drive.getState().speed;
    const limit = mx5.topSpeed * 0.7 * (nitro ? 1.1 : 1);
    const thrust =
      mx5.acceleration * 0.7 * (nitro ? 1.35 : 1) * (1 - v / limit);
    const state = step(drive, 1, { throttle: true, nitro });
    expect(state.nitroActive).toBe(nitro);
    expect(state.speed).toBeCloseTo(
      v + (thrust - 0.12 - 0.0008 * v ** 2) / 60,
      5
    );
  }
  const aboveLimit = mx5.topSpeed * 0.7 + 2;
  drive.restore({ ...drive.snapshot(), velocityZ: aboveLimit });
  expect(step(drive, 1, { throttle: true }).speed).toBeCloseTo(
    aboveLimit - (0.12 + 0.0008 * aboveLimit ** 2) / 60,
    5
  );
});

test('при 0 HP нет тяги в обе стороны и расхода нитро', async () => {
  const drive = await setup(corridor, 10);
  expect(hitWall(drive, 12).hp).toBe(0);
  drive.place(corridor.spawn);
  expect(step(drive, 60, { throttle: true }).speed).toBe(0);
  expect(step(drive, 60, { brake: true }).speed).toBe(0);
  drive.restore({ ...drive.snapshot(), velocityZ: 10 });
  const state = step(drive, 1, { throttle: true, nitro: true });
  expect(state.nitroActive).toBe(false);
  expect(state.nitro).toBe(settings.nitro.capacity);
  expect(state.speed).toBeCloseTo(10 - 0.2 / 60, 5);
});

test('MX-5 разгоняется, тормозит и переходит на задний ход около остановки', async () => {
  const drive = await setup();
  const accelerating = step(drive, 60, { throttle: true });
  expect(accelerating.speed).toBeCloseTo(5.84, 2);
  expect(accelerating.z).toBeGreaterThan(2);
  expect(accelerating.x).toBeCloseTo(area.spawn.position[0]);

  const braking = step(drive, 20, { brake: true });
  expect(braking.speed).toBeLessThan(accelerating.speed / 2);
  expect(braking.z).toBeGreaterThan(accelerating.z);
  const reversing = step(drive, 80, { brake: true });
  expect(reversing.z).toBeLessThan(braking.z);
  expect(reversing.speed).toBeGreaterThan(2);
});

test('тормозной путь на асфальте растёт обратно пропорционально сцеплению в каждую погоду', async () => {
  const drive = await setup();
  step(drive, 120, { throttle: true });
  const start = drive.snapshot();
  const braking = { ...idleDrivingInput, brake: true };
  const distance = (grip: number) => {
    drive.restore(start);
    for (let i = 0; i < 120; i++) {
      const state = drive.step(braking, grip);
      if (state.speed < 0.2) return state.z - start.z;
    }
    throw new Error('Машина не остановилась за 2 с');
  };
  const dry = distance(1);
  for (const { id, grip } of settings.environment.weather)
    expect(distance(grip) / dry, id).toBeCloseTo(1 / grip, 1);
});

test('руль плавно поворачивает машину в движении и возвращается в центр', async () => {
  const drive = await setup();
  expect(step(drive, 60, { steering: 1 }).yaw).toBe(0);
  step(drive, 120, { throttle: true });
  const turning = step(drive, 30, { throttle: true, steering: 1 });
  expect(turning.yaw).toBeGreaterThan(0.25);
  expect(turning.x).toBeGreaterThan(area.spawn.position[0]);

  const centered = step(drive, 60, {});
  const stable = step(drive, 15, {});
  expect(stable.yaw - centered.yaw).toBeLessThan(0.01);
});

test('ручник тормозит и сохраняет больше боковой скорости в повороте', async () => {
  const normal = await setup();
  const sliding = await setup();
  const start = step(normal, 110, { throttle: true });
  step(sliding, 110, { throttle: true });
  const turn = step(normal, 35, { steering: 1 });
  const drift = step(sliding, 35, { steering: 1, handbrake: true });
  const slip = (state: typeof turn) =>
    state.yaw - Math.atan2(state.x - start.x, state.z - start.z);
  expect(drift.speed).toBeLessThan(turn.speed);
  expect(slip(drift)).toBeGreaterThan(slip(turn));
});

test('нитро требует газ и скорость, расходуется за 5 с и заряжается с задержкой', async () => {
  const drive = await setup();
  expect(step(drive, 60, { throttle: true, nitro: true }).nitro).toBe(
    settings.nitro.capacity
  );
  step(drive, 100, { throttle: true });
  expect(step(drive, 1, { nitro: true }).nitroActive).toBe(false);
  const boost = step(drive, 60, { throttle: true, nitro: true });
  expect(boost.nitroActive).toBe(true);
  expect(boost.nitro).toBeCloseTo(80);
  expect(step(drive, 240, { throttle: true, nitro: true }).nitro).toBe(0);
  expect(step(drive, 120, {}).nitro).toBeCloseTo(0);
  expect(step(drive, 60, {}).nitro).toBeCloseTo(5);
  expect(step(drive, 1140, {}).nitro).toBeCloseTo(settings.nitro.capacity);
});

test('ограждение останавливает машину, а сброс ставит её на ближайшую ось дороги', async () => {
  const drive = await setup({
    ...area,
    spawn: { position: [45, 0, 60], rotation: Math.PI / 2 },
  });
  expect(
    drive.castBarrierRay({ x: 45, y: 0.8, z: 60 }, { x: 1, y: 0, z: 0 }, 12)
  ).toBeCloseTo(9);
  const approach = step(drive, 75, { throttle: true });
  expect(approach.speed).toBeGreaterThan(4);
  expect(drive.impactSpeed).toBeCloseTo(0);
  const before = drive.snapshot();
  for (let i = 0; i < 120 && drive.impactSpeed < 1; i++)
    step(drive, 1, { throttle: true });
  expect(drive.impactSpeed).toBeGreaterThan(4);
  drive.restore(before);
  expect(drive.impactSpeed).toBe(0);
  const collision = step(drive, 120, { throttle: true });
  expect(collision.x).toBeGreaterThan(51);
  expect(collision.x + mx5.length / 2).toBeLessThan(54.05);
  expect(collision.speed).toBeLessThan(0.15);

  const reset = drive.reset();
  expect(drive.impactSpeed).toBe(0);
  expect(reset).toMatchObject({
    x: 46,
    yaw: Math.PI,
    speed: 0,
    nitroActive: false,
  });
  // Pressing against the wall may shift the car by centimetres.
  expect(reset.z).toBeCloseTo(60, 1);
  expect(step(drive, 30, { throttle: true }).z).toBeLessThan(60);
});
