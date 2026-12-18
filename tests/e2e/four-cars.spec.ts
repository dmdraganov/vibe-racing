/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

test.use({
  viewport: { width: 1920, height: 1080 },
  launchOptions: { args: ['--enable-gpu', '--use-angle=gl'] },
});

test('Bay Circuit · четыре машины в солнечный дождь', async ({
  context,
  page,
  request,
}, info) => {
  test.setTimeout(120_000);
  // Keep the rear grid car at 1080p. Use small windows for the other three
  // clients sharing the same GPU. Every player drives through keyboard input.
  const players = [
    page,
    await context.newPage(),
    await context.newPage(),
    await context.newPage(),
  ];
  const view = players[3]!;
  let code = '';
  for (const [index, player] of players.entries()) {
    if (player !== view)
      await player.setViewportSize({ width: 480, height: 270 });
    const cdp = await context.newCDPSession(player);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await player.addInitScript(() => {
      window.observeRaceRoom = (read) => {
        window.readRoom = read;
      };
    });
    await player.goto('/');
    await player
      .locator('#online-name')
      .fill(['Ира', 'Марк', 'Лев', 'Яна'][index]!);
    if (code) await player.locator('#join-code').fill(code);
    await player.locator(code ? '#join-room' : '#create-room').click();
    await expect(player.locator('#online-room')).toBeVisible({
      timeout: 20000,
    });
    code = (await player.locator('#room-code').textContent())!;
  }
  await expect(view.locator('#room-players li')).toHaveCount(4);
  await view.bringToFront();
  const display = await view
    .locator('#drive-canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext('webgl2')!;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: String(
          gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
        ),
        width: canvas.width,
        height: canvas.height,
      };
    });
  expect(display.renderer).not.toMatch(/swiftshader|llvmpipe/i);
  expect((await request.post(`/game/__e2e/${code}/rain`)).ok()).toBe(true);
  await view.waitForFunction(() => window.readRoom().environment.wetness === 1);
  await page.keyboard.press('e');
  await view.waitForFunction(() => window.readRoom().status === 'racing');
  // Stagger the launches so the back row can see both cars in front.
  await Promise.all(
    players.slice(0, 2).map((player) => player.keyboard.down('ArrowUp'))
  );
  await page.waitForFunction(() => window.readRoom().pose.speed > 2.5);
  await players[2]!.keyboard.down('ArrowUp');
  await players[2]!.waitForFunction(() => window.readRoom().pose.speed > 1.5);
  await view.keyboard.down('ArrowUp');
  await view.waitForFunction(() => window.readRoom().pose.speed > 3);
  const metrics = await view.evaluate(
    () =>
      new Promise<{
        frames: number;
        ms: number;
        fps: number;
        p95: number;
        kmh: number;
        wetness: number;
      }>((resolve) => {
        requestAnimationFrame((start) => {
          let prev = start;
          const intervals: number[] = [];
          function sample(now: number) {
            intervals.push(now - prev);
            prev = now;
            const { pose, environment } = window.readRoom();
            if (pose.z < 80) {
              requestAnimationFrame(sample);
              return;
            }
            const ms = now - start;
            const frames = intervals.length;
            intervals.sort((a, b) => a - b);
            resolve({
              frames,
              ms,
              fps: (frames * 1000) / ms,
              p95: intervals[Math.ceil(0.95 * frames) - 1]!,
              kmh: pose.speed * 3.6,
              wetness: environment.wetness,
            });
          }
          requestAnimationFrame(sample);
        });
      })
  );
  const result = JSON.stringify({ ...display, ...metrics });
  await info.attach('four-cars', {
    body: result,
    contentType: 'application/json',
  });
  const path = info.outputPath('four-cars.jpg');
  await view.screenshot({ path, quality: 94 });
  await info.attach('rain', { path });
  for (const player of players) {
    const state = await player.evaluate(() => window.readRoom());
    expect(state.pose.speed).toBeGreaterThan(20);
    expect(state.environment.wetness).toBe(1);
    await player.keyboard.up('ArrowUp');
  }
});
