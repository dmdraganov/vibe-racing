import { expect, test, type Page } from '@playwright/test';

test.use({
  viewport: { width: 900, height: 560 },
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

async function enterRoom(page: Page, name: string, code?: string) {
  await page.goto('/');
  await page.getByLabel('Имя игрока').fill(name);
  if (code) await page.getByLabel('Код комнаты').fill(code);
  await page
    .getByRole('button', {
      name: code ? 'Войти' : 'Создать комнату',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('complementary', { name: 'Игровая комната' })
  ).toBeVisible();
  return (await page.locator('#room-code').textContent())!;
}

test('двое входят по коду, видят движение и получают одинаковые результаты двух кругов', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(60_000);
  const code = await enterRoom(page, 'Мира');
  const guest = await context.newPage();
  await enterRoom(guest, 'Лев', code);
  for (const player of [page, guest]) {
    await expect(player.getByRole('list', { name: 'Игроки' })).toContainText(
      'Мира · хост'
    );
    await expect(player.getByRole('list', { name: 'Игроки' })).toContainText(
      'Лев'
    );
  }

  await guest.bringToFront();
  await guest.keyboard.down('ArrowUp');
  await expect
    .poll(async () => Number(await guest.locator('#drive-speed').textContent()))
    .toBeGreaterThan(8);
  await guest.keyboard.up('ArrowUp');
  const label = page
    .locator('#online-nametags')
    .getByText('Лев', { exact: true });
  await expect(label).toBeVisible();
  const oldTop = await label.evaluate((node) => node.style.top);
  await guest.keyboard.down('ArrowUp');
  await expect
    .poll(() => label.evaluate((node) => node.style.top))
    .not.toBe(oldTop);
  await guest.keyboard.up('ArrowUp');

  const testClock = (operation: string) =>
    request.post(`/game/__e2e/${code}/${operation}`);
  await page.bringToFront();
  const start = page.getByRole('button', { name: 'Начать заезд' });
  await expect(start).toBeVisible();
  expect((await testClock('hold')).ok()).toBe(true);
  await page.keyboard.press('e');
  await expect(page.locator('#race-message')).toHaveText('3');
  await expect(guest.locator('#race-message')).toHaveText('3');
  expect((await testClock('start')).ok()).toBe(true);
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
  expect(replay.ok()).toBe(true);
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
});

test('частичный старт, поздний вход, лимит комнаты и смена хоста', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const code = await enterRoom(page, 'Хост');
  const racer = await context.newPage();
  const spectator = await context.newPage();
  await enterRoom(racer, 'Гонщик', code);
  await enterRoom(spectator, 'Гость', code);
  await spectator.bringToFront();
  await spectator.keyboard.down('ArrowUp');
  await expect
    .poll(
      async () => Number(await spectator.locator('#drive-speed').textContent()),
      {
        timeout: 10_000,
      }
    )
    .toBeGreaterThan(52);
  await spectator.keyboard.up('ArrowUp');

  await page.bringToFront();
  await page.getByRole('button', { name: 'Начать заезд' }).click();
  await expect(racer.locator('#race-message')).toHaveText('3');
  await expect(spectator.locator('#race-hud')).toBeHidden();
  const late = await context.newPage();
  await enterRoom(late, 'Поздний гость', code);
  await expect(late.locator('#race-hud')).toBeHidden();

  const fifth = await context.newPage();
  await fifth.goto('/');
  await fifth.getByLabel('Имя игрока').fill('Пятый');
  await fifth.getByLabel('Код комнаты').fill(code);
  await fifth.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(fifth.locator('#online-status')).toHaveText(
    'Комната заполнена.'
  );

  await expect(racer.locator('#race-lap')).toHaveText('1/2');
  await page.close();
  await expect(racer.getByRole('list', { name: 'Игроки' })).toContainText(
    'Гонщик · хост'
  );
  await racer.bringToFront();
  await racer.keyboard.press('Escape');
  await racer.getByRole('button', { name: 'Отказаться от заезда' }).click();
  await expect(racer.locator('#race-hud')).toBeHidden();
});
