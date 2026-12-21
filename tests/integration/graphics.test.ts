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
    expect(settings.brightness).toBe(100);
    expect(settings.flashes).toBe('normal');
    expect(settings.graphics.reflections).toBe(quality);
    expect(settings.graphics.bloom).toBe(quality === 'high' ? 'on' : 'off');
    expect(profile(settings.graphics)).toBe(quality);
    expect(screenSettings(settings)).toEqual(settings);
  }
});

test('старые ручные настройки сохраняют свечение и отражения до их явной смены', () => {
  const saved = screenSettings({
    graphics: { cars: 'low', environment: 'high' },
  });
  expect(saved.graphics.reflections).toBe('low');
  expect(saved.graphics.bloom).toBe('on');
  saved.graphics.reflections = 'high';
  saved.graphics.bloom = 'off';
  expect(screenSettings(saved)).toEqual(saved);
});

test('повреждённые параметры заменяются по отдельности', () => {
  const settings = screenSettings({
    graphics: { cars: 'high', shadows: 'off', aa: 'unknown', filtering: 64 },
    renderScale: 101,
    brightness: 155,
    flashes: 'bright',
    fpsLimit: -1,
    showFps: 'false',
  });
  expect(settings).toEqual({
    graphics: {
      ...preset('medium'),
      cars: 'high',
      reflections: 'high',
      shadows: 'off',
    },
    renderScale: 100,
    brightness: 100,
    flashes: 'normal',
    fpsLimit: 0,
    showFps: false,
  });
  expect(profile(settings.graphics)).toBeUndefined();
  expect(screenSettings(settings)).toEqual(settings);
});
