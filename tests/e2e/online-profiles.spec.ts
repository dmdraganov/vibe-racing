import { expect, test, type Page } from '@playwright/test';

async function limitRendering(player: Page) {
  await player.setViewportSize({ width: 900, height: 560 });
  await player.addInitScript(() => {
    window.limitRoomRendering = true;
    localStorage.setItem('afterlight.preferences', '{"quality":"low"}');
  });
}

async function enter(player: Page, name: string, code?: string) {
  await player.goto('/');
  await player.locator('#online-name').fill(name);
  if (code) await player.locator('#join-code').fill(code);
  await player.locator(code ? '#join-room' : '#create-room').click();
  await expect(player.locator('#online-room')).toBeVisible({ timeout: 30_000 });
  return player.locator('#room-code').innerText();
}

function balance(player: Page, credits: number) {
  const formatted = credits.toLocaleString('ru-RU').replace(/\s/g, '\\s*');
  return expect(player.locator('#network-profile-balance')).toHaveText(
    new RegExp(formatted)
  );
}

test('неизвестный гостевой ключ не заменяется новым профилем при входе', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('afterlight.profileToken', '0'.repeat(64));
  });
  await page.locator('#online-name').fill('Лев');
  await page.locator('#create-room').click();
  await expect(page.locator('#online-status')).toContainText('сетевой профиль');
  await expect(page.locator('#online-room')).toBeHidden();
  expect(
    await page.evaluate(
      () => localStorage.getItem('afterlight.profileToken') === '0'.repeat(64)
    )
  ).toBe(true);
});

test('сетевой гараж сохраняет тюнинг отдельно от одиночного профиля', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(120_000);
  await limitRendering(page);
  await enter(page, 'Мира');
  await balance(page, 3000);
  await page.locator('#pause-drive').click();
  await page.locator('#network-garage').click();
  await expect(page.locator('#garage-options button:visible')).toHaveCount(1);
  await page.locator('#garage-tabs [value="tuning"]').click();
  const nitro = page
    .locator('#garage-upgrades button')
    .filter({ hasText: 'Нитро' });
  await nitro.click();
  await page.locator('#garage-purchase').click();
  await expect(nitro).toContainText('1/3');
  await page.keyboard.press('Escape');
  await balance(page, 1700);
  await expect(page.locator('#nitro')).toHaveAttribute('max', '110');
  await page.locator('#exit-drive').click();
  await expect(page.locator('#local-profile-balance')).toHaveText(/3\s*000/);
  const code = await enter(page, 'Ада');
  await balance(page, 1700);
  await expect(page.locator('#nitro')).toHaveAttribute('max', '110');
  const guest = await browser.newPage({ baseURL });
  try {
    await limitRendering(guest);
    await enter(guest, 'Борис', code);
    await expect(guest.locator('#nitro')).toHaveAttribute('max', '100');
    const advance = async (action: string) => {
      const response = await request.post(`/game/__e2e/${code}/${action}`);
      expect(response.ok()).toBe(true);
    };
    await advance('hold');
    await page.locator('#start-race').click();
    await expect(guest.locator('#race-message')).toHaveText('3');
    for (const driver of [page, guest]) {
      await driver.locator('#pause-drive').click();
      await expect(driver.locator('#network-garage')).toBeHidden();
    }
    await advance('start');
    await advance('replay');
    for (const driver of [page, guest]) {
      await expect(driver.locator('#network-reward-record')).toBeVisible();
      await driver.locator('#online-continue').click();
    }
    const record = page.locator('#network-profile-record');
    await expect(record).toHaveText(/\d\d:\d\d\.\d{3}/);
    const time = await record.innerText();
    await page.locator('#pause-drive').click();
    await page.locator('#exit-drive').click();
    await enter(page, 'Ада');
    await expect(record).toHaveText(time);
    await page.locator('#pause-drive').click();
    await page.locator('#network-garage').click();
    await page.locator('#garage-tabs [value="tuning"]').click();
    await page.locator('#garage-purchase').click();
    await expect(page.locator('#garage-status')).toContainText('установлен');
    await expect(record).toHaveText('—');
  } finally {
    await guest.close();
  }
});

test('две вкладки одного профиля не могут занять два места в комнате', async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const code = await enter(page, 'Хост');
  await balance(page, 3000);
  const duplicate = await context.newPage();
  await duplicate.goto('/');
  await duplicate.locator('#online-name').fill('Другое имя');
  await duplicate.locator('#join-code').fill(code);
  await duplicate.locator('#join-room').click();
  await expect(duplicate.locator('#online-status')).toContainText(
    'уже в комнате'
  );
  await expect(page.locator('#room-players li')).toHaveCount(1);
});

test('сервер сохраняет урон, эвакуацию с DNF и ремонт на станции', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(120_000);
  const guest = await browser.newPage({ baseURL });
  try {
    const code = await enter(page, 'Мира');
    await enter(guest, 'Борис', code);
    const clock = async (operation: string) => {
      const response = await request.post(`/game/__e2e/${code}/${operation}`);
      expect(response.ok()).toBe(true);
      return response;
    };
    await clock('hold');
    await page.locator('#start-race').click();
    await expect(guest.locator('#race-message')).toHaveText('3');
    for (const player of [page, guest])
      await player.locator('#pause-drive').click();
    await clock('start');
    await page.bringToFront();
    for (let hit = 0; hit < 10; hit++) {
      const state = await (await clock('hit')).json();
      if (state.evacuated) break;
      expect(state.hp).toBeLessThan(100);
      await expect(page.locator('#drive-hp')).toHaveText(String(state.hp));
      await page.locator('#resume-drive').click();
      await page.keyboard.press('r');
      await expect(page.locator('#race-penalty')).toHaveText(
        `+${3 * (hit + 1)}.000 с`
      );
      await page.locator('#pause-drive').click();
    }
    await expect(page.locator('#room-message')).toContainText('Эвакуация');
    await balance(page, 2200);
    await guest.locator('#abandon-race').click();
    await expect(
      page.locator('#online-results tbody tr').filter({ hasText: 'Мира' })
    ).toContainText('DNF');
    await expect(page.locator('#network-reward-credits')).toHaveText('0');
    await page.locator('#online-continue').click();
    await expect(page.locator('#drive-hp')).toHaveText('100');
    await expect(page.locator('#drive-action')).toBeVisible();
    await expect(page.locator('#drive-action')).toContainText('Машина исправна');
    await page.locator('#pause-drive').click();
    const { hp, speed } = await (await clock('station-hit')).json();
    expect(hp).toBeLessThan(100);
    expect(speed * 3.6).toBeLessThanOrEqual(5);
    await expect(page.locator('#drive-hp')).toHaveText(String(hp));
    await page.locator('#resume-drive').click();
    await expect(page.locator('#drive-action')).toHaveText(
      `Ремонт за ${(100 - hp) * 8} кр.`
    );
    await page.keyboard.press('e');
    const remaining = 2200 - (100 - hp) * 8;
    await balance(page, remaining);
    await expect(page.locator('#drive-hp')).toHaveText('100');
    await page.locator('#pause-drive').click();
    await page.locator('#exit-drive').click();
    await enter(page, 'Мира');
    await balance(page, remaining);
    await expect(page.locator('#drive-hp')).toHaveText('100');
  } finally {
    await guest.close();
  }
});

test('сетевой профиль переживает смену имени, комнаты и выход до общей таблицы', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(150_000);
  // The token belongs to a browser profile, so the second driver needs independent storage.
  const guest = await browser.newPage({ baseURL });
  for (const player of [page, guest]) await limitRendering(player);
  const clock = async (code: string, action: string) => {
    const response = await request.post(`/game/__e2e/${code}/${action}`);
    expect(response.ok(), await response.text()).toBe(true);
  };
  const race = async (code: string, night: boolean) => {
    await clock(code, 'hold');
    if (night) {
      // The second transition to sun-rain is at 18:50.
      await clock(code, 'rain');
      await clock(code, 'rain');
      await expect(page.locator('#world-clock')).toHaveText('18:50');
    }
    await page.locator('#start-race').click();
    await expect(guest.locator('#race-message')).toHaveText('3');
    for (const player of [page, guest])
      await player.locator('#pause-drive').click();
    await clock(code, 'start');
  };

  try {
    const first = await enter(page, 'Мира');
    await enter(guest, 'Лев', first);
    await balance(page, 3000);
    await balance(guest, 3000);
    await race(first, false);
    await clock(first, 'replay-timeout');
    await expect(page.locator('#network-reward-credits')).toHaveText(
      /\+2\s*000/
    );
    await expect(page.locator('#network-reward-record')).toBeVisible();
    await expect(guest.locator('#network-reward-credits')).toHaveText('0');
    await expect(guest.locator('#network-reward-record')).toBeHidden();
    await balance(page, 5000);
    await balance(guest, 3000);
    await expect(
      guest.locator('#online-results tbody tr').last()
    ).toContainText('DNF');
    for (const player of [page, guest])
      await player.locator('#online-continue').click();

    // The race crosses dawn; use the bonus from the start, not the finish.
    for (let i = 0; i < 3; i++) await clock(first, 'rain');
    await expect(page.locator('#world-clock')).toHaveText('04:10');
    await race(first, false);
    await clock(first, 'replay-timeout');
    await expect(page.locator('#world-clock')).toHaveText(/^08:/);
    await expect(page.locator('#network-reward-credits')).toHaveText(
      /\+2\s*500/
    );
    await expect(page.locator('#network-reward-status')).toContainText('+500');
    await balance(page, 7500);
    for (const player of [page, guest])
      await player.locator('#online-exit').click();

    // Both rooms start with raceId 1. The second attempt must pay independently.
    const second = await enter(page, 'Ада');
    await enter(guest, 'Борис', second);
    expect(second).not.toBe(first);
    await balance(page, 7500);
    await expect(page.locator('#network-profile-record')).toHaveText(
      /\d\d:\d\d\.\d{3}/
    );
    await race(second, true);
    await clock(second, 'replay-first');
    await expect(page.locator('#room-message')).toContainText('Финиш');
    await page.locator('#exit-drive').click();
    await expect(guest.locator('#room-players li')).toHaveCount(1);
    await guest.locator('#abandon-race').click();
    await expect(guest.locator('#race-hud')).toBeHidden();
    await enter(page, 'Мира', second);
    await balance(page, 10000);
    await balance(guest, 3000);
    await expect(page.locator('#online-results')).toBeHidden();
    await page.locator('#pause-drive').click();
    await page.locator('#network-garage').click();
    await page.locator('#garage-tabs [value="shop"]').click();
    const nissan = page
      .locator('#garage-options button')
      .filter({ hasText: '370Z' });
    await nissan.click();
    await page.locator('#garage-purchase').click();
    await expect(page.locator('#garage-status')).toContainText('куплена');
    await page.locator('#garage [value="select"]').click();
    await balance(page, 0);
    await expect(page.locator('#drive-car')).toContainText('370Z');
    await page.locator('#exit-drive').click();
    await enter(page, 'Мира');
    await balance(page, 0);
    await page.locator('#pause-drive').click();
    await page.locator('#network-garage').click();
    await expect(nissan).toBeVisible();
  } finally {
    await guest.close();
  }
});
