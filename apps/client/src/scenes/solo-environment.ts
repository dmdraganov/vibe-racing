import { settings } from '@game/content';
import {
  advanceWeather,
  createWeatherSchedule,
  environmentAt,
} from '@game/core';
import type { DriveScenario } from '../dev-drive-scenario.ts';

export function soloEnvironment(
  scenario?: DriveScenario,
  random?: () => number
) {
  const { tickRate } = settings.physics;
  const config = scenario
    ? { ...settings.environment, initialHour: scenario.hour }
    : settings.environment;
  const fixed = scenario?.mode === 'fixed';
  const weather = createWeatherSchedule(
    config,
    tickRate,
    random,
    scenario?.weatherIndex
  );
  if (fixed) weather.to = weather.from;
  let tick = 0;
  function current() {
    // Storm flashes and thunder still follow the simulation tick.
    const sample = environmentAt(tick, weather, config, tickRate);
    if (fixed) sample.hour = config.initialHour;
    return sample;
  }
  return {
    current,
    step() {
      tick++;
      if (!fixed) advanceWeather(weather, tick, config, tickRate, random);
      return current();
    },
  };
}
