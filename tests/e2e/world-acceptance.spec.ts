/// <reference lib="dom" />
import { content, type Position } from '@game/content';
import { buildRoadWorld, createRoadRoute } from '@game/core';
import { expect, test } from '@playwright/test';
import type {} from '../../apps/client/src/scenes/drive-observer.ts';

const world = buildRoadWorld(
  content.worlds['afterlight-bay'],
  content.circuits['bay-circuit']
);
const [entry, exit] = world.junctionStations as [number, number];
const [[junctionX, , entryZ], [, , exitZ]] = world.junctions as [
  Position,
  Position,
];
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
  ...world.linkRoad,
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
      maxFrameMs: number;
      framesOver100Ms: number;
      frameCount: number;
      height: number;
      maxHeight: number;
      speed: number;
    };
  }
}

test.use({
  viewport: { width: 900, height: 560 },
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});
test('Afterlight Bay: из арки через пять районов и обратно без смены сцены', async ({
  page,
}, info) => {
  test.setTimeout(1_200_000);
  const junctions = [
    stationAt(junctionX + radius, entryZ),
    stationAt(junctionX + radius, exitZ),
  ];
  await page.addInitScript(
    ({ samples, junctions }) => {
      window.observeFreeDrive = (read) => {
        const stats = (window.worldRun = {
          station: 0,
          error: 0,
          maxFrameMs: 0,
          framesOver100Ms: 0,
          frameCount: 0,
          height: 0,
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
            const delta = now - lastFrame;
            stats.frameCount++;
            stats.maxFrameMs = Math.max(stats.maxFrameMs, delta);
            if (delta > 100) stats.framesOver100Ms++;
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
          stats.height = pose.y;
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
    { samples, junctions }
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
  const points = [
    { name: '01-coast', station: stationAt(-320, 107) },
    { name: '02-before-braking', station: stationAt(-320, 215) },
    { name: '03-center', station: stationAt(348, 180) },
    { name: '04-outskirts', station: stationAt(585, entryZ) },
    { name: '05-mountains', station: stationAt(1060, 1270) },
    { name: '06-overpass', station: stationAt(947, entryZ, 8) },
    { name: '07-port', station: stationAt(160, -350) },
  ];
  try {
    for (const point of points.sort((a, b) => a.station - b.station)) {
      await page.waitForFunction(
        (station) => window.worldRun?.station >= station,
        point.station,
        { timeout: 660_000 }
      );
      await info.attach(point.name, {
        body: await page.screenshot({
          style: '#minimap { visibility: hidden }',
        }),
        contentType: 'image/png',
      });
    }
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
      await info.attach('world-run', {
        body: JSON.stringify(
          (await page.evaluate(() => window.worldRun)) ?? {},
          null,
          2
        ),
        contentType: 'application/json',
      });
    }
  }
});
