import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { joinRoom, roomControl, submitRoom, unlockNextRoom } from './room.ts';
import { content, playableVehicles, settings } from '@game/content';
import { chooseCar } from './garage.ts';
import { buildRoadWorld, type DriveState } from '@game/core';
import { radarPoint } from '../../apps/client/src/ui/hud/minimap.ts';
import type { RoomObservation } from '../../apps/client/src/scenes/drive-observer.ts';

declare global {
  interface Window {
    readMinimapPose: () => DriveState;
    readRoom: () => RoomObservation;
  }
}

test.use({
  viewport: { width: 900, height: 560 },
});

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    window.limitRoomRendering = true;
  });
});

async function limitRendering(
  player: Page,
  viewport = { width: 640, height: 420 }
) {
  await player.setViewportSize(viewport);
  await player.addInitScript(() => {
    localStorage.setItem(
      'afterlight.preferences',
      // Keep the HUD at native size while several software renderers share a CPU.
      JSON.stringify({ quality: 'low', renderScale: 50 })
    );
  });
}

async function newGuest(host: Page) {
  const guest = await host.context().newPage();
  await limitRendering(guest);
  return guest;
}

async function openGuest(host: Page) {
  const guest = await newGuest(host);
  await guest.goto('/');
  return guest;
}

async function createPair(host: Page) {
  // Preferences are shared across tabs. Load the host before guests set low quality.
  await host.goto('/');
  const [code, guest] = await Promise.all([
    joinRoom(host, 'Мира'),
    openGuest(host),
  ]);
  await joinRoom(guest, 'Лев', code);
  return { code, guest };
}

async function delayRoomTraffic(page: Page) {
  const sockets = new Map<string, WebSocketRoute>();
  const delayMs = 80;
  await page.routeWebSocket(
    (url) =>
      url.pathname.startsWith('/game/') && url.searchParams.has('sessionId'),
    (browser) => {
      const server = browser.connectToServer();
      const roomId = new URL(browser.url()).pathname.split('/').at(-1)!;
      sockets.set(roomId, server);
      browser.onMessage((data) => setTimeout(() => server.send(data), delayMs));
      server.onMessage((data) => setTimeout(() => browser.send(data), delayMs));
    }
  );
  return async (roomId: string) => {
    const socket = sockets.get(roomId);
    expect(socket, 'The race room WebSocket must be routed').toBeDefined();
    sockets.delete(roomId);
    // Close the real connection without sending a Colyseus leave message.
    await socket!.close();
  };
}

test('клиент старой версии получает отказ до входа в комнату', async ({
  page,
  context,
}) => {
  test.setTimeout(75_000);
  await page.goto('/');
  const code = await joinRoom(page, 'Мира');
  const stale = await context.newPage();
  await stale.addInitScript((contentVersion) => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, options) => {
      if (typeof input === 'string' && input.includes('/matchmake/joinById/')) {
        return fetch(input, {
          ...options,
          body: JSON.stringify({ name: 'Лев', contentVersion }),
        });
      }
      return fetch(input, options);
    };
  }, settings.contentVersion - 1);
  await stale.goto('/');
  await submitRoom(stale, 'Лев', code);
  await expect(stale.locator('#online-status')).toHaveText(
    'Версии игры у клиента и сервера различаются. Обновите страницу.'
  );
  await expect(
    page.getByRole('list', { name: 'Игроки' }).getByRole('listitem')
  ).toHaveText(['Мира (хост, вы)']);
});

test('поздний вход в середине перехода к дождю сохраняет время и сцепление', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(75_000);
  const guest = await context.newPage();
  for (const client of [page, guest]) {
    await client.addInitScript(
      (quality) => {
        localStorage.setItem(
          'afterlight.preferences',
          JSON.stringify({ quality })
        );
        window.observeRaceRoom = (read) => {
          window.readRoom = read;
        };
      },
      client === page ? 'low' : 'medium'
    );
  }
  await page.goto('/');
  const [code] = await Promise.all([joinRoom(page, 'Мира'), guest.goto('/')]);
  const clock = roomControl(request, code);
  await clock('hold');
  await clock('rain');
  await joinRoom(guest, 'Лев', code);
  const read = (client: Page) =>
    client.evaluate(() => window.readRoom().environment);
  await expect.poll(async () => (await read(page)).wetness).toBe(0.5);
  const environment = await read(page);
  expect(environment.hour).toBeCloseTo(12 + 130 / 60);
  expect(environment.grip).toBeCloseTo(0.91);
  await expect.poll(() => read(guest)).toEqual(environment);
  // The next two rain transitions occur at 18:50 and 23:30 on this schedule.
  for (const time of ['18:50', '23:30']) {
    await clock('rain');
    for (const client of [page, guest]) {
      await expect(client.locator('#world-clock')).toHaveText(time);
    }
    expect(await read(guest)).toEqual(await read(page));
  }
  await clock('storm');
  await expect.poll(async () => (await read(guest)).storm).toBe(0.5);
  const storm = await read(guest);
  expect(storm.grip).toBeCloseTo(0.685);
  expect(storm.downpour).toBe(1);
  await expect.poll(() => read(page)).toEqual(storm);
  await page.close();
  await expect(guest.locator('#room-players')).toHaveText('Лев (хост, вы)');
  expect(await read(guest)).toEqual(storm);
});

test(
  'вход по коду и движение гостя на экране хоста',
  { tag: '@smoke' },
  async ({ page }) => {
    test.setTimeout(75_000);
    const { guest } = await createPair(page);
    for (const player of [page, guest]) {
      await expect(player.locator('#network-profile-status')).toContainText(
        'без прогресса'
      );
      await expect(player.getByRole('list', { name: 'Игроки' })).toContainText(
        player === page ? 'Мира (хост, вы)' : 'Мира (хост)'
      );
      await expect(player.getByRole('list', { name: 'Игроки' })).toContainText(
        'Лев'
      );
    }

    const label = page
      .locator('#online-nametags')
      .getByText('Лев', { exact: true });
    await expect(label).toBeVisible();
    const oldTop = await label.evaluate((node) => node.style.top);
    await guest.bringToFront();
    const started = performance.now();
    await guest.keyboard.down('ArrowUp');
    await expect
      .poll(() => label.evaluate((node) => node.style.top), {
        intervals: [50],
      })
      .not.toBe(oldTop);
    test.info().annotations.push({
      type: 'input-to-remote-motion',
      description: `${Math.round(performance.now() - started)} ms`,
    });
    await expect
      .poll(async () =>
        Number(await guest.locator('#drive-speed').textContent())
      )
      .toBeGreaterThan(8);
    await guest.keyboard.up('ArrowUp');
  }
);

test('без БД временный гараж выдаёт стартовую машину вместо купленной локально', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await chooseCar(page, '370z');
  await joinRoom(page, 'Мира');
  await expect(page.locator('#network-profile-status')).toContainText(
    'без прогресса'
  );
  await expect(page.locator('#drive-car')).toHaveText(
    playableVehicles.mx5.name,
    {
      timeout: 20_000,
    }
  );
  await page.locator('#pause-drive').click();
  await page.locator('#network-garage').click();
  const owned = page.locator('#garage-options button:visible');
  await expect(owned).toHaveCount(1);
  await expect(owned).toContainText(playableVehicles.mx5.name);
});

test('двое получают одинаковые результаты двух кругов', async ({
  page,
  request,
}) => {
  test.setTimeout(100_000);
  const { code, guest } = await createPair(page);
  await guest.keyboard.down('ArrowUp');
  await expect
    .poll(async () => Number(await guest.locator('#drive-speed').textContent()))
    .toBeGreaterThan(8);
  await guest.keyboard.up('ArrowUp');
  await guest.keyboard.press('r');
  await expect(guest.locator('#drive-speed')).toHaveText('0');

  const map = page.getByRole('img', { name: 'Мини-карта Afterlight Bay' });
  await expect(map).toBeVisible();
  await expect
    .poll(() =>
      map.evaluate((element: HTMLCanvasElement) => {
        const { width, height } = element;
        const { data } = element
          .getContext('2d')!
          .getImageData(0, 0, width, height);
        for (let index = 0; index < data.length; index += 4) {
          const red = data[index]!;
          const green = data[index + 1]!;
          const blue = data[index + 2]!;
          if (blue > 170 && green - red > 50 && blue - green > 20) return true;
        }
        return false;
      })
    )
    .toBe(true);

  const testClock = roomControl(request, code);
  await page.bringToFront();
  const start = page.getByRole('button', { name: 'Начать заезд' });
  await expect(start).toBeVisible();
  await testClock('hold');
  await page.keyboard.press('e');
  await expect(page.locator('#race-message')).toHaveText('3');
  await expect(guest.locator('#race-message')).toHaveText('3');
  await testClock('start');
  await expect(page.locator('#race-message')).toHaveText('Старт!');
  await page.keyboard.press('r');
  await expect(page.locator('#race-penalty')).toHaveText('+3.000 с');
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('dialog', { name: 'Меню комнаты' })
  ).toBeVisible();
  await guest.getByRole('button', { name: 'Меню' }).click();

  // Replay only key states through the room input path. Physics, progress and
  // final standings are produced by the actual server at its fixed timestep.
  const replay = await testClock('replay');
  const replayState = await replay.json();
  expect(replayState, JSON.stringify(replayState)).toMatchObject({
    phase: 'results',
    results: [{ completedLaps: 2 }, { completedLaps: 2 }],
  });
  const dialogs = [page, guest].map((player) =>
    player.getByRole('dialog', { name: 'Результаты заезда' })
  );
  for (const dialog of dialogs) await expect(dialog).toBeVisible();
  const rows = dialogs.map((dialog) => dialog.locator('tbody tr'));
  await expect(rows[0]!).toHaveCount(2);
  await expect(rows[0]!.filter({ hasText: 'Мира' })).toContainText(
    '+00:03.000'
  );
  await expect(rows[0]!.filter({ hasText: 'Лев' })).toContainText('+00:00.000');
  expect(await rows[0]!.allTextContents()).toEqual(
    await rows[1]!.allTextContents()
  );
  for (const row of await rows[0]!.all()) {
    await expect(row).toContainText('2/2');
    await expect(row).not.toContainText('DNF');
  }
  for (const dialog of dialogs)
    await dialog.getByRole('button', { name: 'Продолжить езду' }).click();
  await expect(start).toBeVisible();
  await start.click();
  await expect(guest.locator('#race-message')).toHaveText('3');
  await testClock('start');
  await expect(page.locator('#course-guide')).toBeVisible();
  await page.keyboard.press('r');
  await expect(page.locator('#race-penalty')).toHaveText('+3.000 с');
  await Promise.all(
    [page, guest].map((driver) => driver.locator('#pause-drive').click())
  );
  await testClock('replay-timeout');
  for (const dialog of dialogs) await expect(dialog).toBeVisible();
  await expect(rows[0]!.first()).toContainText('Мира');
  await expect(rows[0]!.first()).toContainText('+00:03.000');
  await expect(rows[0]!.last()).toContainText('Лев');
  await expect(rows[0]!.last().locator('td').first()).toHaveText('DNF');
  expect(await rows[0]!.allTextContents()).toEqual(
    await rows[1]!.allTextContents()
  );
});

test('общий отсчёт ждёт первый кадр гостя с загруженной GLB', async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  await page.goto('/');
  const code = await joinRoom(page, 'Хост');
  const guest = await newGuest(page);
  let release = () => {};
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  await guest.route('**/assets/vehicles/mx5/*.glb', async (route) => {
    await blocked;
    await route.continue();
  });
  try {
    await guest.goto('/');
    await submitRoom(guest, 'Гость', code);
    await expect(page.locator('#room-players')).toContainText(
      'Гость (загрузка)',
      { timeout: 15_000 }
    );
    await page.bringToFront();
    await roomControl(request, code)('hold');
    await page.locator('#start-race').click();
    await expect(page.locator('#room-message')).toHaveText(
      'Ожидание игроков: 1/2'
    );
    await expect(guest.locator('#drive-transition')).toBeVisible();
    await expect(page.locator('#race-hud')).toBeHidden();
  } finally {
    release();
  }
  await expect(guest.locator('#drive-transition')).toBeHidden({
    timeout: 20_000,
  });
  for (const client of [page, guest]) {
    await expect(client.locator('#race-message')).toHaveText('3');
  }
});

test('частичный старт, поздний вход, лимит комнаты и смена хоста', async ({
  page,
}) => {
  test.setTimeout(100_000);
  await page.context().addInitScript(() => {
    window.observeRaceRoom = (read) => (window.readRoom = read);
  });
  await page.goto('/');
  const [code, racer, spectator, late, fifth] = await Promise.all([
    joinRoom(page, 'Хост'),
    openGuest(page),
    openGuest(page),
    openGuest(page),
    openGuest(page),
  ]);
  await joinRoom(racer, 'Гонщик', code);
  await joinRoom(spectator, 'Гость', code);
  await spectator.bringToFront();
  // The roster is populated before the first draw. Projected names require
  // the camera and the remote cars, so wait for them before timing movement.
  await expect(
    spectator.locator('#online-nametags span:visible').first()
  ).toBeVisible({ timeout: 20_000 });
  const world = buildRoadWorld(
    content.worlds['afterlight-bay'],
    content.circuits['bay-circuit']
  );
  const startZ = world.gates.at(-1)!.position[2];
  await spectator.keyboard.down('ArrowUp');
  // Wait for the spectator to clear the arch, independent of acceleration.
  await spectator.waitForFunction(
    (z) => window.readRoom().pose.z > z,
    startZ + settings.race.activationRadius + 5,
    { timeout: 10_000 }
  );
  await spectator.keyboard.up('ArrowUp');

  await page.bringToFront();
  await page.getByRole('button', { name: 'Начать заезд' }).click();
  await expect(racer.locator('#race-message')).toHaveText('3');
  await expect(spectator.locator('#race-hud')).toBeHidden();
  // The lap is already 1/2 during countdown. Closing the host then would
  // correctly cancel a two-player start rather than transfer a running race.
  await expect(racer.locator('#course-guide')).toBeVisible({ timeout: 10_000 });
  await joinRoom(late, 'Поздний гость', code);
  await expect(late.locator('#race-hud')).toBeHidden();

  await fifth.bringToFront();
  await submitRoom(fifth, 'Пятый', code);
  await expect(fifth.locator('#online-status')).toHaveText(
    'Комната заполнена.'
  );

  await expect(racer.locator('#race-lap')).toHaveText('1/2');
  await page.close();
  await expect(racer.getByRole('list', { name: 'Игроки' })).toContainText(
    'Гонщик (хост, вы)'
  );
  await racer.bringToFront();
  await racer.keyboard.press('Escape');
  await expect(racer.locator('#abandon-race')).toBeVisible();
  await racer.getByRole('button', { name: 'Отказаться от заезда' }).click();
  await expect(racer.locator('#race-hud')).toBeHidden();
});

test('мини-карты в комнате показывают флаг, курс и позиции после сброса', async ({
  page,
  context,
}) => {
  test.setTimeout(75_000);
  await context.addInitScript(() => {
    window.observeRaceRoom = (read) => {
      window.readMinimapPose = () => read().pose;
    };
  });
  const mapOf = (player: Page) =>
    player.getByRole('img', { name: 'Мини-карта Afterlight Bay' });
  const world = buildRoadWorld(
    content.worlds['afterlight-bay'],
    content.circuits['bay-circuit']
  );
  const [, , eventZ] = world.gates.at(-1)!.position;
  // The flag moves clear of the player's arrow on the starting grid.
  const event = { x: 140, y: 108 };
  const { guest } = await createPair(page);

  function pixel(player: Page, x: number, y: number) {
    return mapOf(player).evaluate(
      (canvas: HTMLCanvasElement, { x, y }) => [
        ...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data,
      ],
      { x: Math.round(x), y: Math.round(y) }
    );
  }
  for (const player of [page, guest]) {
    await player.bringToFront();
    await expect(mapOf(player)).toBeVisible();
    await expect
      .poll(() => pixel(player, event.x - 3, event.y - 8))
      .toEqual([255, 243, 230, 255]);
    await expect
      .poll(() => pixel(player, event.x, event.y - 8))
      .toEqual([22, 26, 41, 255]);
  }

  const pose = () => guest.evaluate(() => window.readMinimapPose());
  await guest.keyboard.down('ArrowUp');
  await expect
    .poll(async () => (await pose()).z, { timeout: 20_000 })
    .toBeGreaterThan(eventZ + 170);
  await guest.keyboard.up('ArrowUp');
  await guest.keyboard.press('r');
  await expect.poll(async () => (await pose()).speed).toBe(0);
  const { x, z, yaw } = await pose();
  const host = await page.evaluate(() => window.readMinimapPose());
  const marker = radarPoint(x - host.x, z - host.z);
  await page.bringToFront();
  await expect
    .poll(() => pixel(page, marker.x, marker.y))
    .toEqual([105, 211, 255, 255]);
  await guest.bringToFront();
  const tip = () =>
    pixel(guest, 120 + Math.sin(yaw) * 4, 120 - Math.cos(yaw) * 4);
  await expect.poll(tip).toEqual([246, 255, 255, 255]);
  await guest.close();
  await page.bringToFront();
  await expect
    .poll(() => pixel(page, marker.x, marker.y))
    .not.toEqual([105, 211, 255, 255]);
});

test('четыре разных машины проходят два круга с общей таблицей', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const ids = ['gtr', '370z', 'm3-g80', '911-gt3-rs-992'] as const;
  const players = [
    page,
    ...(await Promise.all(ids.slice(1).map(() => newGuest(page)))),
  ];
  await Promise.all(
    players.map(async (client, i) => {
      await client.goto('/');
      await chooseCar(client, ids[i]!);
    })
  );
  await unlockNextRoom(page);
  const code = await joinRoom(page, 'Игрок 1');
  await Promise.all(
    players
      .slice(1)
      .map((client, i) => joinRoom(client, `Игрок ${i + 2}`, code))
  );
  const clock = roomControl(request, code);
  await clock('hold');
  await page.locator('#start-race').click();
  await Promise.all(
    players.map(async (client, i) => {
      await expect(client.locator('#drive-car')).toHaveText(
        playableVehicles[ids[i]!].name
      );
      await expect(client.locator('#race-message')).toHaveText('3');
      await client.locator('#pause-drive').click();
    })
  );
  await clock('start');
  await clock('replay');
  const rows = page.locator('#online-results tbody tr');
  await expect(rows).toHaveCount(4);
  for (const [i, id] of ids.entries()) {
    const row = rows.filter({ hasText: `Игрок ${i + 1}` });
    await expect(row.locator('td').nth(2)).toHaveText(
      playableVehicles[id].name
    );
    await expect(row).toContainText('2/2');
    await expect(row).not.toContainText('DNF');
  }
  const standings = await rows.allTextContents();
  for (const client of players.slice(1))
    await expect(client.locator('#online-results tbody tr')).toHaveText(
      standings
    );
});

test('задержка сети, повторные входы и три заезда в одной комнате', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  async function preparePlayer(page: Page, name: string) {
    return {
      page,
      name,
      drop: await delayRoomTraffic(page),
      roster: page.getByRole('list', { name: 'Игроки' }),
      start: page.getByRole('button', { name: 'Начать заезд' }),
      hud: page.locator('#race-hud'),
      message: page.locator('#race-message'),
      results: page.getByRole('dialog', { name: 'Результаты заезда' }),
    };
  }
  // Keep the adjacent grid slot inside the host camera's horizontal FOV.
  await limitRendering(page, { width: 900, height: 560 });
  const ada = await preparePlayer(page, 'Ада');
  await page.goto('/');
  async function prepareGuest(name: string) {
    const driver = await preparePlayer(await newGuest(page), name);
    await driver.page.goto('/');
    return driver;
  }
  const [code, boris, vera, gleb] = await Promise.all([
    joinRoom(ada.page, ada.name),
    prepareGuest('Борис'),
    prepareGuest('Вера'),
    prepareGuest('Глеб'),
  ]);
  for (const guest of [boris, vera, gleb])
    await joinRoom(guest.page, guest.name, code);
  await expect(
    gleb.page.locator('#online-nametags span:visible').first()
  ).toBeVisible({ timeout: 20_000 });

  const clock = roomControl(request, code);

  async function rejoin(driver: typeof ada, host: typeof ada, count: number) {
    await driver.drop(code);
    await expect(driver.page.locator('#online-status')).toHaveText(
      'Связь с комнатой потеряна. Войдите заново по коду.'
    );
    await expect(host.roster.getByRole('listitem')).toHaveCount(count - 1);
    await expect(host.roster).toContainText(`${host.name} (хост, вы)`);
    await expect(host.roster).not.toContainText(driver.name);
    await joinRoom(driver.page, driver.name, code);
    await expect(host.roster.getByRole('listitem')).toHaveCount(count);
    await expect(driver.roster).toContainText(`${host.name} (хост)`);
    await expect(driver.hud).toBeHidden();
    await expect(driver.start).toBeHidden();
  }

  // Exercise actual keyboard input and the remote car before accelerating server time.
  await ada.page.bringToFront();
  const tag = ada.page.locator('#online-nametags').getByText(boris.name);
  await expect(tag).toBeVisible();
  const initialTop = await tag.evaluate((node) => node.style.top);
  await boris.page.bringToFront();
  await boris.page.keyboard.down('ArrowUp');
  await expect
    .poll(() => tag.evaluate((node) => node.style.top))
    .not.toBe(initialTop);
  await boris.page.keyboard.up('ArrowUp');
  await boris.page.keyboard.press('r');
  await expect(boris.page.locator('#drive-speed')).toHaveText('0');

  await clock('hold');
  for (const [host, nextHost, ...rest] of [
    [ada, boris, vera, gleb],
    [boris, vera, gleb],
    [vera, gleb],
  ] as const) {
    const field = [host, nextHost, ...rest];
    const finishers = [nextHost, ...rest];
    await test.step(`Заезд на ${field.length} игроков`, async () => {
      await expect(host.roster.getByRole('listitem')).toHaveCount(field.length);
      await expect(host.roster).toContainText(`${host.name} (хост, вы)`);
      await host.start.click();
      const checkMessages = (text: string) =>
        Promise.all(
          field.map(({ message }) => expect(message).toHaveText(text))
        );
      await checkMessages('3');

      if (field.length === 2) {
        // The last two must be able to start again after a cancelled countdown.
        await rejoin(host, nextHost, field.length);
        await expect(nextHost.hud).toBeHidden();
        await nextHost.start.click();
        await checkMessages('3');
        finishers.push(host);
      }

      await Promise.all(
        finishers.map((driver) =>
          driver.page.getByRole('button', { name: 'Меню' }).click()
        )
      );
      await host.page.bringToFront();
      await clock('start');
      await checkMessages('Старт!');
      if (field.length > 2) {
        await host.page.keyboard.press('r');
        await expect(host.page.locator('#race-penalty')).toHaveText('+3.000 с');
        await rejoin(host, nextHost, field.length);
      }

      await clock('replay');
      const table = nextHost.results.locator('tbody tr');
      await expect(table).toHaveCount(field.length);
      const standings = await table.allTextContents();
      await Promise.all(
        finishers.map(async (driver) => {
          await expect(driver.results).toBeVisible();
          await expect(table.filter({ hasText: driver.name })).toContainText(
            '2/2'
          );
          await expect(
            table.filter({ hasText: driver.name })
          ).not.toContainText('DNF');
          expect(
            await driver.results.locator('tbody tr').allTextContents()
          ).toEqual(standings);
        })
      );
      if (field.length > 2) {
        const dnf = table.filter({ hasText: host.name });
        await expect(dnf.locator('td').first()).toHaveText('DNF');
        await expect(dnf).toContainText('+00:03.000');
        await expect(host.results).toBeHidden();
        await expect(host.page.locator('#online-room')).toBeVisible();
        await host.page.getByRole('button', { name: 'Меню' }).click();
        await host.page.getByRole('button', { name: 'Главное меню' }).click();
        await expect(host.page.locator('#main-menu')).toBeVisible();
        await host.page.close();
      }
      await Promise.all(
        finishers.map((driver) =>
          driver.results
            .getByRole('button', { name: 'Продолжить езду' })
            .click()
        )
      );
      await expect(nextHost.start).toBeVisible();
    });
  }
});

test('ошибка загрузки сетевого модуля возвращает управление меню', async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname === '/src/network/race.ts',
    (route) => route.abort()
  );
  await page.goto('/');
  await submitRoom(page, 'Мира');
  await expect(page.locator('#online-status')).toContainText(
    'Не удалось загрузить сетевой модуль'
  );
  await expect(page.locator('#main-menu')).toBeVisible();
  await expect(page.locator('#create-room')).toBeEnabled();
  await expect(page.locator('#join-room')).toBeEnabled();
});
