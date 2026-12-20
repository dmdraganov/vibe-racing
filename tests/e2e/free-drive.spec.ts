import { expect, test } from '@playwright/test';
import { playableVehicles, settings } from '@game/content';
import { createProfile, recordKey } from '@game/core';
import { chooseCar, seedGarage } from './garage.ts';

test.use({
  viewport: { width: 900, height: 560 },
});

test('выбор машины, отмена и повторный вход без сервера', async ({ page }) => {
  test.setTimeout(60_000);
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.goto('/');
  await expect(page.locator('#selected-car')).toHaveText(
    playableVehicles.mx5.name
  );
  await page.locator('#choose-car').click();
  const options = page.locator('#garage-options button');
  await expect(page.locator('#garage-options button:visible')).toHaveCount(1);
  await page.locator('#garage-tabs [value="shop"]').click();
  await expect(options).toHaveCount(5);
  for (const { name } of Object.values(playableVehicles)) {
    const option = options.filter({ hasText: name });
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#preview-message')).toBeEmpty();
    await expect(page.locator('#garage canvas')).toHaveAttribute(
      'aria-busy',
      'false'
    );
  }
  await options.filter({ hasText: playableVehicles['370z'].name }).click();
  await expect(page.locator('#garage-quote')).toContainText('Не хватает');
  await expect(page.locator('#garage-purchase:disabled')).toHaveCount(1);
  await expect(page.locator('#garage [value="select"]')).toBeHidden();
  await page.keyboard.press('Escape');

  const profile = createProfile('solo', settings.economy);
  profile.credits = playableVehicles['370z'].price;
  await seedGarage(page, profile);
  await page.locator('#choose-car').click();
  await page.locator('#garage-tabs [value="shop"]').click();
  await options.filter({ hasText: playableVehicles['370z'].name }).click();
  await page.locator('#garage-purchase').click();
  await expect(page.locator('#garage-balance')).toHaveText('Баланс: 0 кр.');
  await page.locator('#garage [value="select"]').click();
  await expect(page.locator('#selected-car')).toHaveText(
    playableVehicles['370z'].name
  );
  await page.locator('#choose-car').click();
  await options.filter({ hasText: playableVehicles.mx5.name }).click();
  await page.keyboard.press('Escape');
  await page.locator('#play').click();
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 20_000 });
  await expect(page.locator('#drive-car')).toHaveText(
    playableVehicles['370z'].name
  );
  await page.keyboard.press('Escape');
  await page.locator('#exit-drive').click();
  await expect(page.locator('#selected-car')).toHaveText(
    playableVehicles['370z'].name
  );
  await chooseCar(page, 'mx5');
  await page.locator('#time-trial').click();
  await expect(page.locator('#drive-car')).toHaveText(
    playableVehicles.mx5.name
  );
  await expect(page.locator('#race-hud')).toBeVisible();
});

test('тюнинг сохраняет уровень, баланс и отдельный рекорд', async ({
  page,
}) => {
  await page.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
  await page.goto('/');
  await expect(page.locator('#local-profile')).toHaveAttribute(
    'data-status',
    'ready'
  );
  const profile = createProfile('solo', settings.economy);
  profile.records[recordKey('mx5', settings.economy.routeId)] = 90;
  await seedGarage(page, profile);
  await page.reload();
  await expect(page.locator('#local-profile-record')).toContainText('1:30');
  await page.locator('#choose-car').click();
  const tuning = page.locator('#garage-tabs [value="tuning"]');
  await tuning.click();
  const categories = page.locator('#garage-upgrades button');
  await expect(categories).toHaveCount(7);
  for (let index = 6; index >= 0; index--) {
    await categories.nth(index).click();
    await expect(page.locator('#garage-specs')).toContainText('→');
  }
  await page.locator('#garage-purchase').click();
  await expect(categories.first()).toContainText('Двигатель 1/3');
  await expect(page.locator('#garage-purchase:disabled')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#local-profile-record')).toHaveText('—');
  await page.reload();
  const balance =
    settings.economy.initialCredits -
    settings.economy.upgrades.engine.prices[0];
  await expect(page.locator('#local-profile-balance')).toHaveText(
    balance.toLocaleString('ru')
  );
  await page.locator('#choose-car').click();
  await tuning.click();
  await expect(categories.first()).toContainText('Двигатель 1/3');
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

test(
  'свободная езда запускается без лобби и принимает управление',
  { tag: '@smoke' },
  async ({ page }) => {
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
    const controls = page.locator('#drive-controls');
    const dial = page.locator('#speed-arc');
    const boost = page.locator('#boost-arc');
    await expect(controls).toBeVisible();
    await expect(dial).toHaveAttribute('stroke-dashoffset', '100');
    await expect(boost).toHaveAttribute('stroke-dashoffset', '0');
    await expect(page.locator('#nitro-percent')).toHaveText('100%');
    const getSpeed = async () => Number(await speed.textContent());

    await page.keyboard.down('ArrowUp');
    await expect.poll(getSpeed, { timeout: 15_000 }).toBeGreaterThan(32);
    await expect(controls).toBeHidden();
    await expect(dial).not.toHaveAttribute('stroke-dashoffset', '100');
    await page.keyboard.down('Shift');
    await expect
      .poll(() => nitro.evaluate((element: HTMLMeterElement) => element.value))
      .toBeLessThan(97);
    await page.keyboard.up('Shift');
    await expect(boost).not.toHaveAttribute('stroke-dashoffset', '0');
    await expect(page.locator('#nitro-percent')).toHaveText(/^\d{1,2}%$/);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const pause = page.getByRole('dialog', { name: 'Пауза' });
    await expect(pause).toBeVisible();
    const pausedSpeed = await getSpeed();
    await page.keyboard.press('r');
    await expect(speed).toHaveText(String(pausedSpeed));
    await page.getByRole('button', { name: 'Продолжить' }).click();
    // The physical key is still held; resuming must not reapply the throttle.
    await expect.poll(getSpeed).toBeLessThan(Number(pausedSpeed));
    await page.keyboard.up('ArrowUp');
    await page.keyboard.press('r');
    await expect(speed).toHaveText('0');
    await expect(controls).toBeVisible();
    await expect(dial).toHaveAttribute('stroke-dashoffset', '100');
    await expect(canvas).toBeFocused();
    await page.setViewportSize({ width: 650, height: 480 });
    const [mapBounds, speedBounds] = await Promise.all([
      map.boundingBox(),
      speed.boundingBox(),
    ]);
    expect(mapBounds!.x + mapBounds!.width).toBeLessThan(speedBounds!.x);
    expect(speedBounds!.x).toBeGreaterThan(650 * 0.75);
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
  }
);
