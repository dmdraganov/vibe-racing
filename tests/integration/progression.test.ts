import { expect, test } from 'vitest';
import { playableVehicles, settings } from '@game/content';
import {
  createProfile,
  isNightHour,
  raceOutcome,
  recordKey,
  settleEvent,
  type EventOutcome,
  type RaceResult,
} from '@game/core';

const rules = settings.economy;
const initial = createProfile('driver', rules);
const finish: RaceResult = {
  status: 'finished',
  completedLaps: 2,
  elapsedSeconds: 152.125,
  penaltySeconds: 3,
  totalSeconds: 155.125,
};
const solo = raceOutcome('first', 'mx5', finish, false, null, rules);

test('призы зависят от места и ночи на старте; DNF без приза и рекорда', () => {
  expect([0, 5.99, 6, 12, 17.99, 18, 23].map(isNightHour)).toEqual([
    true,
    true,
    false,
    false,
    false,
    true,
    true,
  ]);
  for (const night of [false, true]) {
    const rewards = [null, 1, 2, 3, 4].map(
      (place) => raceOutcome('race', 'mx5', finish, night, place, rules).delta
    );
    expect(rewards).toEqual(
      night ? [1750, 2500, 1750, 1125, 750] : [1400, 2000, 1400, 900, 600]
    );
    const dnf = raceOutcome(
      'dnf',
      'mx5',
      { ...finish, completedLaps: 1, status: 'dnf', totalSeconds: null },
      night,
      null,
      rules
    );
    expect(settleEvent(initial, dnf, undefined)).toMatchObject({
      profile: initial,
      receipt: { newRecord: false, delta: 0 },
    });
  }
});

test('пять дневных финишей на время дают ровно цену 370Z', () => {
  expect(initial).toMatchObject({ credits: 3000, ownedVehicles: ['mx5'] });
  let profile = initial;
  for (let i = 0; i < 5; i++) {
    const run = settleEvent(profile, { ...solo, eventId: `${i}` }, undefined);
    if (run === 'conflict') throw new Error('Fresh attempt rejected');
    profile = run.profile;
    expect(run.receipt.newRecord).toBe(i === 0);
  }
  expect(profile.credits).toBe(playableVehicles['370z'].price);
  expect(initial.credits).toBe(3000);
});

test('личный рекорд учитывает штраф, маршрут, машину и набор улучшений', () => {
  const first = settleEvent(initial, solo, undefined);
  if (first === 'conflict') throw new Error('First attempt rejected');
  const key = recordKey('mx5', rules.routeId);
  expect(first.profile.records).toEqual({ [key]: 155.125 });
  const tuned = raceOutcome('second', 'mx5', finish, false, null, rules, '1000000');
  expect(tuned.setup).toBe('1000000');
  for (const change of [
    { vehicleId: '370z' },
    { setup: tuned.setup },
    { routeId: 'other' },
  ]) {
    const next = { ...solo, ...change, eventId: 'second' };
    const other = recordKey(next.vehicleId, next.routeId, next.setup);
    expect(settleEvent(first.profile, next, undefined)).toMatchObject({
      profile: { records: { [key]: 155.125, [other]: 155.125 } },
      receipt: { newRecord: true },
    });
  }
  for (const seconds of [160, 155.125, 155.124]) {
    const result = {
      ...finish,
      elapsedSeconds: seconds,
      penaltySeconds: 0,
      totalSeconds: seconds,
    };
    expect(
      settleEvent(
        first.profile,
        { ...solo, result, eventId: 'next' },
        undefined
      )
    ).toMatchObject({
      profile: { records: { [key]: Math.min(seconds, 155.125) } },
      receipt: { newRecord: seconds < 155.125 },
    });
  }
});

test('повтор возвращает исходную квитанцию и текущий профиль; иной итог отклоняется', () => {
  const first = settleEvent(initial, solo, undefined);
  if (first === 'conflict') throw new Error('First attempt rejected');
  const fine: EventOutcome = {
    kind: 'pursuit',
    eventId: 'fine',
    score: 0,
    delta: -5000,
  };
  const second = settleEvent(first.profile, fine, undefined);
  if (second === 'conflict') throw new Error('Fine rejected');
  expect(second.receipt).toMatchObject({ delta: -4400, balance: 0 });
  expect(settleEvent(second.profile, fine, second.receipt)).toEqual(second);
  expect(settleEvent(second.profile, solo, first.receipt)).toEqual({
    profile: second.profile,
    receipt: first.receipt,
  });
  for (const conflict of [
    { ...solo, result: { ...finish, penaltySeconds: 0 } },
    { ...solo, vehicleId: 'gtr' },
    { ...solo, place: 2 },
    { ...fine, eventId: solo.eventId, delta: solo.delta },
  ]) {
    expect(settleEvent(second.profile, conflict, first.receipt)).toBe(
      'conflict'
    );
  }
});
