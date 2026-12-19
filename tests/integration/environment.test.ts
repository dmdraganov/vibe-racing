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
    const draws = [1, 0];
    advanceWeather(room.weather, room.tick, config, tickRate, () =>
      draws.shift()!
    );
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

test('расписание выбирает только соседние состояния и плавно меняет сцепление', () => {
  const grips = [1, 0.82, 0.97, 0.72, 0.65];
  const neighbours = [[1, 2], [0, 2], [0, 1, 3], [2, 4], [3]];
  expect(config.weather.map(({ grip }) => grip)).toEqual(grips);
  expect(config.weather.map(({ next }) => next)).toEqual(neighbours);
  expect(createWeatherSchedule(config, tickRate, () => 1).to).toBe(2);
  for (const [from, initial] of grips.entries()) {
    const destinations = new Set<number>();
    for (const draw of [0, 0.5, 0.99, 1]) {
      const schedule = createWeatherSchedule(config, tickRate, () => 0);
      schedule.to = from;
      advanceWeather(
        schedule,
        schedule.startTick + schedule.durationTicks,
        config,
        tickRate,
        () => draw
      );
      destinations.add(schedule.to);
      const at = (seconds: number) =>
        environmentAt(
          schedule.startTick + seconds * tickRate,
          schedule,
          config,
          tickRate
        );
      const target = grips[schedule.to]!;
      expect(at(0).grip).toBe(initial);
      expect(at(5).grip).toBeCloseTo(initial * 0.75 + target * 0.25);
      const end = at(20);
      expect(end.grip).toBeCloseTo(target);
      const tick = schedule.startTick + schedule.durationTicks;
      advanceWeather(schedule, tick, config, tickRate, () => 0);
      expect(environmentAt(tick, schedule, config, tickRate).grip).toBeCloseTo(
        end.grip
      );
    }
    expect([...destinations]).toEqual(neighbours[from]);
  }
});

test('нулевой генератор сохраняет повтор, перемотка идёт к грозе через ливень', () => {
  const schedule = createWeatherSchedule(config, tickRate, () => 0);
  const transitions = (draw: number) => {
    advanceWeather(
      schedule,
      schedule.startTick + schedule.durationTicks,
      config,
      tickRate,
      () => draw
    );
    return config.weather[schedule.to]!.id;
  };
  expect([0, 0, 0, 0].map(transitions)).toEqual([
    'clear',
    'sun-rain',
    'clear',
    'sun-rain',
  ]);
  expect([0.99, 0.99, 0.99].map(transitions)).toEqual([
    'cloudy',
    'heavy-rain',
    'storm',
  ]);
  const tick = schedule.startTick + schedule.durationTicks / 2;
  const middle = environmentAt(tick, schedule, config, tickRate);
  expect(middle.grip).toBeCloseTo(0.685);
  expect(middle).toMatchObject({ storm: 0.5, wetness: 1, downpour: 1 });
});

test('облачность сухая, ливень без молний, гром следует за вспышкой по часам мира', () => {
  const sample = (from: number, seconds: number) =>
    environmentAt(
      seconds * tickRate,
      { from, to: 0, startTick: 120 * tickRate, durationTicks: 20 * tickRate },
      config,
      tickRate
    );
  expect(sample(2, 17)).toMatchObject({ clouds: 1, wetness: 0, downpour: 0 });
  expect(sample(3, 17)).toMatchObject({
    downpour: 1,
    wetness: 1,
    lightning: 0,
  });
  expect(sample(4, 17)).toMatchObject({ lightning: 1, thunder: 0 });
  expect(sample(4, 18)).toMatchObject({ lightning: 0, thunder: 1 });
  expect(sample(4, 21).thunder).toBe(0);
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
