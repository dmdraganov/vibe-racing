import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 900, height: 560 },
  launchOptions: {
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
});

test('свободная езда запускается без лобби и принимает управление', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('Лобби недоступно');
  await page.getByRole('button', { name: 'Свободная езда' }).click();
  const canvas = page.locator('#drive-canvas');
  await expect(canvas).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Afterlight Bay' })
  ).toBeVisible();
  const map = page.getByRole('img', { name: 'Мини-карта Afterlight Bay' });
  await expect(map).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Начать заезд' })
  ).toBeVisible();
  const speed = page.locator('#drive-speed');
  const nitro = page.locator('meter');
  const getSpeed = async () => Number(await speed.textContent());

  await page.keyboard.down('ArrowUp');
  await expect.poll(getSpeed, { timeout: 15_000 }).toBeGreaterThan(32);
  await page.keyboard.down('Shift');
  await expect
    .poll(() => nitro.evaluate((element: HTMLMeterElement) => element.value))
    .toBeLessThan(97);
  await page.keyboard.up('Shift');
  await page.keyboard.press('Escape');
  const pause = page.getByRole('dialog', { name: 'Пауза' });
  await expect(pause).toBeVisible();
  const pausedSpeed = await getSpeed();
  await page.keyboard.press('r');
  await expect(speed).toHaveText(String(pausedSpeed));
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('r');
  await expect(speed).toHaveText('0');
  await expect(canvas).toBeFocused();
  await page.setViewportSize({ width: 650, height: 480 });
  const [mapBounds, speedBounds] = await Promise.all([
    map.boundingBox(),
    speed.boundingBox(),
  ]);
  expect(mapBounds!.x + mapBounds!.width).toBeLessThan(speedBounds!.x);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Главное меню' }).click();

  await expect(
    page.getByRole('button', { name: 'Свободная езда' })
  ).toBeFocused();
  await expect(canvas).toBeHidden();
  await expect(map).toBeHidden();
  await page.getByRole('button', { name: 'Свободная езда' }).click();
  await expect(map).toBeVisible();
  await page.keyboard.press('e');
  await expect(page.locator('#race-message')).toHaveText('3');
});
