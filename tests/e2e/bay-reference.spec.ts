/// <reference lib="dom" />
import { expect, test } from '@playwright/test';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

declare global {
  interface Window {
    bayPose: () => { speed: number; z: number };
  }
}

const hardware = process.env.E2E_BAY_GPU === '1';

test.use({
  viewport: hardware
    ? { width: 1920, height: 1080 }
    : { width: 960, height: 540 },
  launchOptions: {
    args: hardware
      ? ['--enable-gpu', '--use-angle=gl']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

test('Bay Circuit: старт, набережная и торможение в реальном времени', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    window.observeFreeDrive = (read) => (window.bayPose = read);
  });
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Заезд на время' }).click();
  await expect(page.locator('#race-message')).toHaveText('3');
  const display = await page.locator('#drive-canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const gl = canvas.getContext('webgl2')!;
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = debug
      ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    return { renderer, width: canvas.width, height: canvas.height };
  });
  if (hardware) expect(display.renderer).not.toMatch(/swiftshader|llvmpipe/i);
  const capture = async (name: string) => {
    await info.attach(name, {
      body: await page.screenshot(),
      contentType: 'image/png',
    });
  };
  await capture('01-grid');
  await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => window.bayPose().speed > 3);
  // No screenshots, clock overrides or repeated Playwright calls in this interval.
  const metrics = await page.evaluate(
    () =>
      new Promise<{ frames: number; ms: number; fps: number; kmh: number }>(
        (resolve) => {
          let frames = 0;
          requestAnimationFrame((start) => {
            function sample(now: number) {
              frames++;
              const { z, speed } = window.bayPose();
              if (z < 80) {
                requestAnimationFrame(sample);
                return;
              }
              const ms = now - start;
              resolve({
                frames,
                ms,
                fps: (frames * 1000) / ms,
                kmh: speed * 3.6,
              });
            }
            requestAnimationFrame(sample);
          });
        }
      )
  );
  await info.attach('bay-performance', {
    body: JSON.stringify({ ...display, ...metrics }),
    contentType: 'application/json',
  });
  await capture('02-waterfront');
  await page.waitForFunction(() => window.bayPose().z >= 173);
  await capture('03-approach');
  await page.waitForFunction(() => window.bayPose().z >= 203);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('ArrowDown');
  await page.waitForFunction(() => window.bayPose().z >= 218);
  await capture('04-braking');
  await page.keyboard.up('ArrowDown');
  await expect(page.locator('#race-gates')).toHaveText('2/14');
});
