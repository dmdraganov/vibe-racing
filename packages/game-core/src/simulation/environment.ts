import type { EnvironmentSettings } from '@game/content';

// During a hold the schedule already describes the upcoming transition.
export interface WeatherSchedule {
  startTick: number;
  durationTicks: number;
  toRain: boolean;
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
  random = Math.random
): WeatherSchedule {
  return {
    startTick: holdTicks(config, tickRate, random),
    durationTicks: Math.round(config.transitionSeconds * tickRate),
    toRain: true,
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
    schedule.toRain = !schedule.toRain;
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
  const wetness = schedule.toRain ? progress : 1 - progress;
  return { hour, wetness, grip: 1 - wetness * (1 - config.rainGrip) };
}
