import { expect, test } from '@playwright/test';
import {
  attachPair,
  measureStraight,
  prepareDrive,
  qualities,
  readDisplay,
  visualOnly,
} from './visual-run.ts';
import { saveMetrics } from './report.ts';
import { chooseCar } from './garage.ts';
import { collectRenderingErrors } from './rendering-errors.ts';

const hardware = !visualOnly || process.env.E2E_BAY_GPU === '1';
const storm = process.env.E2E_NIGHT_STORM === '1';
test.use({
  viewport: hardware
    ? { width: 1920, height: 1080 }
    : { width: 960, height: 540 },
  launchOptions: {
    args: hardware
      ? [
          '--enable-gpu',
          ...(process.platform === 'linux' ? ['--use-angle=gl'] : []),
        ]
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

for (const quality of qualities) {
  test(`Bay Circuit · четыре машины · ${storm ? 'ночная гроза' : 'солнечный дождь'} · ${quality}`, async ({
    context,
    page,
    request,
  }, info) => {
    test.setTimeout(180_000);
    const second = await context.newPage();
    const third = await context.newPage();
    const view = await context.newPage();
    const players = [page, second, third, view];
    const errors = players.map(collectRenderingErrors);
    const names = ['Ира', 'Марк', 'Лев', 'Яна'];
    const clientViewport = { width: 480, height: 270 };
    let code = '';
    for (const [index, player] of players.entries()) {
      if (player !== view) await player.setViewportSize(clientViewport);
      const cdp = await context.newCDPSession(player);
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await prepareDrive(player, quality);
      if (storm) {
        const vehicles = ['gtr', '911-gt3-rs-992', 'm3-g80', '370z'] as const;
        await chooseCar(player, vehicles[index]!);
      }
      await player.locator('#online-name').fill(names[index]!);
      if (code) await player.locator('#join-code').fill(code);
      await player.locator(code ? '#join-room' : '#create-room').click();
      await expect(player.locator('#online-room')).toBeVisible({
        timeout: 20_000,
      });
      code = await player.locator('#room-code').innerText();
    }
    await expect(view.locator('#room-players li')).toHaveCount(4);
    await view.bringToFront();
    const display = await readDisplay(view, hardware);
    const operation = storm ? 'night-storm' : 'rain';
    expect((await request.post(`/game/__e2e/${code}/${operation}`)).ok()).toBe(
      true
    );
    await view.waitForFunction(
      () => window.readRoom().environment.wetness === 1
    );
    await page.keyboard.press('e');
    await view.waitForFunction(() => window.readRoom().status === 'racing');
    await expect(view.locator('#online-position b')).toHaveText(/^[1-4]\/4$/);
    const penalty = view.locator('#race-penalty');
    await expect(penalty).toHaveText('+0.000 с');
    await view.keyboard.press('r');
    await expect(penalty).toHaveText('+3.000 с');

    // Let the rear camera see all three rivals through the spray.
    await Promise.all(
      players.slice(0, 2).map((player) => player.keyboard.down('ArrowUp'))
    );
    await page.waitForFunction(() => window.readRoom().pose.speed > 2.5);
    await third.keyboard.down('ArrowUp');
    await third.waitForFunction(() => window.readRoom().pose.speed > 1.5);
    await view.keyboard.down('ArrowUp');
    const metrics = await measureStraight(view, 'room');
    const states = await Promise.all(
      players.map((player) => player.evaluate(() => window.readRoom()))
    );
    for (const state of states) {
      expect(state.status).toBe('racing');
      expect(state.pose.speed).toBeGreaterThan(20);
      expect(state.pose.z).toBeGreaterThan(0);
      expect(state.environment.wetness).toBe(1);
      if (storm) {
        expect(state.environment.hour).toBeGreaterThanOrEqual(22);
        expect(state.environment.storm).toBe(1);
        expect(state.environment.grip).toBeCloseTo(0.65);
      }
    }
    await Promise.all([
      expect(view.locator('#course-arrow')).toBeVisible(),
      expect(view.locator('#course-distance')).toHaveText(/^\d+ м$/),
      expect(penalty).toBeVisible(),
      expect(penalty).toHaveText('+3.000 с'),
      expect(view.locator('#minimap')).toBeVisible(),
      expect(view.locator('#online-nametags span:visible')).toHaveCount(3),
    ]);
    const rain = await view.screenshot();
    await Promise.all(players.map((player) => player.keyboard.up('ArrowUp')));
    await saveMetrics(info, 'four-cars', {
      operation,
      quality,
      clientViewport,
      ...display,
      ...metrics,
    });
    await attachPair(view, info, `${operation}-${quality}`, rain);
    expect(errors.flat()).toEqual([]);
  });
}
