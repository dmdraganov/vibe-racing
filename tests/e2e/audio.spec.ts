/// <reference lib="dom" />
import { writeFile } from 'node:fs/promises';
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
  await page.getByRole('button', { name: 'Звук', exact: true }).click();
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
      hp: 100,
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
        {
          wetness: Number(event === 'rain' || event === 'downpour'),
          downpour: Number(event === 'downpour'),
          thunder: Number(event === 'thunder'),
        },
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
      'downpour',
      'thunder',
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
  expect(measurements.changes.downpour).toBeGreaterThan(
    measurements.changes.rain!
  );
  for (const [event, change] of Object.entries(measurements.changes))
    expect(change, event).toBeGreaterThan(0.002);
});

if (process.env.E2E_AUDIO_SAMPLE === '1')
  test('P0.6: WAV штатного микса для прослушивания', async ({ page }, info) => {
    await page.route(
      (url) => url.pathname.startsWith('/game/'),
      (route) => route.abort()
    );
    await page.goto('/');
    await page.bringToFront();
    const { samples, rate } = await page.evaluate(async (path) => {
      const { drivingAudio }: AudioModule = await import(path);
      const rate = 44100;
      const duration = 20;
      const context = new OfflineAudioContext(1, duration * rate, rate);
      const events = new AbortController();
      const audio = drivingAudio(context, events.signal)!;
      function update(t: number) {
        const speed =
          t < 11
            ? Math.max(0, t - 3) * 4.5
            : t < 13
              ? 36 - (t - 11) * 5
              : 18 + Math.min(4, t - 13) * 6;
        audio.update(
          {
            x: 0,
            y: 0,
            z: 0,
            yaw: 0,
            speed,
            hp: 100,
            velocityX:
              t >= 11 && t < 13 ? 9 * Math.sin(((t - 11) * Math.PI) / 2) : 0,
            velocityZ: speed,
            nitro: 100,
            nitroActive: t >= 14 && t < 17,
            steering: 0,
            rechargeDelay: 0,
          },
          (t >= 3 && t < 11) || (t >= 13 && t < 18),
          t === 13 ? 8 : 0,
          { wetness: Math.min(1, Math.max(0, t - 9)), downpour: 0, thunder: 0 },
          t < 3
            ? { phase: 'countdown', secondsRemaining: 3 - t }
            : {
                phase: 'racing',
                lap: 1,
                passedGates: 0,
                nextGate: {
                  number: 1,
                  width: 10,
                  position: [0, 0, 100],
                  rotation: 0,
                  respawn: { position: [0, 0, 0], rotation: 0 },
                },
                elapsedSeconds: t - 3,
                penaltySeconds: 0,
                wrongWay: false,
              },
          t >= 18 ? 'finished' : undefined,
          false
        );
      }

      // Schedule pauses before rendering so updates follow the audio clock.
      const fps = 30;
      update(0);
      const pauses = Array.from({ length: duration * fps - 1 }, (_, i) =>
        context.suspend((i + 1) / fps)
      );
      const rendering = context.startRendering();
      for (const [i, pause] of pauses.entries()) {
        await pause;
        update((i + 1) / fps);
        await context.resume();
      }
      const samples = (await rendering).getChannelData(0);
      events.abort();
      return { samples, rate };
    }, '/src/game/audio/driving-audio.ts');

    let peak = 0;
    const data = Buffer.alloc(samples.length * 2);
    samples.forEach((value, i) => {
      peak = Math.max(peak, Math.abs(value));
      const sample = Math.max(-1, Math.min(1, value));
      data.writeInt16LE(Math.round(sample * 32767), i * 2);
    });
    const header = Buffer.alloc(44);
    header.write('RIFF');
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(1, 22); // mono
    header.writeUInt32LE(rate, 24);
    header.writeUInt32LE(rate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(data.length, 40);
    const path = info.outputPath('driving-mix.wav');
    await writeFile(path, Buffer.concat([header, data]));
    await info.attach('driving-mix.wav', { path, contentType: 'audio/wav' });
    await info.attach('События микса', {
      contentType: 'text/plain',
      body: `0–20 с — музыка; 0–3 с — отсчёт; 3–11 с — старт и разгон с переключениями;
9–20 с — дождь (нарастает первую секунду); 11–13 с — занос; 13 с — удар;
14–17 с — нитро; 18 с — финиш. Пик до кодирования: ${peak}.`,
    });
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(1);
  });
