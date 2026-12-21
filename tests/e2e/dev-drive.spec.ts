import { expect, test } from '@playwright/test';
import type { Environment } from '@game/core';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

declare global {
  interface Window {
    readSoloEnvironment: () => Environment;
  }
}

test.use({ viewport: { width: 800, height: 500 } });

test.beforeEach(async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.addInitScript(() => {
    window.observeFreeDrive = (_readPose, readEnvironment) => {
      window.readSoloEnvironment = readEnvironment;
    };
  });
});

test('ночная гроза открывает свободную езду и фиксирует время', async ({
  page,
}) => {
  await page.goto('/?drive-time=22:00&drive-weather=storm&drive-mode=fixed');
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 20_000 });
  await page.waitForFunction(() => window.readSoloEnvironment().thunder > 0);
  const environment = await page.evaluate(() => window.readSoloEnvironment());
  expect(environment).toMatchObject({
    hour: 22,
    grip: 0.65,
    downpour: 1,
    storm: 1,
  });
  await expect(page.locator('#world-clock')).toHaveText('22:00');
});

test('динамический режим продолжает время с заданной погоды', async ({
  page,
}) => {
  await page.goto(
    '/?drive-time=03:30&drive-weather=heavy-rain&drive-mode=dynamic'
  );
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 20_000 });
  await page.waitForFunction(() => window.readSoloEnvironment().hour > 3.52);
  const environment = await page.evaluate(() => window.readSoloEnvironment());
  expect(environment).toMatchObject({ grip: 0.72, downpour: 1, storm: 0 });
});
