import { expect, test } from '@playwright/test';
import {
  attachPair,
  measureStraight,
  prepareDrive,
  qualities,
  readDisplay,
} from './visual-run.ts';
import { saveMetrics } from './report.ts';

const hardware = process.env.E2E_BAY_GPU === '1';
test.use({
  viewport: hardware
    ? { width: 1920, height: 1080 }
    : { width: 960, height: 540 },
});

for (const quality of qualities) {
  test(`Bay Circuit: старт, набережная и торможение в реальном времени · ${quality}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    await page.route(
      (url) => url.pathname.startsWith('/game/'),
      (route) => route.abort()
    );
    await prepareDrive(page, quality);
    await page.getByRole('button', { name: 'Заезд на время' }).click();
    await expect(page.locator('#race-message')).toHaveText('3');
    const display = await readDisplay(page, hardware);
    const grid = await page.screenshot();
    await page.keyboard.down('ArrowUp');
    const metrics = await measureStraight(page, 'solo');
    const waterfront = await page.screenshot();
    await page.waitForFunction(() => window.bayPose().z >= 173);
    const approach = await page.screenshot();
    await page.waitForFunction(() => window.bayPose().z >= 203);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowDown');
    await page.waitForFunction(() => window.bayPose().z >= 218);
    const braking = await page.screenshot();
    await page.keyboard.up('ArrowDown');
    await expect(page.locator('#race-gates')).toHaveText('2/14');
    await saveMetrics(info, 'bay-performance', {
      quality,
      ...display,
      ...metrics,
    });
    for (const [name, png] of Object.entries({
      '01-grid': grid,
      '02-waterfront': waterfront,
      '03-approach': approach,
      '04-braking': braking,
    })) {
      await attachPair(page, info, `${name}-${quality}`, png);
    }
  });
}
