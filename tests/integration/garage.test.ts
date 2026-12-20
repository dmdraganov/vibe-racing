import { expect, test } from 'vitest';
import { playableVehicles, settings } from '@game/content';
import {
  createProfile,
  settleGarage,
  setupKey,
  stockVehicle,
  tuneVehicle,
  type GarageCommand,
  type GarageReceipt,
  type PlayerProfile,
} from '@game/core';

const rules = settings.economy;
const initial = createProfile('driver', rules);
const mx5 = { eventId: 'first', vehicleId: 'mx5' };

function settle(
  profile: PlayerProfile,
  command: GarageCommand,
  previous?: GarageReceipt
) {
  return settleGarage(profile, command, previous, playableVehicles, rules);
}

test('покупка добавляет серийную машину и списывает цену один раз', () => {
  const buy = { ...mx5, vehicleId: '370z', kind: 'buy' } as const;
  expect(settle(initial, buy)).toBe('insufficient');
  expect(settle(initial, { ...buy, vehicleId: 'sport' })).toBe('invalid');
  expect(settle(initial, { ...buy, kind: 'damage', damage: 1 })).toBe('invalid');
  const result = settle({ ...initial, credits: 10000 }, buy);
  if (typeof result === 'string') throw new Error(result);
  expect(result.profile).toMatchObject({
    credits: 0,
    ownedVehicles: ['mx5', '370z'],
    garage: { mx5: stockVehicle(), '370z': stockVehicle() },
  });
  expect(settle(result.profile, buy, result.receipt)).toEqual(result);
  expect(settle(result.profile, { ...buy, eventId: 'again' })).toBe('invalid');
  expect(initial.ownedVehicles).toEqual(['mx5']);
});

test('уровни покупаются последовательно до третьего по цене каждого уровня', () => {
  const upgrade = {
    ...mx5,
    kind: 'upgrade',
    category: 'engine',
    level: 1,
  } as const;
  expect(settle(initial, { ...upgrade, level: 2 })).toBe('invalid');
  let profile = { ...initial, credits: 9500 };
  for (const [index, price] of [1500, 3000, 5000].entries()) {
    const command = { ...upgrade, level: index + 1, eventId: `${index}` };
    const result = settle(profile, command);
    if (typeof result === 'string') throw new Error(result);
    expect(result.receipt.delta).toBe(-price);
    expect(settle(result.profile, command, result.receipt)).toEqual(result);
    expect(settle(result.profile, command)).toBe('invalid');
    profile = result.profile;
  }
  expect(profile.credits).toBe(0);
  expect(profile.garage.mx5?.levels.engine).toBe(3);
  expect(settle(profile, { ...upgrade, level: 4 })).toBe('invalid');
  expect(initial.garage.mx5).toEqual(stockVehicle());
});

test('тюнинг суммирует прибавки к базе и сохраняет порядок категорий рекорда', () => {
  const vehicle = playableVehicles.gtr;
  const base = vehicle.physics;
  const levels = {
    nitro: 3,
    tire: 1,
    suspension: 2,
    brake: 3,
    gear: 2,
    turbo: 1,
    engine: 3,
  };
  expect(setupKey(stockVehicle().levels)).toBe('stock');
  expect(setupKey(levels)).toBe('3123213');
  const { physics, nitro } = tuneVehicle(vehicle, settings.nitro, levels, rules);
  expect(physics.acceleration).toBeCloseTo(base.acceleration * 1.22);
  expect(physics.topSpeed).toBeCloseTo(base.topSpeed * 1.08);
  expect(physics.braking).toBeCloseTo(base.braking * 1.21);
  expect(physics.lateralDamping).toBeCloseTo(base.lateralDamping * 1.1);
  expect(physics.steeringRate).toBeCloseTo(base.steeringRate * 1.06);
  expect(physics.grip).toBeCloseTo(base.grip * 1.05);
  expect(nitro).toEqual({ ...settings.nitro, capacity: 130 });
});

test('ремонт требует актуального HP и полной оплаты; повтор урона безопасен', () => {
  const damage = { ...mx5, kind: 'damage', damage: 25 } as const;
  for (const loss of [-1, 0, 0.5, NaN]) {
    expect(settle(initial, { ...damage, damage: loss })).toBe('invalid');
  }
  const hit = settle(initial, damage);
  if (typeof hit === 'string') throw new Error(hit);
  const repair = { ...mx5, kind: 'repair', eventId: 'repair', hp: 75 } as const;
  expect(settle(hit.profile, { ...repair, hp: 80 })).toBe('invalid');
  expect(settle({ ...hit.profile, credits: 199 }, repair)).toBe('insufficient');
  const fixed = settle(hit.profile, repair);
  if (typeof fixed === 'string') throw new Error(fixed);
  expect(fixed.profile).toEqual({ ...initial, credits: 2800 });
  expect(settle(fixed.profile, damage, hit.receipt)).toEqual({
    profile: fixed.profile,
    receipt: hit.receipt,
  });
  expect(settle(fixed.profile, { ...damage, damage: 20 }, hit.receipt)).toBe(
    'conflict'
  );
});

test('накопленный урон вызывает эвакуацию даже при нехватке кредитов', () => {
  const hit = settle(initial, { ...mx5, kind: 'damage', damage: 70 });
  if (typeof hit === 'string') throw new Error(hit);
  for (const credits of [0, 500, 3000]) {
    const command = {
      ...mx5,
      eventId: 'last',
      kind: 'damage',
      damage: 30,
    } as const;
    const result = settle({ ...hit.profile, credits }, command);
    if (typeof result === 'string') throw new Error(result);
    const balance = Math.max(0, credits - 800);
    expect(result.profile).toEqual({ ...initial, credits: balance });
    expect(result.receipt).toEqual({
      command,
      balance,
      delta: balance - credits,
      evacuated: true,
    });
    expect(settle(result.profile, command, result.receipt)).toEqual(result);
  }
});
