import { expect, test, type Page } from '@playwright/test';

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

test('сетевой профиль переживает смену имени, комнаты и выход до общей таблицы', async ({
  page,
  browser,
  baseURL,
  request,
}) => {
  test.setTimeout(150_000);
  // The token belongs to a browser profile, so the second driver needs independent storage.
  const guest = await browser.newPage({ baseURL });
  for (const player of [page, guest]) {
    await player.setViewportSize({ width: 900, height: 560 });
    await player.addInitScript(() => {
      window.limitRoomRendering = true;
      localStorage.setItem('afterlight.preferences', '{"quality":"low"}');
    });
  }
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
  } finally {
    await guest.close();
  }
});
