import {
  content,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  buildCircuit,
  createFreeDrive,
  idleDrivingInput,
  stockVehicle,
  tuneVehicle,
  type FreeDrive,
} from '@game/core';
import { expect, test } from 'vitest';

const { area, route } = buildCircuit(content.circuits['bay-circuit']);
const { tickRate } = settings.physics;
const throttle = { ...idleDrivingInput, throttle: true };
const brake = { ...idleDrivingInput, brake: true };

async function setup(id: VehicleId, levels = stockVehicle().levels) {
  const tuned = tuneVehicle(
    playableVehicles[id],
    settings.nitro,
    levels,
    settings.economy
  );
  return createFreeDrive(
    settings.physics,
    { ...area, spawn: route.at(0) },
    tuned.physics,
    tuned.nitro,
    content.surfaces.asphalt.grip
  );
}

function measure(drive: FreeDrive, grip: number) {
  for (let ticks = 1; ticks <= 15 * tickRate; ticks++) {
    const start = drive.step(throttle, grip);
    if (start.speed < 100 / 3.6) continue;
    for (let i = 0; i < 6 * tickRate; i++) {
      const state = drive.step(brake, grip);
      if (state.speed < 0.2)
        return { seconds: ticks / tickRate, meters: state.z - start.z };
    }
    throw new Error('Машина не остановилась за 6 с');
  }
  throw new Error('Машина не достигла 100 км/ч за 15 с');
}

const targets = {
  mx5: 9.4,
  'm3-g80': 3.9,
  '370z': 5.3,
  '911-gt3-rs-992': 3.2,
  gtr: 3.7,
};
for (const { id } of Object.values(playableVehicles)) {
  test(`${id}: пять повторов 0–100 и торможения на сухой и мокрой прямой`, async () => {
    const drive = await setup(id);
    try {
      const start = drive.snapshot();
      function repeat(grip: number) {
        drive.restore(start);
        const first = measure(drive, grip);
        for (let i = 1; i < 5; i++) {
          drive.restore(start);
          expect(measure(drive, grip)).toEqual(first);
        }
        return first;
      }
      const clear = settings.environment.weather.find((p) => p.id === 'clear');
      const rain = settings.environment.weather.find(
        (p) => p.id === 'sun-rain'
      );
      if (!clear || !rain)
        throw new Error('Для замера нужны ясная погода и дождь');
      const dry = repeat(clear.grip);
      const wet = repeat(rain.grip);
      expect(Math.abs(dry.seconds - targets[id])).toBeLessThan(0.15);
      expect(wet.seconds).toBeGreaterThan(dry.seconds);
      expect(dry.meters).toBeGreaterThan(0);
      expect(wet.meters).toBeGreaterThan(dry.meters);
    } finally {
      drive.dispose();
    }
  });
}

async function turn(id: VehicleId, levels = stockVehicle().levels) {
  const drive = await setup(id, levels);
  try {
    drive.restore({ ...drive.snapshot(), speed: 15, velocityZ: 15 });
    const input = {
      ...idleDrivingInput,
      steering: 1,
      handbrake: true,
    } as const;
    for (let i = 0; i < tickRate / 2; i++) drive.step(input);
    const { yaw, velocityX, velocityZ } = drive.snapshot();
    const slip = yaw - Math.atan2(velocityX, velocityZ);
    for (let i = 0; i < tickRate / 4; i++) drive.step(idleDrivingInput);
    const end = drive.snapshot();
    const residual = end.yaw - Math.atan2(end.velocityX, end.velocityZ);
    expect(residual).toBeGreaterThan(0);
    expect(residual).toBeLessThan(slip);
    return { yaw, slip, residual };
  } finally {
    drive.dispose();
  }
}

test('MX-5: тюнинг улучшает разгон, торможение и поворот; ремонт возвращает тягу', async () => {
  const levels = {
    ...stockVehicle().levels,
    engine: 2,
    brake: 2,
    suspension: 2,
  };
  const stock = await setup('mx5');
  const tuned = await setup('mx5', levels);
  try {
    const start = tuned.snapshot();
    const base = measure(stock, 1);
    const healthy = measure(tuned, 1);
    expect(healthy.seconds).toBeLessThan(base.seconds);
    expect(healthy.meters).toBeLessThan(base.meters);
    tuned.restore({ ...start, hp: 40 });
    const damaged = measure(tuned, 1);
    expect(damaged.seconds).toBeGreaterThan(healthy.seconds);
    tuned.place(route.at(0));
    tuned.setHp(100);
    expect(measure(tuned, 1)).toEqual(healthy);
    expect((await turn('mx5', levels)).yaw).toBeGreaterThan(
      (await turn('mx5')).yaw
    );
  } finally {
    stock.dispose();
    tuned.dispose();
  }
});

test('при 54 км/ч MX-5 быстрее поворачивает, 370Z удерживает занос, GT-R устойчивее', async () => {
  const mx5 = await turn('mx5');
  const m3 = await turn('m3-g80');
  const z = await turn('370z');
  const porsche = await turn('911-gt3-rs-992');
  const gtr = await turn('gtr');
  for (const other of [m3, z, porsche, gtr])
    expect(mx5.yaw).toBeGreaterThan(other.yaw);
  expect(z.residual).toBeGreaterThan(porsche.residual);
  for (const other of [mx5, m3]) {
    expect(z.slip).toBeGreaterThan(other.slip);
    expect(z.residual).toBeGreaterThan(other.residual);
    expect(gtr.slip).toBeLessThan(other.slip);
    expect(gtr.residual).toBeLessThan(other.residual);
  }
});
