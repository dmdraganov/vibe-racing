import { settings } from '@game/content';

export interface DriveScenario {
  hour: number;
  weatherIndex: number;
  mode: 'fixed' | 'dynamic';
}

export function parseDriveScenario(
  time: string | null | undefined,
  weather: string | null | undefined,
  dynamic = false
): DriveScenario | string {
  if (!time || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return 'Укажи --time в формате ЧЧ:ММ (от 00:00 до 23:59).';
  }

  const profiles = settings.environment.weather;
  const weatherIndex = profiles.findIndex(({ id }) => id === weather);
  if (weatherIndex === -1) {
    return `Укажи --weather: ${profiles.map(({ id }) => id).join(', ')}.`;
  }

  const hour = Number(time.slice(0, 2)) + Number(time.slice(3)) / 60;
  return { hour, weatherIndex, mode: dynamic ? 'dynamic' : 'fixed' };
}
