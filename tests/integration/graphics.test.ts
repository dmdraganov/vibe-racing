import { expect, test } from 'vitest';
import {
  levels,
  preset,
  profile,
  screenSettings,
} from '../../apps/client/src/settings/graphics.ts';

test('старые профили графики сохраняют уровень и получают масштаб 100%', () => {
  for (const quality of levels) {
    const settings = screenSettings({ quality });
    expect(settings.renderScale).toBe(100);
    expect(profile(settings.graphics)).toBe(quality);
    expect(screenSettings(settings)).toEqual(settings);
  }
});

test('повреждённые параметры заменяются по отдельности', () => {
  const settings = screenSettings({
    graphics: { cars: 'high', shadows: 'off', aa: 'unknown', filtering: 64 },
    renderScale: 101,
    fpsLimit: -1,
    showFps: 'false',
  });
  expect(settings).toEqual({
    graphics: { ...preset('medium'), cars: 'high', shadows: 'off' },
    renderScale: 100,
    fpsLimit: 0,
    showFps: false,
  });
  expect(profile(settings.graphics)).toBeUndefined();
  expect(screenSettings(settings)).toEqual(settings);
});
