/// <reference lib="dom" />
import { content, type Position } from '@game/content';
import { buildRoadWorld, createRoadRoute } from '@game/core';
import { expect, test } from '@playwright/test';
import { frameReport } from '../frame-report.ts';
import { qualities, readDisplay } from './visual-run.ts';
import { saveMetrics } from './report.ts';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

const world = buildRoadWorld(
  content.worlds['afterlight-bay'],
  content.circuits['bay-circuit']
);
const outer = world.roads.find(({ id }) => id === 'outer')!;
const [junctionX, , entryZ] = world.graph.nodes['north-junction']!;
const [, , exitZ] = world.graph.nodes['south-junction']!;
const cuts = content.worlds['afterlight-bay'].circuit;
const entry = cuts.find(({ id }) => id === 'north-junction')!.distance;
const exit = cuts.find(({ id }) => id === 'south-junction')!.distance;
const radius = 6;
const quarter = (centerZ: number, startAngle: number): Position[] =>
  Array.from({ length: 10 }, (_, index) => {
    const angle = startAngle + (index * Math.PI) / 18;
    return [
      junctionX + radius * (1 + Math.cos(angle)),
      0,
      centerZ + radius * Math.sin(angle),
    ];
  });
const road = [
  ...world.route.slice(world.route.length - 9, world.route.length).slice(0, -1),
  ...world.route.slice(0, entry - 25),
  ...quarter(entryZ + radius, Math.PI),
  ...outer.road,
  ...quarter(exitZ - radius, Math.PI / 2),
  ...world.route.slice(exit + 25, world.route.length - 9),
];
const driveRoute = createRoadRoute(road, false);
const tail = Math.floor(driveRoute.length);
const samples = Array.from({ length: tail + 1 }, (_, index) =>
  driveRoute.at(index)
);

function stationAt(x: number, z: number, y = 0) {
  let station = 0;
  let best = Infinity;
  for (const [
    index,
    {
      position: [px, py, pz],
    },
  ] of samples.entries()) {
    const distance = Math.hypot(x - px, y - py, z - pz);
    if (distance >= best) continue;
    station = index;
    best = distance;
  }
  return station;
}

declare global {
  interface Window {
    worldRun: {
      station: number;
      error: number;
      intervals: number[];
      elevationMeters: number;
      maxHeight: number;
      speed: number;
    };
  }
}

const hardware = process.env.E2E_BAY_GPU === '1';
const quality = qualities.length === 1 ? qualities[0]! : 'medium';
const measure = process.env.E2E_WORLD_FPS === '1';
const lighting = process.env.E2E_WORLD_LIGHTING === '1';
test.use({
  viewport: hardware
    ? { width: 1920, height: 1080 }
    : { width: 900, height: 560 },
});
test(`Afterlight Bay: из арки через пять районов и обратно без смены сцены · ${quality}`, async ({
  page,
}, info) => {
  test.setTimeout(1_200_000);
  const junctions = [
    stationAt(junctionX + radius, entryZ),
    stationAt(junctionX + radius, exitZ),
  ];
  await page.addInitScript(
    ({ samples, junctions, quality }) => {
      localStorage.setItem(
        'afterlight.preferences',
        JSON.stringify({ quality })
      );
      window.observeFreeDrive = (read) => {
        const stats = (window.worldRun = {
          station: 0,
          error: 0,
          intervals: new Array<number>(),
          elevationMeters: 0,
          maxHeight: 0,
          speed: 0,
        });
        const held = new Set<string>();
        const sample = (index: number) =>
          samples[Math.max(0, Math.min(samples.length - 1, index))]!;
        const angle = (radians: number) =>
          Math.atan2(Math.sin(radians), Math.cos(radians));
        let lastFrame: number | undefined;
        let lastControl = -Infinity;
        function key(code: string, down: boolean) {
          if (held.has(code) === down) return;
          if (down) held.add(code);
          else held.delete(code);
          window.dispatchEvent(
            new KeyboardEvent(down ? 'keydown' : 'keyup', { code })
          );
        }
        function follow(now: number) {
          const pose = read();
          if (lastFrame !== undefined) {
            stats.intervals.push(now - lastFrame);
          }
          lastFrame = now;
          requestAnimationFrame(follow);
          if (now - lastControl < 45) return;
          lastControl = now;
          let closest = stats.station;
          let best = Infinity;
          for (
            let i = Math.max(0, stats.station - 6);
            i <= Math.min(samples.length - 1, stats.station + 16);
            i++
          ) {
            const {
              position: [x, y, z],
            } = sample(i);
            const error = Math.hypot(pose.x - x, pose.y - y, pose.z - z);
            if (error >= best) continue;
            closest = i;
            best = error;
          }
          stats.station = closest;
          stats.error = best;
          stats.elevationMeters = pose.y;
          stats.maxHeight = Math.max(stats.maxHeight, pose.y);
          stats.speed = pose.speed;
          const remaining = samples.length - 1 - closest;
          const distanceToJunction = Math.min(
            ...junctions.map((at) => Math.abs(at - closest))
          );
          const turning = Math.abs(
            angle(sample(closest + 29).rotation - sample(closest).rotation)
          );
          const limit = Math.min(
            Math.sqrt(36 + 10 * Math.max(0, distanceToJunction - 28)),
            Math.sqrt(10 * Math.max(0, remaining - 2)),
            turning > 0.19 ? 17 : 35
          );
          const lookahead = Math.max(
            distanceToJunction < 26 ? 2 : 5,
            pose.speed * 0.55
          );
          const {
            position: [tx, , tz],
          } = sample(closest + Math.round(lookahead));
          const error = angle(Math.atan2(tx - pose.x, tz - pose.z) - pose.yaw);
          key('ArrowUp', pose.speed < limit);
          key('ArrowDown', pose.speed > limit + 1);
          key('ArrowRight', limit > 0 && error > 0.045);
          key('ArrowLeft', limit > 0 && error < -0.045);
        }
        requestAnimationFrame(follow);
      };
    },
    { samples, junctions, quality }
  );
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (request) => request.abort()
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Свободная езда', exact: true })
    .click();
  const canvas = page.locator('#drive-canvas');
  await expect(canvas).toBeFocused();
  const original = await canvas.elementHandle();
  const display = await readDisplay(page, hardware);
  expect(display.width).toBeGreaterThan(0);
  expect(display.height).toBeGreaterThan(0);
  const points = [
    { name: '01-coast', station: stationAt(-320, 107) },
    { name: '02-before-braking', station: stationAt(-320, 215) },
    { name: '03-center', station: stationAt(348, 180) },
    { name: '04-outskirts', station: stationAt(585, entryZ) },
    { name: '05-mountains', station: stationAt(1060, 1270) },
    { name: '06-overpass', station: stationAt(947, entryZ, 8) },
    { name: '07-port', station: stationAt(160, -350) },
  ];
  const segments: Record<string, ReturnType<typeof frameReport>> = {};
  let first = 0;
  try {
    for (const point of points.sort((a, b) => a.station - b.station)) {
      // Only override the presentation. Drive and weather physics still use
      // the session clock and the same route as the ordinary world check.
      if (lighting) {
        await page.evaluate((name) => {
          window.previewLight = {
            hour: name === '07-port' ? 23 : 12,
            wetness: name === '03-center' ? 1 : 0,
            particles: true,
          };
        }, point.name);
      }
      await page.waitForFunction(
        (station) => window.worldRun?.station >= station,
        point.station,
        { timeout: 660_000 }
      );
      if (measure) {
        const intervals = await page.evaluate(
          (from) => window.worldRun.intervals.slice(from),
          first
        );
        segments[point.name] = frameReport(intervals);
        first += intervals.length;
      } else {
        await info.attach(point.name, {
          body: await page.screenshot({
            style: '#minimap { visibility: hidden }',
          }),
          contentType: 'image/png',
        });
      }
    }
    if (lighting) await page.evaluate(() => delete window.previewLight);
    await page.waitForFunction(
      () =>
        window.worldRun.station >= 0 &&
        document.querySelector('#start-race:not([hidden])') &&
        window.worldRun.speed < 3,
      undefined,
      { timeout: 120_000 }
    );
    expect(
      await canvas.evaluate((current, initial) => current === initial, original)
    ).toBe(true);
    expect(await page.evaluate(() => window.worldRun.station)).toBeGreaterThan(
      tail - 8
    );
    expect(await page.evaluate(() => window.worldRun.maxHeight)).toBeCloseTo(8);
  } finally {
    if (!page.isClosed()) {
      const { intervals, ...state } = await page.evaluate(
        () => window.worldRun
      );
      if (first) segments.finish = frameReport(intervals.slice(first));
      await saveMetrics(info, 'world-run', {
        ...display,
        performanceEligible: display.performanceEligible && measure,
        lighting: lighting
          ? 'day, 03-center rain, 07-port night (visual overrides)'
          : 'session clock',
        quality,
        ...state,
        segments,
        frames: frameReport(intervals),
      });
    }
  }
});
