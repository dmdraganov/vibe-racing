/// <reference lib="dom" />
import { expect, type Page, type TestInfo } from '@playwright/test';
import { frameReport } from '../frame-report.ts';
import type { RoomObservation } from '../../apps/client/src/scenes/drive-observer.ts';

const presets = ['low', 'medium', 'high'] as const;
type Quality = (typeof presets)[number];
const selected = process.env.E2E_QUALITY;
export const qualities = presets.filter((q) => !selected || q === selected);
if (!qualities.length) throw new Error('E2E_QUALITY: low, medium, high');
export const visualOnly = process.env.E2E_VISUAL === '1';

declare global {
  interface Window {
    readRoom: () => RoomObservation;
    bayPose: () => { speed: number; z: number };
  }
}

export async function prepareDrive(page: Page, quality: Quality) {
  await page.addInitScript((quality) => {
    localStorage.setItem('afterlight.preferences', JSON.stringify({ quality }));
    window.observeRaceRoom = (read) => (window.readRoom = read);
    window.observeFreeDrive = (read) => (window.bayPose = read);
  }, quality);
  await page.goto('/');
  await expect(page.locator('[name="quality"]:checked')).toHaveValue(quality);
}

export async function readDisplay(page: Page, hardware: boolean) {
  const browser = page.context().browser();
  const display = await page
    .locator('#drive-canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const gl = canvas.getContext('webgl2');
      if (!gl) throw new Error('WebGL2 unavailable');
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: String(
          gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
        ),
        width: canvas.width,
        height: canvas.height,
        viewport: { width: innerWidth, height: innerHeight },
        devicePixelRatio,
        userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency,
      };
    });
  if (hardware) {
    expect(display.renderer).not.toMatch(
      /swiftshader|llvmpipe|softpipe|software|basic render|lavapipe/i
    );
  }
  return {
    ...display,
    browser: browser?.browserType().name(),
    version: browser?.version(),
    platform: process.platform,
    arch: process.arch,
    performanceEligible: hardware && !visualOnly,
  };
}

// Keep the entire sampling window inside the page, including both boundaries.
export async function measureStraight(page: Page, mode: 'solo' | 'room') {
  const sample = await page.evaluate((mode) => {
    function state() {
      const room = mode === 'room' ? window.readRoom() : undefined;
      const { speed, z } = room?.pose ?? window.bayPose();
      return {
        speed,
        z,
        clock: document.getElementById('world-clock')?.textContent,
        environment: room?.environment,
        tick: room?.tick,
      };
    }
    type Snapshot = ReturnType<typeof state>;
    return new Promise<{
      start: Snapshot;
      end: Snapshot;
      intervals: number[];
    }>((resolve) => {
      const intervals: number[] = [];
      let start: Snapshot | undefined;
      let last = 0;
      function frame(now: number) {
        const pose =
          mode === 'room' ? window.readRoom().pose : window.bayPose();
        if (start) {
          intervals.push(now - last);
          if (pose.z >= 80) {
            resolve({ start, end: state(), intervals });
            return;
          }
        } else if (pose.speed > 3) {
          start = state();
        }
        last = now;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }, mode);
  const { start, end, intervals } = sample;
  expect(end.z - start.z).toBeGreaterThan(200);
  expect(end.speed).toBeGreaterThan(20);
  const report = frameReport(intervals);
  expect(report.count).toBeGreaterThan(0);
  return {
    start,
    end,
    kmh: end.speed * 3.6,
    wetness: end.environment?.wetness,
    frames: report.count,
    ms: report.durationMs,
    fps: report.fps,
    p95: report.p95Ms,
    p99: report.p99Ms,
    maxFrameMs: report.maxMs,
    framesOver50ms: report.over50Ms,
  };
}

export async function attachPair(
  page: Page,
  info: TestInfo,
  name: string,
  png: Buffer
) {
  const contentType = 'image/png';
  await info.attach(name, { body: png, contentType });
  // Convert the captured pixels after driving, so both versions show one instant.
  const gray = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.filter = 'grayscale(100%)';
    ctx.drawImage(image, 0, 0);
    return canvas.toDataURL().split(',')[1]!;
  }, png.toString('base64'));
  await info.attach(`${name}-grayscale`, {
    body: Buffer.from(gray, 'base64'),
    contentType,
  });
}
