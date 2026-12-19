import { expect, test } from '@playwright/test';
import { distribution, frameReport } from '../frame-report.ts';
import { observeProduction } from './production-metrics.ts';
import { saveMetrics } from './report.ts';

const levels = [
  { quality: 'low', label: 'Низкая', scale: 0.7, targetFps: 30 },
  { quality: 'medium', label: 'Средняя', scale: 0.85, targetFps: 60 },
  { quality: 'high', label: 'Высокая', scale: 1, targetFps: null },
];
const selected = process.env.E2E_QUALITY;
if (selected && !levels.some(({ quality }) => quality === selected)) {
  throw new Error('E2E_QUALITY: low | medium | high');
}
const requiredMs = process.env.E2E_SOAK === '1' ? 600_000 : 20_000;
const budgetBytes = 20_000_000;

test.use({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });

for (const { quality, label, scale, targetFps } of levels) {
  if (selected && quality !== selected) continue;

  test(`production · ${quality} · ${requiredMs / 1000} s`, async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(requiredMs * 2 + 120_000);
    await page.addInitScript(() =>
      performance.setResourceTimingBufferSize(4096)
    );
    await page.goto('/');
    const play = page.getByRole('button', { name: 'Свободная езда' });
    await expect(play).toBeVisible();
    await expect(page.locator('script[src*="/@vite/client"]')).toHaveCount(0);
    const probe = await page.evaluateHandle(observeProduction);
    await page.getByRole('button', { name: 'Настройки' }).click();
    await page.getByLabel(label).check();
    await page.getByText('Готово').click();
    await play.click();
    await expect(page.locator('#drive-canvas')).toBeFocused({
      timeout: 60_000,
    });
    await expect(page.locator('#drive-speed')).toBeVisible();
    await probe.evaluate((p) => p.begin());
    await page.keyboard.down('ArrowUp');
    let boost = false;
    let interrupted: boolean;
    // Alternate nitro pulses at real time, returning to the road via R on stalls
    // or at the speed limit for this exercise. Keep the same scene throughout.
    for (;;) {
      await page.waitForTimeout(400);
      const state = await probe.evaluate((p) => p.status());
      interrupted = state.interrupted;
      if (
        interrupted ||
        state.activeMs >= requiredMs ||
        state.elapsedMs >= requiredMs * 2
      )
        break;
      if (state.reset) await page.keyboard.press('r');
      if (boost) await page.keyboard.up('Shift');
      else await page.keyboard.down('Shift');
      boost = !boost;
    }
    const { intervals, moving, inputToFrame, ...metrics } =
      await probe.evaluate((p) => p.finish());
    await page.keyboard.up('ArrowUp');
    if (boost) await page.keyboard.up('Shift');
    const raf = frameReport(intervals);
    const renderer = metrics.environment.renderer;
    const report = {
      project: info.project.name,
      browser: browser.version(),
      quality,
      targetFps,
      requiredMs,
      budgetBytes,
      interrupted,
      ...metrics,
      raf,
      reachedTarget: targetFps && raf.fps ? raf.fps >= targetFps : null,
      softwareRenderer: renderer
        ? /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe/i.test(
            renderer
          )
        : null,
      rafMovingAtLeast5Kmh: frameReport(moving),
      keydownToNextRaf: distribution(inputToFrame),
    };
    console.log(
      `${info.project.name}/${quality}: ${raf.fps?.toFixed(2)} FPS, p95 ${raf.p95Ms?.toFixed(1)} ms, p99 ${raf.p99Ms?.toFixed(1)} ms, ${metrics.firstMotion?.transferBytes} bytes, ${renderer}`
    );
    await saveMetrics(info, `production-${quality}`, report);
    expect(interrupted).toBe(false);
    expect(metrics.activeMs).toBeGreaterThanOrEqual(requiredMs);
    expect(metrics.peakKmh).toBeGreaterThan(20);
    expect(metrics.environment.render[0]).toBeCloseTo(1920 * scale, -1);
    expect(metrics.environment.render[1]).toBeCloseTo(1080 * scale, -1);
    for (const stage of [metrics.menu, metrics.firstMotion]) {
      expect(stage?.transferBytes).toBeGreaterThan(0);
      expect(stage?.transferBytes).toBeLessThanOrEqual(budgetBytes);
    }
  });
}
