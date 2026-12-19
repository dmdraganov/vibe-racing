import { expect, test } from '@playwright/test';

test('Сборка: смена режимов, старт по коду и возврат в меню', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.locator('#time-trial').click();
  await expect(page.locator('#race-message')).toHaveText('3', {
    timeout: 20_000,
  });
  await page.keyboard.press('Escape');
  await page.locator('#exit-drive').click();
  await expect(page.locator('#main-menu')).toBeVisible();
  await page.locator('#online-name').fill('Лена');
  await page.locator('#create-room').click();
  const code = page.locator('#room-code');
  await expect(code).toBeVisible({ timeout: 20_000 });
  const guest = await context.newPage();
  guest.on('pageerror', (error) => errors.push(error.message));
  await guest.goto('/');
  await guest.locator('#online-name').fill('Макс');
  await guest.locator('#join-code').fill(await code.innerText());
  await guest.locator('#join-room').click();
  await expect(guest.locator('#room-players li')).toHaveCount(2, {
    timeout: 20_000,
  });
  await page.bringToFront();
  await page.locator('#start-race').click();
  await expect(page.locator('#race-hud')).toBeVisible();
  await guest.bringToFront();
  await expect(guest.locator('#race-hud')).toBeVisible();
  await guest.close();
  await page.bringToFront();
  await expect(page.locator('#room-players li')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.locator('#exit-drive').click();
  await page.locator('#play').click();
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 20_000 });
  await expect(page.locator('#online-room')).toBeHidden();
  await expect(page.locator('#online-nametags span')).toHaveCount(0);
  await expect(page.locator('#race-hud')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  expect(errors).toEqual([]);
});
