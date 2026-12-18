import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 900, height: 560 },
});

test('настройки сохраняются, каналы звука и масштаб меняются в игре', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  // Sample the real final mix, including the browser's audio clock and gain ramps.
  await page.addInitScript(() => {
    const connect = GainNode.prototype.connect;
    GainNode.prototype.connect = new Proxy(connect, {
      apply(target, source: GainNode, args) {
        if (args[0] === source.context.destination) {
          const meter = source.context.createAnalyser();
          source.connect(meter);
          const data = new Float32Array(meter.fftSize);
          window.readMix = () => {
            meter.getFloatTimeDomainData(data);
            return Math.max(...data) - Math.min(...data);
          };
        }
        return Reflect.apply(target, source, args);
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByLabel('Низкая').check();
  await page.locator('#music').fill('0');
  await page.locator('#master').fill('65');
  await page.getByText('Готово').click();
  await page.reload();
  await page.locator('#play').click();
  const width = () =>
    page
      .locator('#drive-canvas')
      .evaluate((node: HTMLCanvasElement) => node.width);
  const level = () => page.evaluate(() => window.readMix());
  await expect.poll(width).toBe(630);
  await expect.poll(level).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await expect.poll(level).toBeLessThan(0.0001);
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(page.locator('#master')).toHaveValue('65');
  await expect(page.locator('#music')).toHaveValue('0');
  await page.getByLabel('Высокая').check();
  await expect.poll(width).toBe(900);
  await page.locator('#effects').fill('0');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeLessThan(0.0001);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByLabel('Средняя').check();
  await expect.poll(width).toBe(765);
  await page.locator('#music').fill('80');
  await page.getByText('Готово').click();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByLabel('Без звука').check();
  await page.getByText('Готово').click();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeLessThan(0.0001);
});

declare global {
  interface Window {
    readMix: () => number;
  }
}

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
