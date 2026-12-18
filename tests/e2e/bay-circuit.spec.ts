/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import { settings } from '@game/content';
import type { DrivingInput } from '@game/core';
import { makeCircuitReplay, replayTicksPerFrame } from './circuit-replay.ts';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

const lighting = process.env.E2E_LIGHTING === '1';

declare global {
  interface Window {
    advanceGameFrame(redraw?: boolean): void;
  }
}

test.use({
  viewport: lighting
    ? { width: 1600, height: 900 }
    : { width: 800, height: 500 },
});

test('MX-5 проходит два круга без лобби и возвращается к старту', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const renderingErrors: string[] = [];
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      /Unable to compile effect|SHADER ERROR/.test(message.text())
    ) {
      renderingErrors.push(message.text().slice(0, 200));
    }
  });
  const replay = await makeCircuitReplay();
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  const frameMs = (1000 * replayTicksPerFrame) / settings.physics.tickRate;
  // Drive the browser's real render loop with a deterministic clock.
  await page.addInitScript((delta) => {
    window.weatherRandom = () => 0;
    let ms = Math.ceil(performance.now());
    let id = 0;
    const callbacks = new Map<number, FrameRequestCallback>();
    performance.now = () => ms;
    window.requestAnimationFrame = (callback) => {
      callbacks.set(++id, callback);
      return id;
    };
    window.cancelAnimationFrame = (handle) => void callbacks.delete(handle);
    window.advanceGameFrame = (redraw = false) => {
      if (!redraw) ms += delta;
      const current = [...callbacks];
      callbacks.clear();
      for (const [, callback] of current) callback(ms);
    };
  }, frameMs);

  const advance = (frames: number) =>
    page.evaluate((count) => {
      for (let frame = 0; frame < count; frame++) window.advanceGameFrame();
    }, frames);
  const runReplay = (frames: DrivingInput[]) =>
    page.evaluate((inputs) => {
      const changeKey = (code: string, down: boolean) => {
        window.dispatchEvent(
          new KeyboardEvent(down ? 'keydown' : 'keyup', { code })
        );
      };
      let throttle = false;
      let brake = false;
      let steering = 0;
      for (const input of inputs) {
        if (input.throttle !== throttle)
          changeKey('ArrowUp', (throttle = input.throttle));
        if (input.brake !== brake)
          changeKey('ArrowDown', (brake = input.brake));
        if (input.steering !== steering) {
          if (steering)
            changeKey(steering === 1 ? 'ArrowRight' : 'ArrowLeft', false);
          steering = input.steering;
          if (steering)
            changeKey(steering === 1 ? 'ArrowRight' : 'ArrowLeft', true);
        }
        window.advanceGameFrame();
      }
      if (throttle) changeKey('ArrowUp', false);
      if (brake) changeKey('ArrowDown', false);
      if (steering)
        changeKey(steering === 1 ? 'ArrowRight' : 'ArrowLeft', false);
    }, frames);

  await page.goto('/');
  await expect(page.locator('#lobby-status')).toContainText('Лобби недоступно');
  await page.getByRole('button', { name: 'Заезд на время' }).click();
  await expect(page.locator('canvas[aria-label="Bay Circuit"]')).toBeFocused();
  const clock = page.locator('#race-time');
  const message = page.locator('#race-message');
  const pause = page.getByRole('dialog', { name: 'Пауза' });
  const speed = page.locator('#drive-speed');
  await advance(2);
  await expect(message).toHaveText('3');
  await page.keyboard.down('ArrowUp');
  await advance(8);
  await expect(speed).toHaveText('0');
  await page.keyboard.press('r');
  await expect(page.locator('#race-penalty')).toHaveText('+0.000 с');
  await page.keyboard.press('Escape');
  await expect(pause).toBeVisible();
  const worldTime = await page.locator('#world-clock').textContent();
  await advance(40);
  await expect(page.locator('#world-clock')).toHaveText(worldTime!);
  await expect(message).toHaveText('3');
  await page.keyboard.press('Escape');
  await page.keyboard.up('ArrowUp');
  await advance(21);
  await expect(message).toHaveText('Старт!');
  await expect(clock).toHaveText('00:00.000');

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(pause).toBeVisible();
  await advance(20);
  await expect(clock).toHaveText('00:00.000');
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');

  // Each chunk yields to the browser between batches of WebGL commands.
  const batchSize = 100;
  // Only the presentation is overridden; the replay retains the original grip.
  const views = lighting
    ? [
        {
          index: 100,
          name: 'sunset',
          hour: 17.75,
          wetness: 0,
          particles: true,
        },
        {
          index: 500,
          name: 'city-rain',
          hour: 13,
          wetness: 1,
          particles: true,
        },
        {
          index: 800,
          name: 'port-night',
          hour: 23,
          wetness: 0,
          particles: true,
        },
      ]
    : [];
  const capture = async (name: string) => {
    const path = testInfo.outputPath(`${name}.jpg`);
    await page.screenshot({ path, quality: 94 });
    await testInfo.attach(name, { path });
  };
  for (let index = 0; index < replay.frames.length; index += batchSize) {
    const sample = views.find((view) => view.index === index);
    if (sample)
      await page.evaluate((value) => {
        window.previewLight = value;
      }, sample);
    const batch = replay.frames.slice(index, index + batchSize);
    if (lighting && index === 0) {
      await runReplay(batch.slice(0, 70));
      for (const [name, hour, wetness] of [
        ['day', 12, 0],
        ['sunset', 17.4, 0],
        ['night', 23, 0],
        ['rain', 14, 1],
      ] as const) {
        await page.evaluate(
          ({ hour, wetness }) => {
            window.previewLight = { hour, wetness, particles: true };
            window.advanceGameFrame(true);
            window.advanceGameFrame(true);
          },
          { hour, wetness }
        );
        await capture(`start-${name}`);
      }
      await runReplay(batch.slice(70));
    } else await runReplay(batch);
    if (sample) {
      await capture(sample.name);
      if (index === 500) {
        await page.evaluate(() => {
          window.previewLight!.particles = false;
          window.advanceGameFrame(true);
        });
        await capture('wet-road');
      }
    }
    if (index === 100) {
      await expect(page.locator('#course-distance')).toContainText('м');
      const path = testInfo.outputPath('bay-circuit.png');
      await page.screenshot({ path });
      await testInfo.attach('Bay Circuit · набережная', {
        path,
      });
    }
  }
  const results = page.getByRole('dialog', { name: 'Финиш' });
  await expect(results).toBeVisible();
  await expect(page.locator('#results-car')).toHaveText('Mazda MX-5 NA');
  await expect(page.locator('#results-laps')).toHaveText('2/2');
  await expect(page.locator('#results-penalty')).toHaveText('+00:03.000');
  const ms = (value: string | null) => {
    const [minutes, seconds] = value!.split(':').map(Number);
    return Math.round((minutes! * 60 + seconds!) * 1000);
  };
  expect(ms(await page.locator('#results-time').textContent())).toBe(
    Math.round(replay.result.elapsedSeconds * 1000)
  );
  expect(ms(await page.locator('#results-total').textContent())).toBe(
    ms(await page.locator('#results-time').textContent()) + 3000
  );
  await results.getByRole('button', { name: 'Продолжить езду' }).click();
  await advance(1);
  await expect(results).toBeHidden();
  await expect(
    page.getByRole('button', { name: 'Начать заезд' })
  ).toBeVisible();
  await expect(speed).toHaveText('0');
  await page.keyboard.press('e');
  await advance(1);
  await expect(page.locator('#race-lap')).toHaveText('1/2');
  await expect(page.locator('#race-gates')).toHaveText('0/14');
  await expect(page.locator('#race-penalty')).toHaveText('+0.000 с');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Отказаться от заезда' }).click();
  await advance(1);
  expect(renderingErrors).toEqual([]);
  await expect(
    page.getByRole('button', { name: 'Начать заезд' })
  ).toBeVisible();
});
