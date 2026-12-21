import { expect, test } from 'vitest';
import {
  content,
  defaultRace,
  playableVehicles,
  settings,
} from '@game/content';
import {
  createProfile,
  driftOutcome,
  pursuitOutcome,
  isNightHour,
  raceOutcome,
  recordKey,
  settleEvent,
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
const attempt = {
  eventId: 'first',
  vehicleId: 'mx5',
  event: defaultRace,
  nightAtStart: false,
  setup: 'stock',
};
const timeTrial = { format: 'time-trial' } as const;
const solo = raceOutcome(attempt, finish, timeTrial, rules);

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
      (place) =>
        raceOutcome(
          { ...attempt, nightAtStart: night },
          finish,
          place === null ? timeTrial : { format: 'competition', place },
          rules
        ).delta
    );
    expect(rewards).toEqual(
      night ? [1750, 2500, 1750, 1125, 750] : [1400, 2000, 1400, 900, 600]
    );
    const dnf = raceOutcome(
      { ...attempt, eventId: 'dnf', nightAtStart: night },
      { ...finish, completedLaps: 1, status: 'dnf', totalSeconds: null },
      { format: 'competition', place: null },
      rules
    );
    expect(settleEvent(initial, dnf, undefined, rules)).toMatchObject({
      profile: initial,
      receipt: { newRecord: false, delta: 0 },
    });
  }
});

test('пять дневных финишей на время дают ровно цену 370Z', () => {
  expect(initial).toMatchObject({ credits: 3000, ownedVehicles: ['mx5'] });
  let profile = initial;
  for (let i = 0; i < 5; i++) {
    const run = settleEvent(
      profile,
      { ...solo, eventId: `${i}` },
      undefined,
      rules
    );
    if (run === 'conflict') throw new Error('Fresh attempt rejected');
    profile = run.profile;
    expect(run.receipt.newRecord).toBe(i === 0);
  }
  expect(profile.credits).toBe(playableVehicles['370z'].price);
  expect(initial.credits).toBe(3000);
});

test('личный рекорд учитывает штраф, маршрут, машину и набор улучшений', () => {
  const first = settleEvent(initial, solo, undefined, rules);
  if (first === 'conflict') throw new Error('First attempt rejected');
  const key = recordKey('mx5', defaultRace.id);
  expect(first.profile.records).toEqual({ [key]: 155.125 });
  const tuned = raceOutcome(
    { ...attempt, eventId: 'second', setup: '1000000' },
    finish,
    timeTrial,
    rules
  );
  expect(tuned.setup).toBe('1000000');
  for (const change of [
    { vehicleId: '370z' },
    { setup: tuned.setup },
    { routeId: 'other' },
  ]) {
    const next = { ...solo, ...change, eventId: 'second' };
    const other = recordKey(next.vehicleId, next.routeId, next.setup);
    expect(settleEvent(first.profile, next, undefined, rules)).toMatchObject({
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
        undefined,
        rules
      )
    ).toMatchObject({
      profile: { records: { [key]: Math.min(seconds, 155.125) } },
      receipt: { newRecord: seconds < 155.125 },
    });
  }
});

test('повтор возвращает исходную квитанцию и текущий профиль; иной итог отклоняется', () => {
  const first = settleEvent(initial, solo, undefined, rules);
  if (first === 'conflict') throw new Error('First attempt rejected');
  const fine = pursuitOutcome('fine', 1, 'caught', rules);
  const second = settleEvent(first.profile, fine, undefined, rules);
  if (second === 'conflict') throw new Error('Fine rejected');
  expect(second.receipt).toMatchObject({ delta: -1000, balance: 3400 });
  expect(settleEvent(second.profile, fine, second.receipt, rules)).toEqual(
    second
  );
  expect(settleEvent(second.profile, solo, first.receipt, rules)).toEqual({
    profile: second.profile,
    receipt: first.receipt,
  });
  for (const conflict of [
    { ...solo, result: { ...finish, penaltySeconds: 0 } },
    { ...solo, vehicleId: 'gtr' },
    { ...solo, place: 2 },
    { ...fine, eventId: solo.eventId, delta: solo.delta },
  ]) {
    expect(settleEvent(second.profile, conflict, first.receipt, rules)).toBe(
      'conflict'
    );
  }
});

test('спринт использует собственные призовые и ключ рекорда', () => {
  const event = content.events['headland-sprint'];
  const start = { ...attempt, event };
  const result = { ...finish, completedLaps: 1 };
  const sprint = raceOutcome(start, result, timeTrial, rules);
  expect(sprint).toMatchObject({ routeId: event.id, delta: 1260 });
  expect(
    raceOutcome(start, result, { format: 'competition', place: 1 }, rules).delta
  ).toBe(1800);
  for (const place of [null, 0, 1.5, 5]) {
    expect(() =>
      raceOutcome(start, result, { format: 'competition', place }, rules)
    ).toThrow(RangeError);
  }
  expect(settleEvent(initial, sprint, undefined, rules)).toMatchObject({
    profile: { records: { [recordKey('mx5', event.id)]: finish.totalSeconds } },
  });
});

test('недопустимые очки и розыск не создают квитанцию', () => {
  const drift = driftOutcome('points', 0, 'finished', rules);
  for (const score of [NaN, Infinity, -1]) {
    expect(() => driftOutcome('points', score, 'finished', rules)).toThrow(
      RangeError
    );
    expect(settleEvent(initial, { ...drift, score }, undefined, rules)).toBe(
      'conflict'
    );
  }
  const pursuit = pursuitOutcome('level', 1, 'caught', rules);
  for (const peakLevel of [0, 1.5, 6, NaN]) {
    expect(() => pursuitOutcome('level', peakLevel, 'caught', rules)).toThrow(
      RangeError
    );
    expect(
      settleEvent(initial, { ...pursuit, peakLevel }, undefined, rules)
    ).toBe('conflict');
  }
});

test('дрифт и погоня: прерывание, предел награды и штраф по остатку', () => {
  const drift = driftOutcome('drift', 1200, 'finished', rules);
  expect(drift.delta).toBe(120);
  expect(driftOutcome('max', 30000, 'finished', rules).delta).toBe(2500);
  expect(driftOutcome('abort', 1200, 'interrupted', rules).delta).toBe(0);
  expect(settleEvent(initial, { ...drift, delta: 240 }, undefined, rules)).toBe(
    'conflict'
  );
  expect(pursuitOutcome('escape', 5, 'escaped', rules).delta).toBe(2000);
  expect(pursuitOutcome('tow', 4, 'interrupted', rules).delta).toBe(0);
  expect(
    settleEvent(
      { ...initial, credits: 150 },
      pursuitOutcome('fine', 2, 'caught', rules),
      undefined,
      rules
    )
  ).toMatchObject({ receipt: { delta: -150, balance: 0 } });
});
