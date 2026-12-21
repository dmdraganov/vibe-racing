/// <reference lib="dom" />
import { expect, type Page, type TestInfo } from '@playwright/test';
import { test } from './solo.ts';
import { settings } from '@game/content';
import { createProfile, type DrivingInput } from '@game/core';
import { seedGarage } from './garage.ts';
import {
  makeCircuitReplay,
  replayTicksPerFrame,
  stationReplay,
} from './circuit-replay.ts';
import { prepareDrive, qualities, visualOnly } from './visual-run.ts';
import { abortNextReceipt } from './profile-storage.ts';
import { collectRenderingErrors } from './rendering-errors.ts';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

const lighting = process.env.E2E_LIGHTING === '1';
type Quality = (typeof qualities)[number];

declare global {
  interface Window {
    advanceGameFrame(mode?: 'intermediate' | 'redraw'): void;
  }
}

test.use({
  viewport: lighting
    ? { width: 1600, height: 900 }
    : { width: 800, height: 500 },
});

const title =
  'MX-5 проходит два круга без игрового сервера и возвращается к старту';
if (lighting) {
  for (const quality of qualities) {
    test(`${title} · ${quality}`, ({ page }, testInfo) =>
      runCircuit(page, testInfo, quality));
  }
} else {
  test(title, ({ page }, testInfo) => runCircuit(page, testInfo));
  test('удар в гонке, эвакуация и оплаченный ремонт у станции', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const advance = await installClock(page, false);
    await page.goto('/');
    const profile = createProfile('solo', settings.economy);
    profile.garage.mx5!.hp = 1;
    await seedGarage(page, profile);
    await page.locator('#time-trial').click();
    await presentDrive(page);
    await advance(31);
    await expect(page.locator('#drive-hp')).toHaveText('1');
    await page.keyboard.down('ArrowUp');
    await advance(40);
    await page.keyboard.down('ArrowRight');
    await advance(18);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowUp');
    await expect(page.locator('#results-title')).toContainText('Эвакуация');
    await expect(page.locator('#solo-reward-credits')).toHaveText('0');
    await expect(page.locator('#solo-reward-balance')).toHaveText(/2\s*200/);
    await page.locator('#continue-drive').click();
    await advance(1);
    await expect(page.locator('#drive-hp')).toHaveText('100');
    const action = page.locator('#drive-action');
    await expect(action).toBeVisible();
    await expect(action).toContainText('Машина исправна');
    await page.keyboard.down('ArrowDown');
    await advance(stationReplay.reverse);
    await page.keyboard.up('ArrowDown');
    const hp = Number(await page.locator('#drive-hp').innerText());
    expect(hp).toBeLessThan(100);
    await expect(action).toContainText('Остановитесь в жёлтой рамке');
    const price = (100 - hp) * settings.economy.repairPerHp;
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowRight');
    await advance(stationReplay.right);
    await page.keyboard.up('ArrowRight');
    await advance(stationReplay.straight);
    await page.keyboard.down('ArrowDown');
    await advance(stationReplay.brake / 2);
    await expect(action).toContainText('Снизьте скорость до 5 км/ч');
    await page.keyboard.press('e');
    await advance(stationReplay.brake / 2);
    await page.keyboard.up('ArrowDown');
    await page.keyboard.up('ArrowUp');
    await expect(page.locator('#drive-hp')).toHaveText(String(hp));
    await expect(action).toHaveText(`Ремонт за ${price} кр.`);
    await page.keyboard.press('e');
    await expect
      .poll(async () => {
        await advance(1);
        return page.locator('#drive-hp').innerText();
      })
      .toBe('100');
    await page.keyboard.press('Escape');
    await page.locator('#exit-drive').click();
    await expect(page.locator('#local-profile-balance')).toHaveText(
      (2200 - price).toLocaleString('ru')
    );
    await page.reload();
    await page.locator('#choose-car').click();
    await expect(page.locator('#garage-vehicle')).toContainText('100 HP');
  });
}

async function installClock(page: Page, continuous: boolean) {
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
    window.advanceGameFrame = (mode) => {
      if (mode !== 'redraw') ms += delta;
      const current = [...callbacks];
      callbacks.clear();
      window.skipReplayRender = mode === 'intermediate';
      try {
        for (const [, callback] of current) callback(ms);
      } finally {
        delete window.skipReplayRender;
      }
    };
  }, frameMs);

  return (frames: number) =>
    page.evaluate(
      ({ frames, continuous }) => {
        for (let frame = 0; frame < frames; frame++)
          window.advanceGameFrame(
            !continuous && frame < frames - 1 ? 'intermediate' : undefined
          );
      },
      { frames, continuous }
    );
}

async function presentDrive(page: Page) {
  // Loading now waits for a rendered frame. Drive the frozen scheduler
  // without advancing the simulation or consuming any of the countdown.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          window.advanceGameFrame('redraw');
          return document.activeElement?.id;
        }),
      { timeout: 20_000, intervals: [50, 100, 150] }
    )
    .toBe('drive-canvas');
}

async function runCircuit(page: Page, testInfo: TestInfo, quality?: Quality) {
  // The standalone lighting reference still renders every frame. For the
  // screenshot suite render consecutive frames around each capture instead.
  const continuous = lighting && !visualOnly;
  test.setTimeout(continuous ? 1_800_000 : 240_000);
  const suffix = quality ? `-${quality}` : '';
  const renderingErrors = collectRenderingErrors(page);
  const replay = await makeCircuitReplay();
  const advance = await installClock(page, continuous);
  const runReplay = (inputs: DrivingInput[]) => {
    const batch = { inputs, continuous, draws: lighting ? 3 : 1 };
    return page.evaluate(({ inputs, continuous, draws }) => {
      const changeKey = (code: string, down: boolean) => {
        window.dispatchEvent(
          new KeyboardEvent(down ? 'keydown' : 'keyup', { code })
        );
      };
      let throttle = false;
      let brake = false;
      let steering = 0;
      for (const [index, input] of inputs.entries()) {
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
        const intermediate = !continuous && index < inputs.length - draws;
        window.advanceGameFrame(intermediate ? 'intermediate' : undefined);
      }
      if (throttle) changeKey('ArrowUp', false);
      if (brake) changeKey('ArrowDown', false);
      if (steering)
        changeKey(steering === 1 ? 'ArrowRight' : 'ArrowLeft', false);
    }, batch);
  };

  if (quality) await prepareDrive(page, quality);
  else await page.goto('/');
  await page.getByRole('button', { name: 'Заезд на время' }).click();
  await presentDrive(page);
  await expect(page.locator('#drive-canvas')).toHaveAttribute(
    'aria-label',
    'Bay Circuit'
  );
  const clock = page.locator('#race-time');
  const message = page.locator('#race-message');
  const pause = page.getByRole('dialog', { name: 'Пауза' });
  const speed = page.locator('#drive-speed');
  await advance(1);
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
    const path = testInfo.outputPath(`${name}${suffix}.jpg`);
    await page.screenshot({ path, quality: 94 });
    await testInfo.attach(`${name}${suffix}`, { path });
  };
  if (!lighting) await abortNextReceipt(page);
  for (let index = 0; index < replay.frames.length; index += batchSize) {
    const sample = views.find((view) => view.index === index);
    if (sample)
      await page.evaluate((value) => {
        window.previewLight = value;
      }, sample);
    const batch = replay.frames.slice(index, index + batchSize);
    if (lighting && index === 0) {
      await runReplay(batch.slice(0, 70));
      const startViews: (Omit<
        NonNullable<Window['previewLight']>,
        'particles'
      > & { name: string })[] = [
        { name: 'day', hour: 12, wetness: 0 },
        { name: 'sunset', hour: 17.4, wetness: 0 },
        { name: 'night', hour: 23, wetness: 0 },
        { name: 'rain', hour: 14, wetness: 1 },
      ];
      for (const profile of settings.environment.weather) {
        if (profile.id === 'clear' || profile.id === 'sun-rain') continue;
        const view = { ...profile, name: profile.id, hour: 14 };
        startViews.push(view);
        if (profile.storm)
          startViews.push({ ...view, name: 'lightning', lightning: 1 });
      }
      for (const view of startViews) {
        await page.evaluate((light) => {
          window.previewLight = { ...light, particles: true };
          window.advanceGameFrame('redraw');
          window.advanceGameFrame('redraw');
        }, view);
        await capture(`start-${view.name}`);
      }
      await runReplay(batch.slice(70));
    } else await runReplay(batch);
    if (sample) {
      await capture(sample.name);
      if (index === 500) {
        await page.evaluate(() => {
          window.previewLight!.particles = false;
          window.advanceGameFrame('redraw');
        });
        await capture('wet-road');
      }
    }
    if (index === 100) {
      await expect(page.locator('#course-distance')).toContainText('м');
      if (!lighting) continue;
      const path = testInfo.outputPath(`bay-circuit${suffix}.png`);
      await page.screenshot({ path });
      await testInfo.attach(`Bay Circuit · набережная${suffix}`, {
        path,
      });
    }
  }
  const results = page.getByRole('dialog', { name: 'Финиш' });
  await expect(results).toBeVisible();
  await expect(page.locator('#results-car')).toHaveText('Mazda MX-5 ND');
  await expect(page.locator('#results-laps')).toHaveText('2/2');
  await expect(page.locator('#results-penalty')).toHaveText('+00:03.000');
  if (!lighting) {
    await expect(page.locator('#retry-solo-save')).toBeVisible();
    await page.locator('#retry-solo-save').click();
  }
  await expect(page.locator('#solo-reward-credits')).toHaveText(/\+1\s*400/);
  await expect(page.locator('#solo-reward-balance')).toHaveText(/4\s*400/);
  await expect(page.locator('#solo-reward-record')).toBeVisible();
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
  if (!lighting) {
    const record = await page.locator('#results-total').innerText();
    await page.reload();
    await expect(page.locator('#local-profile-balance')).toHaveText(/4\s*400/);
    await expect(page.locator('#local-profile-record')).toHaveText(record);
  }
}
