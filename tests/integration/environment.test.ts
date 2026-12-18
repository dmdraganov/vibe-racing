import { settings } from '@game/content';
import {
  advanceWeather,
  createWeatherSchedule,
  environmentAt,
} from '@game/core';
import { RaceRoomState } from '@game/protocol';
import { expect, test } from 'vitest';

const config = settings.environment;
const { tickRate } = settings.physics;

test('сутки начинаются в полдень, проходят через полночь и повторяются через 24 минуты', () => {
  const weather = createWeatherSchedule(config, tickRate);
  const hour = (minutes: number) =>
    environmentAt(minutes * 60 * tickRate, weather, config, tickRate).hour;
  expect([0, 6, 12, 18, 24].map(hour)).toEqual([12, 18, 0, 6, 12]);
  expect(hour(6.5)).toBe(18.5);
});

test('комната передаёт расписание намокания и высыхания с линейным изменением сцепления', () => {
  const room = new RaceRoomState();
  Object.assign(
    room.weather,
    createWeatherSchedule(config, tickRate, () => 0)
  );
  const sample = (seconds: number) => {
    room.tick = seconds * tickRate;
    advanceWeather(room.weather, room.tick, config, tickRate, () => 1);
    return environmentAt(room.tick, room.weather, config, tickRate);
  };
  expect(sample(0)).toMatchObject({ wetness: 0, grip: 1 });
  expect(sample(120).wetness).toBe(0);
  expect(sample(125).wetness).toBe(0.25);
  expect(sample(130).grip).toBeCloseTo(0.91);
  expect(sample(140)).toMatchObject({ wetness: 1, grip: 0.82 });
  expect(sample(380).wetness).toBe(1);
  expect(sample(395).wetness).toBe(0.25);
  expect(sample(400)).toMatchObject({ wetness: 0, grip: 1 });
});

test('переход к заданному тику даёт тот же результат, что и пошаговое обновление', () => {
  const random = () => 0.5;
  const stepped = createWeatherSchedule(config, tickRate, random);
  const skipped = { ...stepped };
  const end = 990 * tickRate;
  for (let tick = 0; tick <= end; tick++)
    advanceWeather(stepped, tick, config, tickRate, random);
  advanceWeather(skipped, end, config, tickRate, random);
  expect(skipped).toEqual(stepped);
  expect(environmentAt(end, skipped, config, tickRate).wetness).toBe(0.5);
});
