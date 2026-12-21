import type { EnvironmentSettings } from '@game/content';

// During a hold the schedule already describes the upcoming transition.
export interface WeatherSchedule {
  startTick: number;
  durationTicks: number;
  from: number;
  to: number;
}

function nextWeather(
  config: EnvironmentSettings,
  from: number,
  random: () => number
) {
  const { next } = config.weather[from]!;
  return next[Math.min(next.length - 1, Math.floor(random() * next.length))]!;
}

function holdTicks(
  config: EnvironmentSettings,
  tickRate: number,
  random: () => number
) {
  const { minHoldSeconds, maxHoldSeconds } = config;
  return Math.round(
    (minHoldSeconds + random() * (maxHoldSeconds - minHoldSeconds)) * tickRate
  );
}

export function createWeatherSchedule(
  config: EnvironmentSettings,
  tickRate: number,
  random = Math.random,
  from = 0
): WeatherSchedule {
  return {
    startTick: holdTicks(config, tickRate, random),
    durationTicks: Math.round(config.transitionSeconds * tickRate),
    from,
    to: nextWeather(config, from, random),
  };
}

export function advanceWeather(
  schedule: WeatherSchedule,
  tick: number,
  config: EnvironmentSettings,
  tickRate: number,
  random = Math.random
) {
  while (tick >= schedule.startTick + schedule.durationTicks) {
    schedule.startTick +=
      schedule.durationTicks + holdTicks(config, tickRate, random);
    schedule.from = schedule.to;
    schedule.to = nextWeather(config, schedule.from, random);
  }
}

export function environmentAt(
  tick: number,
  schedule: WeatherSchedule,
  config: EnvironmentSettings,
  tickRate: number
) {
  const hour =
    (config.initialHour + tick / (tickRate * config.secondsPerHour)) % 24;
  const progress = Math.max(
    0,
    Math.min(1, (tick - schedule.startTick) / schedule.durationTicks)
  );
  const from = config.weather[schedule.from]!;
  const to = config.weather[schedule.to]!;
  const blend = (a: number, b: number) => a + (b - a) * progress;
  const storm = blend(from.storm, to.storm);
  // World time keeps the flash and delayed rumble in phase across snapshots.
  const phase = (tick / tickRate) % 17;
  return {
    hour,
    grip: blend(from.grip, to.grip),
    wetness: blend(from.wetness, to.wetness),
    clouds: blend(from.clouds, to.clouds),
    downpour: blend(from.downpour, to.downpour),
    storm,
    lightning: storm * Math.max(0, 1 - phase / 0.4) ** 2,
    thunder: phase < 1 ? 0 : storm * Math.max(0, 1 - (phase - 1) / 3) ** 2,
  };
}

export type Environment = ReturnType<typeof environmentAt>;
