/// <reference lib="dom" />
import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { content } from '@game/content';
import { buildRoadWorld } from '@game/core';
import type { RoomObservation } from '../../apps/client/src/scenes/drive-observer.ts';

const { route } = buildRoadWorld(
  content.worlds['afterlight-bay'],
  content.circuits['bay-circuit']
);
const stations = Math.round(route.length);
const samples = Array.from({ length: stations }, (_, i) =>
  route.at((i * route.length) / stations)
);

declare global {
  interface Window {
    roomProbe: () => Promise<number>;
    readRoom: () => RoomObservation;
    driveCircuit: (startAfterMs?: number) => void;
  }
}

async function setUpPage(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  // Keep each page focused as it would be on a player's own device.
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.addInitScript(
    ({ samples }) => {
      window.observeRaceRoom = (read, ping) => {
        window.readRoom = read;
        window.roomProbe = ping;
        window.driveCircuit = (startAfterMs = 0) => {
          let station = -8;
          let previousTime = -Infinity;
          const departure = performance.now() + startAfterMs;
          const held = new Set<string>();
          const angle = (radians: number) =>
            Math.atan2(Math.sin(radians), Math.cos(radians));
          const sample = (i: number) =>
            samples[((i % samples.length) + samples.length) % samples.length]!;
          function key(code: string, down: boolean) {
            if (held.has(code) === down) return;
            if (down) held.add(code);
            else held.delete(code);
            window.dispatchEvent(
              new KeyboardEvent(down ? 'keydown' : 'keyup', { code })
            );
          }
          function follow(now: number) {
            const { status, pose } = read();
            if (status !== 'racing') {
              for (const code of held) key(code, false);
              return;
            }
            requestAnimationFrame(follow);
            if (now < departure || now - previousTime < 45) return;
            previousTime = now;
            let distance = Infinity;
            let closest = station;
            for (let i = station - 8; i <= station + 16; i++) {
              const {
                position: [x, , z],
              } = sample(i);
              const error = (x - pose.x) ** 2 + (z - pose.z) ** 2;
              if (error < distance) {
                distance = error;
                closest = i;
              }
            }
            station = closest;
            const target = sample(
              station + Math.round(Math.max(5, pose.speed * 0.53))
            );
            const [x, , z] = target.position;
            const error = angle(Math.atan2(x - pose.x, z - pose.z) - pose.yaw);
            const turn = Math.abs(
              angle(sample(station + 26).rotation - sample(station).rotation)
            );
            const limit = turn > 0.19 ? 17 : 30;
            key('ArrowUp', pose.speed < limit);
            key('ArrowDown', pose.speed > limit + 1);
            key('ArrowRight', error > 0.04);
            key('ArrowLeft', error < -0.04);
          }
          requestAnimationFrame(follow);
        };
      };
    },
    { samples }
  );
}

async function routeRoomTraffic(page: Page) {
  let delay = 0;
  let drop: (() => Promise<void>) | undefined;
  await page.routeWebSocket(
    (url) =>
      url.pathname.startsWith('/game/') && url.searchParams.has('sessionId'),
    (browser) => {
      const server = browser.connectToServer();
      const pending = new Set<ReturnType<typeof setTimeout>>();
      const stop = () => {
        for (const timer of pending) clearTimeout(timer);
        pending.clear();
      };
      function forward(to: WebSocketRoute, data: string | Buffer) {
        if (!delay) {
          to.send(data);
          return;
        }
        const timer = setTimeout(() => {
          pending.delete(timer);
          to.send(data);
        }, delay);
        pending.add(timer);
      }
      browser.onMessage((data) => forward(server, data));
      server.onMessage((data) => forward(browser, data));
      browser.onClose((code, reason) => {
        stop();
        return server.close({ code, reason });
      });
      server.onClose((code, reason) => {
        stop();
        return browser.close({ code, reason });
      });
      drop = async () => {
        stop();
        await server.close();
        await browser.close();
      };
    }
  );
  return {
    setDelay(ms: number) {
      delay = ms;
    },
    async disconnect() {
      if (!drop) throw new Error('No race socket to disconnect');
      await drop();
    },
  };
}

async function prepare(page: Page, name: string) {
  await setUpPage(page);
  const network = await routeRoomTraffic(page);
  await page.goto('/');
  const roster = page.getByRole('list', { name: 'Игроки' });
  const results = page.getByRole('dialog', { name: 'Результаты заезда' });
  return {
    page,
    name,
    network,
    roster,
    results,
    rows: results.locator('tbody tr'),
    hud: page.locator('#race-hud'),
    message: page.locator('#race-message'),
    start: page.getByRole('button', { name: 'Начать заезд' }),
    async enter(code?: string) {
      await page.getByLabel('Имя игрока').fill(name);
      if (code) await page.getByLabel('Код комнаты').fill(code);
      await page
        .getByRole('button', {
          name: code ? 'Войти' : 'Создать комнату',
          exact: true,
        })
        .click();
      await expect(roster).toBeVisible({ timeout: 15_000 });
      return (await page.locator('#room-code').textContent())!;
    },
    async leave() {
      await page.locator('#pause-drive').click();
      await page.getByRole('button', { name: 'Главное меню' }).click();
    },
    async observe() {
      return page.evaluate(() => window.readRoom());
    },
    async drive(wait = 0) {
      await page.evaluate((ms) => window.driveCircuit(ms), wait);
    },
    async rtt() {
      return page.evaluate(async () => {
        const samples = [];
        for (let i = 0; i < 3; i++) samples.push(await window.roomProbe());
        return samples.sort((a, b) => a - b)[1]!;
      });
    },
  };
}

type Player = Awaited<ReturnType<typeof prepare>>;

const cases = [
  { players: 2, delay: 'B', scenario: 'cancel' },
  { players: 3, delay: 'A', scenario: 'countdown-host' },
  { players: 3, delay: 'A', scenario: 'rejoin' },
  { players: 4, delay: 'B', scenario: 'two-hosts' },
  { players: 3, delay: 'A', scenario: 'finished-host' },
  { players: 4, delay: 'B', scenario: 'spectator-host' },
  { players: 2, delay: 'B', scenario: 'two-races' },
  { players: 3, delay: 'B', scenario: 'two-races' },
  { players: 4, delay: 'B', scenario: 'two-races' },
] as const;

test.use({
  viewport: { width: 660, height: 420 },
  launchOptions: {
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  },
});
for (const { players, delay, scenario } of cases) {
  for (const delayMs of [0, 75]) {
    for (const attempt of [1, 2]) {
      test(`${scenario} · ${players} · ${delayMs} ms · #${attempt}`, async ({
        context,
        browser,
      }, info) => {
        test.setTimeout(750_000);
        const field: Player[] = [];
        const events: unknown[] = [];
        const record = (event: object) =>
          events.push({ time: new Date().toISOString(), ...event });
        const [aName, bName, cName, dName] = ['Ада', 'Борис', 'Вера', 'Глеб'];
        const names = [aName!, bName!, cName!, dName!].slice(0, players);
        const logTable = async (
          finishers: Player[],
          dnf: Player[],
          penalty: Player[] = [],
          departed?: Player
        ) => {
          await expect(finishers[0]!.results).toBeVisible({ timeout: 330_000 });
          const read = (player: Player) =>
            player.rows.evaluateAll((rows) =>
              rows.map((row) =>
                [...row.querySelectorAll('td')].map((cell) => cell.textContent)
              )
            );
          const table = await read(finishers[0]!);
          record({
            expectedFinishers: finishers.map(({ name }) => name),
            expectedDnf: dnf.map(({ name }) => name),
            table,
          });
          expect(table).toHaveLength(finishers.length + dnf.length);
          for (const player of [...finishers, ...dnf]) {
            const row = table.find((cells) => cells[1] === player.name);
            expect(row).toBeDefined();
            expect(row![5]).toBe(
              penalty.includes(player) ? '+00:03.000' : '+00:00.000'
            );
            if (dnf.includes(player)) {
              expect(row![0]).toBe('DNF');
              expect(row![6]).toBe('—');
            } else {
              expect(row![0]).toMatch(/^[1-4]$/);
              expect(row![3]).toBe('2/2');
            }
          }
          for (const player of finishers.filter(
            (driver) => driver !== departed
          )) {
            await expect(player.results).toBeVisible();
            expect(await read(player)).toEqual(table);
          }
          return table;
        };
        const racing = async (
          drivers: Player[],
          lead?: Player,
          reset?: Player
        ) => {
          await Promise.all(
            drivers.map(async (driver) => {
              await expect
                .poll(async () => (await driver.observe()).status)
                .toBe('racing');
            })
          );
          if (reset) {
            await reset.page.keyboard.press('r');
            await expect(reset.page.locator('#race-penalty')).toHaveText(
              '+3.000 с'
            );
          }
          record({ racing: drivers.map(({ name }) => name) });
          await Promise.all(
            drivers.map((driver) =>
              driver.drive(lead && driver !== lead ? 8000 : 0)
            )
          );
        };
        const verifyHost = async (host: Player, present: Player[]) => {
          await Promise.all(
            present.map(async ({ roster }) => {
              const hosts = roster
                .getByRole('listitem')
                .filter({ hasText: ' · хост' });
              await expect(hosts).toHaveCount(1);
              await expect(hosts.first()).toContainText(`${host.name} · хост`);
              await expect(roster.getByRole('listitem')).toHaveCount(
                present.length
              );
            })
          );
          record({ host: host.name, present: present.map(({ name }) => name) });
        };
        const countdown = async (host: Player) => {
          await host.start.click();
          await expect(host.message).toHaveText('3');
        };
        const closeRoom = async (player: Player) => {
          record({ leave: player.name, tick: (await player.observe()).tick });
          await player.leave();
        };
        const disconnect = async (player: Player) => {
          record({
            disconnect: player.name,
            tick: (await player.observe()).tick,
          });
          await player.network.disconnect();
          await expect(player.page.locator('#online-status')).toContainText(
            'Связь с комнатой потеряна'
          );
        };
        const release = (player: Player) =>
          player.results
            .getByRole('button', { name: 'Продолжить езду' })
            .click();

        try {
          for (const name of names)
            field.push(await prepare(await context.newPage(), name));
          const [a, b, c, d] = field as [Player, Player, Player, Player];
          const delayed = delay === 'A' ? a : b;
          const code = await a.enter();
          for (const guest of field.slice(1)) await guest.enter(code);
          record({ code, room: names });
          await verifyHost(a, field);
          const baseline = await delayed.rtt();
          record({ baselineRttMs: baseline });
          delayed.network.setDelay(delayMs);
          const measure = async (phase: string) => {
            const rtt = await delayed.rtt();
            record({ phase, player: delayed.name, rttMs: rtt });
            expect(Math.abs(rtt - baseline - delayMs * 2)).toBeLessThan(55);
          };
          await measure('до отсчёта');

          if (scenario === 'cancel') {
            await countdown(a);
            await measure('отсчёт');
            await closeRoom(b);
            await verifyHost(a, [a]);
            await expect(a.hud).toBeHidden();
            await expect(a.results).toBeHidden();
            await b.enter(code);
            await measure('повторный вход');
            await verifyHost(a, field);
            await expect(b.hud).toBeHidden();
            await countdown(a);
            return;
          }

          if (scenario === 'spectator-host') {
            await b.page.keyboard.down('ArrowUp');
            await expect
              .poll(async () => (await b.observe()).pose.speed)
              .toBeGreaterThan(15);
            await b.page.keyboard.up('ArrowUp');
          }
          await countdown(a);
          await measure('отсчёт');
          if (scenario === 'countdown-host') {
            await closeRoom(a);
            await verifyHost(b, [b, c]);
            await racing([b, c]);
            await logTable([b, c], []);
          } else if (scenario === 'rejoin') {
            await racing(field);
            await measure('заезд');
            await a.page.keyboard.down('ArrowUp');
            await disconnect(a);
            await a.page.keyboard.up('ArrowUp');
            await verifyHost(b, [b, c]);
            await a.enter(code);
            await measure('повторный вход');
            await verifyHost(b, field);
            await expect(a.hud).toBeHidden();
            const joined = await a.observe();
            await expect
              .poll(async () => (await a.observe()).tick)
              .toBeGreaterThan(joined.tick + 60);
            expect((await a.observe()).pose).toEqual(joined.pose);
            await logTable([b, c], [a]);
            await expect(a.results).toBeHidden();
          } else if (scenario === 'two-hosts') {
            await racing(field);
            await measure('заезд');
            await disconnect(a);
            await verifyHost(b, [b, c, d]);
            await disconnect(b);
            await verifyHost(c, [c, d]);
            await logTable([c, d], [a, b]);
          } else if (scenario === 'spectator-host') {
            await expect(b.hud).toBeHidden();
            await racing([a, c, d]);
            await measure('заезд');
            await closeRoom(a);
            await verifyHost(b, [b, c, d]);
            await closeRoom(b);
            await verifyHost(c, [c, d]);
            await logTable([c, d], [a]);
          } else if (scenario === 'finished-host') {
            await racing(field, a, a);
            await measure('заезд');
            await a.page
              .locator('#room-message')
              .filter({ hasText: 'Финиш · ожидание остальных' })
              .waitFor({ timeout: 295_000 });
            const waitingAt = (await a.observe()).elapsedSeconds;
            await closeRoom(a);
            await verifyHost(b, [b, c]);
            const table = await logTable([b, c, a], [], [a], a);
            const [minutes, seconds] = table
              .find((row) => row[1] === a.name)![4]!
              .split(':')
              .map(Number);
            expect(waitingAt - (60 * minutes! + seconds!)).toBeLessThan(2);
            await Promise.all([release(b), release(c)]);
            await countdown(b);
          } else {
            await racing(field, undefined, b);
            await measure('первый заезд');
            await logTable(field, [], [b]);
            await Promise.all(field.slice(0, -1).map(release));
            await expect(a.start).toBeHidden();
            await release(field.at(-1)!);
            await countdown(a);
            await racing(field);
            await measure('второй заезд');
            await logTable(field, []);
          }
        } finally {
          await info.attach('p04-run', {
            contentType: 'application/json',
            body: JSON.stringify(
              {
                scenario,
                players,
                attempt,
                delayMs,
                browser: browser.version(),
                events,
              },
              null,
              2
            ),
          });
        }
      });
    }
  }
}
