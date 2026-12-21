import { expect } from '@playwright/test';
import { test } from './solo.ts';
import { defaultRace, playableVehicles, settings } from '@game/content';
import { createProfile, recordKey } from '@game/core';
import { chooseCar, seedGarage } from './garage.ts';
import { collectRenderingErrors } from './rendering-errors.ts';

test.use({
  viewport: { width: 900, height: 560 },
});

function deferredSignal() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('вкладки гаража доступны, пока готовится 3D', async ({ page }) => {
  const pending = deferredSignal();
  const requested = deferredSignal();
  await page.route('**/assets/textures/garage.env', async (route) => {
    requested.resolve();
    await pending.promise;
    await route.continue();
  });
  try {
    await page.goto('/');
    await page.locator('#choose-car').click();
    await requested.promise;
    const garage = page.locator('#garage');
    await expect(garage.locator('#preview-message')).toHaveText(
      'Загрузка 3D-модели…'
    );
    await expect(garage.locator('canvas')).toHaveCSS('opacity', '0');
    await garage.getByRole('button', { name: 'Автосалон' }).click();
    await expect(garage.locator('#garage-options button')).toHaveCount(5);
    await page.keyboard.press('Escape');
    await expect(garage).toBeHidden();
  } finally {
    pending.resolve();
  }
  await page.locator('#choose-car').click();
  await expect(page.locator('#garage canvas')).toHaveCSS('opacity', '1', {
    timeout: 15_000,
  });
});

test('отсчёт начинается после перехода с экрана подготовки', async ({
  page,
}) => {
  const pending = deferredSignal();
  const requested = deferredSignal();
  await page.route('**/assets/textures/bay.env', async (route) => {
    requested.resolve();
    await pending.promise;
    await route.continue();
  });
  try {
    await page.goto('/');
    await expect(page.locator('#menu-car canvas')).toHaveCSS('opacity', '1');
    const firstFrame = await page
      .locator('#time-trial')
      .evaluate(async (button: HTMLButtonElement) => {
        button.click();
        await new Promise<number>(requestAnimationFrame);
        return {
          covered: !!document
            .elementFromPoint(innerWidth / 2, innerHeight / 2)
            ?.closest('#drive-transition'),
          preview: !!document.querySelector('#menu-car[data-rendered]'),
        };
      });
    expect(firstFrame).toEqual({ covered: true, preview: true });
    await requested.promise;
    await expect(page.locator('#drive-transition')).toBeVisible();
    await expect(page.locator('#transition-mode')).toHaveText('Заезд на время');
    await expect(page.locator('#transition-status')).toHaveText(
      'Bay Circuit · Подготовка трассы'
    );
    await expect(page.locator('#drive-canvas')).toBeHidden();
    await expect(page.locator('#main-menu')).toBeVisible();
  } finally {
    pending.resolve();
  }
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 15_000 });
  await expect(page.locator('#drive-transition')).toBeHidden();
  await expect(page.locator('#race-message')).toHaveText('3');
});

test('задержка GLB не открывает заезд с временной машиной и не расходует отсчёт', async ({
  page,
}) => {
  const pending = deferredSignal();
  const requested = deferredSignal();
  await page.route('**/assets/vehicles/mx5/*.glb', async (route) => {
    requested.resolve();
    await pending.promise;
    await route.continue();
  });
  try {
    await page.goto('/');
    await page.locator('#time-trial').press('Enter');
    await requested.promise;
    await expect(page.locator('#free-drive')).toHaveAttribute(
      'data-loading',
      ''
    );
    // Cross the old 1200 ms substitution deadline while the model is blocked.
    await page.waitForTimeout(1800);
    await expect(page.locator('#drive-transition')).toBeVisible();
    await expect(page.locator('#drive-canvas')).toBeHidden();
    await expect(page.locator('#race-message')).not.toHaveText('3');
  } finally {
    pending.resolve();
  }
  await expect(page.locator('#drive-canvas')).toBeFocused({ timeout: 15_000 });
  await expect(page.locator('#race-message')).toHaveText('3');
});

test('при отказе всех GLB заезд возвращает в меню с ошибкой модели', async ({
  page,
}) => {
  await page.route('**/assets/vehicles/mx5/*.glb', (route) =>
    route.fulfill({ status: 404 })
  );
  await page.goto('/');
  await page.locator('#time-trial').press('Enter');
  await expect(page.locator('#drive-error')).toContainText(
    'модель автомобиля',
    { timeout: 15_000 }
  );
  await expect(page.locator('#drive-transition')).toBeHidden();
  await expect(page.locator('#time-trial')).toBeEnabled();
});

test('предпросмотр остаётся доступен при ошибке карты освещения', async ({
  page,
}) => {
  const failed: string[] = [];
  const errors = collectRenderingErrors(page);
  await page.route('**/assets/textures/*.env', (route) => {
    failed.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 404 });
  });
  await page.goto('/');
  await expect(page.locator('#menu-car canvas')).toHaveAttribute(
    'aria-busy',
    'false',
    { timeout: 15000 }
  );
  await page.locator('#choose-car').click();
  await expect(page.locator('#garage canvas')).toHaveAttribute(
    'aria-busy',
    'false',
    { timeout: 15000 }
  );
  expect(failed).toEqual([
    '/assets/textures/studio.env',
    '/assets/textures/garage.env',
  ]);
  expect(errors).toEqual([]);
});

test('гараж загружает ближайший доступный LOD и повторно использует его', async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route('**/assets/vehicles/370z/*.glb', (route) => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    return path.endsWith('lod0.glb')
      ? route.fulfill({ status: 404 })
      : route.continue();
  });
  await page.goto('/');
  await expect(page.locator('#menu-car canvas')).toHaveAttribute(
    'aria-busy',
    'false'
  );
  await page.locator('#choose-car').click();
  await page.locator('#garage-tabs [value="shop"]').click();
  const preview = page.locator('#garage canvas');
  const options = page.locator('#garage-options button');
  for (const id of ['370z', 'mx5', '370z'] as const) {
    await options.filter({ hasText: playableVehicles[id].name }).click();
    await expect(preview).toHaveAttribute('aria-busy', 'false');
  }
  // The missing LOD0 may recover. The successful LOD1 stays cached.
  expect(requests).toEqual([
    playableVehicles['370z'].model,
    '/assets/vehicles/370z/370z-lod1.glb',
    playableVehicles['370z'].model,
  ]);
});

test('выбор машины, отмена и повторный вход без сервера', async ({ page }) => {
  test.setTimeout(60_000);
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
  await page.goto('/');
  await expect(page.locator('#local-profile')).toHaveAttribute(
    'data-status',
    'ready'
  );
  const profile = createProfile('solo', settings.economy);
  profile.records[recordKey('mx5', defaultRace.id)] = 90;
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
  const errors = collectRenderingErrors(page);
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
  await page.getByRole('radio', { name: 'Низкая' }).check();
  await expect(page.locator('#render-scale')).toHaveValue('100');
  await page.getByRole('button', { name: 'Звук', exact: true }).click();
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
  await expect.poll(width).toBe(900);
  await expect.poll(level).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await expect.poll(level).toBeLessThan(0.0001);
  await page.getByRole('button', { name: 'Настройки' }).click();
  await expect(page.getByRole('radio', { name: 'Низкая' })).toBeChecked();
  await page.locator('#render-scale').fill('70');
  await page.locator('#brightness').fill('50');
  await expect(page.locator('#drive-canvas')).toHaveCSS(
    'filter',
    'brightness(0.5)'
  );
  await expect(page.locator('#preferences')).toHaveCSS('filter', 'none');
  await expect.poll(width).toBe(630);
  await page.getByRole('radio', { name: 'Высокая' }).check();
  await expect.poll(width).toBe(630);
  await page.getByRole('button', { name: 'Звук', exact: true }).click();
  await expect(page.locator('#master')).toHaveValue('65');
  await expect(page.locator('#music')).toHaveValue('0');
  await page.locator('#effects').fill('0');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pause-menu')).toBeVisible();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeLessThan(0.0001);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('radio', { name: 'Средняя' }).check();
  await expect.poll(width).toBe(630);
  await page.locator('#render-scale').fill('85');
  await expect.poll(width).toBe(765);
  await expect(page.locator('#resolution')).toContainText('765 × 476');
  await page.locator('#fps-limit').selectOption('30');
  await page.locator('#show-fps').check();
  await expect(page.locator('#fps-counter')).toHaveText(/\d+ FPS/);
  await page.getByRole('button', { name: 'Звук', exact: true }).click();
  await page.locator('#music').fill('80');
  await page.getByText('Готово').click();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeGreaterThan(0.005);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Настройки' }).click();
  await page.getByRole('button', { name: 'Звук', exact: true }).click();
  await page.getByLabel('Без звука').check();
  await page.getByText('Готово').click();
  await page.locator('#resume-drive').click();
  await expect.poll(level).toBeLessThan(0.0001);
  expect(errors).toEqual([]);
});

test('старый профиль получает 100%, ручная графика и масштаб сохраняются независимо', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem(
      'afterlight.preferences',
      '{"quality":"low","master":46}'
    )
  );
  await page.reload();
  const open = page.getByRole('button', { name: 'Настройки' });
  const scale = page.locator('#render-scale');
  const cars = page.locator('#graphics-cars');
  const brightness = page.locator('#brightness');
  const flashes = page.locator('#graphics-flashes');
  const reflections = page.locator('#graphics-reflections');
  const bloom = page.locator('#graphics-bloom');
  await open.click();
  await expect(page.getByRole('radio', { name: 'Низкая' })).toBeChecked();
  await expect(scale).toHaveValue('100');
  await scale.fill('125');
  await brightness.fill('115');
  await expect(page.locator('#menu-car')).toHaveCSS(
    'filter',
    /^brightness\(1\.15\) drop-shadow\(/
  );
  await flashes.selectOption('off');
  await expect(page.getByRole('radio', { name: 'Низкая' })).toBeChecked();
  await cars.selectOption('high');
  await expect(reflections).toHaveValue('low');
  await reflections.selectOption('medium');
  await bloom.selectOption('on');
  await expect(page.locator('#graphics-environment')).toHaveValue('low');
  await page.locator('#fps-limit').selectOption('30');
  await page.locator('#show-fps').check();
  await page.reload();
  await open.click();
  await expect(page.locator('#quality-summary')).toContainText(
    'Пользовательские'
  );
  await expect(scale).toHaveValue('125');
  await expect(cars).toHaveValue('high');
  await expect(brightness).toHaveValue('115');
  await expect(page.locator('.garage-stage canvas')).toHaveCSS(
    'filter',
    'brightness(1.15)'
  );
  await expect(flashes).toHaveValue('off');
  await expect(bloom).toHaveValue('on');
  await expect(reflections).toHaveValue('medium');
  await expect(page.locator('#graphics-shadows')).toHaveValue('off');
  await page.getByRole('radio', { name: 'Средняя' }).check();
  await expect(cars).toHaveValue('medium');
  await expect(bloom).toHaveValue('off');
  await expect(brightness).toHaveValue('115');
  await expect(flashes).toHaveValue('off');
  await expect(scale).toHaveValue('125');
  await expect(page.locator('#fps-limit')).toHaveValue('30');
  await expect(page.locator('#show-fps')).toBeChecked();
  await page.locator('#reset-graphics').click();
  await expect(page.locator('#drive-canvas')).toHaveCSS('filter', 'none');
  await expect(page.locator('#menu-car')).toHaveCSS('filter', /^drop-shadow\(/);
  await expect(brightness).toHaveValue('100');
  await expect(flashes).toHaveValue('normal');
  await expect(scale).toHaveValue('100');
  await expect(page.locator('#master')).toHaveValue('46');
});

declare global {
  interface Window {
    readMix: () => number;
  }
}

test(
  'свободная езда запускается без обращения к игровому серверу и принимает управление',
  { tag: '@smoke' },
  async ({ page }) => {
    test.setTimeout(60_000);
    const gameRequests: string[] = [];
    await page.route(
      (url) => url.pathname.startsWith('/game/'),
      (route) => {
        gameRequests.push(route.request().url());
        return route.abort();
      }
    );
    await page.goto('/');
    await expect(page.locator('#selected-car')).toHaveText(/\S/);
    await page.getByRole('button', { name: 'Свободная езда' }).click();
    const canvas = page.locator('#drive-canvas');
    await expect(canvas).toBeFocused();
    await expect(
      page.getByRole('heading', { name: 'Afterlight Bay' })
    ).toBeVisible();
    const map = page.getByRole('img', { name: 'Мини-карта Afterlight Bay' });
    await expect(map).toBeVisible();
    expect(gameRequests).toEqual([]);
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
