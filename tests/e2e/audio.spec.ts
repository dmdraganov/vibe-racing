/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import type { DriveSnapshot } from '@game/core';

type AudioModule =
  typeof import('../../apps/client/src/game/audio/driving-audio.ts');

test('звуки машины и гонки различимы в выходном сигнале без музыки', async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.locator('#music').fill('0');
  await page.getByText('Готово').click();
  const measurements = await page.evaluate(async (path) => {
    const { drivingAudio }: AudioModule = await import(path);
    const cruise: DriveSnapshot = {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 18,
      velocityX: 0,
      velocityZ: 18,
      nitro: 100,
      nitroActive: false,
      steering: 0,
      rechargeDelay: 0,
    };
    async function render(event: string) {
      const context = new OfflineAudioContext(1, 22050, 44100);
      const events = new AbortController();
      const audio = drivingAudio(context, events.signal)!;
      const car = { ...cruise };
      if (event === 'slip') car.velocityX = 9;
      if (event === 'idle') car.speed = car.velocityZ = 0;
      car.nitroActive = event === 'nitro';
      audio.update(
        car,
        false,
        event === 'impact' ? 8 : 0,
        event === 'rain' ? 1 : 0,
        event === 'countdown'
          ? { phase: 'countdown', secondsRemaining: 3 }
          : { phase: 'free-drive' },
        event === 'finish' ? 'finished' : undefined,
        false
      );
      const buffer = await context.startRendering();
      events.abort();
      return buffer.getChannelData(0);
    }
    const baseline = await render('cruise');
    const crossings = (samples: Float32Array) =>
      samples.reduce(
        (count, sample, i) =>
          count + Number(i > 11025 && sample > 0 && samples[i - 1]! <= 0),
        0
      );
    const idle = await render('idle');
    const changes: Record<string, number> = {};
    for (const event of [
      'slip',
      'nitro',
      'impact',
      'rain',
      'countdown',
      'finish',
    ]) {
      const samples = await render(event);
      // Subtract the same steady engine so a missing effect measures zero.
      const delta = samples.reduce(
        (sum, value, i) =>
          sum + (value - (event === 'finish' ? 0 : baseline[i]!)) ** 2,
        0
      );
      changes[event] = Math.sqrt(delta / samples.length);
    }
    return { idle: crossings(idle), cruise: crossings(baseline), changes };
  }, '/src/game/audio/driving-audio.ts');
  expect(measurements.idle).toBeGreaterThan(0);
  expect(measurements.cruise).toBeGreaterThan(measurements.idle);
  for (const [event, change] of Object.entries(measurements.changes))
    expect(change, event).toBeGreaterThan(0.002);
});
