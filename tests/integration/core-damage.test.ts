import { defaultRace, playableVehicles, settings } from '@game/content';
import {
  buildRoadWorld,
  createProfile,
  damageStep,
  repairDecision,
  settleGarage,
} from '@game/core';
import { expect, test } from 'vitest';

const world = buildRoadWorld(defaultRace.world, defaultRace.track);
const rules = settings.economy;
const station = world.repairStations[0]!;
const [x, y, z] = station.position;
const car = { x, y, z, speed: 0, hp: 75 };
const cost = 25 * rules.repairPerHp;

test('ремонт учитывает высоту, зону, скорость в обе стороны и доступный баланс', () => {
  const check = (changes: Partial<typeof car>, credits: number | undefined) =>
    repairDecision(world, { ...car, ...changes }, credits, rules);
  for (const sign of [-1, 1]) {
    const speed = (sign * rules.repairSpeedKmh) / 3.6;
    expect(check({ y: y + sign, speed }, cost)).toEqual({
      allowed: true,
      cost,
    });
    expect(check({ speed: speed * 1.001 }, cost)).toEqual({
      allowed: false,
      reason: 'speed',
      cost,
    });
  }
  expect(check({ y: y + 1.01, hp: 100 }, cost)).toEqual({
    allowed: false,
    reason: 'outside',
    cost: 0,
  });
  expect(check({ hp: 100 }, cost)).toEqual({
    allowed: false,
    reason: 'healthy',
    cost: 0,
  });
  for (const depth of [7, -7]) {
    const pose = {
      x: x + depth * Math.sin(station.rotation),
      z: z + depth * Math.cos(station.rotation),
    };
    expect(check(pose, cost)).toEqual({
      allowed: false,
      reason: depth > 0 ? 'bay' : 'apron',
      cost,
    });
  }
  expect(check({}, undefined)).toEqual({
    allowed: false,
    reason: 'profile',
    cost,
  });
  expect(check({}, cost - 1)).toEqual({
    allowed: false,
    reason: 'insufficient',
    cost,
  });
});

test('сумма, показанная у станции, совпадает со списанием за ремонт', () => {
  const profile = createProfile('driver', rules);
  const vehicleId = rules.initialVehicle;
  const { damage, evacuation } = damageStep(world, { hp: 100 }, car);
  expect(damage).toBe(25);
  expect(evacuation).toBeUndefined();
  const hit = settleGarage(
    profile,
    { eventId: 'hit', vehicleId, kind: 'damage', damage },
    undefined,
    playableVehicles,
    rules
  );
  if (typeof hit === 'string') throw new Error(hit);
  const quote = repairDecision(world, car, hit.profile.credits, rules);
  const repair = settleGarage(
    hit.profile,
    { eventId: 'repair', vehicleId, kind: 'repair', hp: car.hp },
    undefined,
    playableVehicles,
    rules
  );
  if (typeof repair === 'string') throw new Error(repair);
  expect(quote).toEqual({ allowed: true, cost: -repair.receipt.delta });
});

test('при потере последних HP эвакуация выбирает ближайший выезд и сохраняет состояние для DNF', () => {
  for (const {
    position: [x, y, z],
    exit,
  } of world.repairStations) {
    const wreck = { x, y, z, hp: 0 };
    expect(damageStep(world, car, wreck)).toEqual({
      damage: car.hp,
      evacuation: { pose: exit, hp: 100 },
    });
    expect(wreck.hp).toBe(0);
    for (const after of [wreck, { ...wreck, hp: 100 }]) {
      expect(damageStep(world, wreck, after)).toEqual({
        damage: 0,
        evacuation: undefined,
      });
    }
  }
});
