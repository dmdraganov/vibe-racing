/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { settings } from '@game/content';
import { raceOutcome, type EventOutcome } from '@game/core';
import { abortNextReceipt } from './profile-storage.ts';

type LocalProfiles = typeof import('../../apps/client/src/profiles/local.ts');

const modulePath = '/src/profiles/local.ts';
const initialCredits = settings.economy.initialCredits;
const drift = {
  eventId: 'drift-first',
  kind: 'drift',
  delta: 240,
  score: 1200,
} as const satisfies EventOutcome;
const pursuit = {
  eventId: 'pursuit-next',
  kind: 'pursuit',
  delta: -90,
  score: 0,
} as const satisfies EventOutcome;

function save(page: Page, outcome: EventOutcome) {
  return page.evaluate(
    async ({ path, outcome }) => {
      const { saveLocalOutcome }: LocalProfiles = await import(path);
      return saveLocalOutcome(outcome);
    },
    { path: modulePath, outcome }
  );
}

function load(page: Page) {
  return page.evaluate(async (path) => {
    const { loadLocalProfile }: LocalProfiles = await import(path);
    return loadLocalProfile();
  }, modulePath);
}

test.beforeEach(async ({ context }) => {
  await context.route(
    (url) => url.pathname.startsWith('/game/'),
    (route) => route.abort()
  );
});

test('две вкладки применяют одну попытку однократно даже после перезагрузки', async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  await Promise.all([page.goto('/'), other.goto('/')]);

  const [first, duplicate] = await Promise.all([
    save(page, drift),
    save(other, drift),
  ]);
  expect(first).toMatchObject({
    profile: { credits: initialCredits + drift.delta },
    receipt: { outcome: drift, delta: drift.delta },
  });
  expect(duplicate).toEqual(first);
  expect(await load(page)).toMatchObject({
    credits: initialCredits + drift.delta,
  });

  expect(await save(other, { ...drift, kind: 'pursuit' })).toBe('conflict');
  expect(await save(other, pursuit)).toMatchObject({
    receipt: { outcome: pursuit, delta: pursuit.delta },
  });
  await page.reload();
  expect(await save(page, drift)).toMatchObject({
    profile: { credits: initialCredits + drift.delta + pursuit.delta },
    receipt: { outcome: drift, balance: initialCredits + drift.delta },
  });
  expect(await save(page, pursuit)).toMatchObject({
    receipt: {
      outcome: pursuit,
      balance: initialCredits + drift.delta + pursuit.delta,
    },
  });
  expect(await load(page)).toMatchObject({
    credits: initialCredits + drift.delta + pursuit.delta,
  });
});

test('прерванная запись откатывает баланс и квитанцию; повтор применяет попытку однократно', async ({
  page,
}) => {
  await page.goto('/');
  await save(page, drift);
  const finish = raceOutcome(
    'race-first',
    settings.economy.initialVehicle,
    {
      status: 'finished',
      completedLaps: 2,
      elapsedSeconds: 100,
      penaltySeconds: 2,
      totalSeconds: 102,
    },
    false,
    null,
    settings.economy
  );

  await abortNextReceipt(page);
  expect(await save(page, finish)).toBe('unavailable');

  await page.reload();
  const rolledBack = await load(page);
  expect(rolledBack?.credits).toBe(initialCredits + drift.delta);
  expect(rolledBack?.records).toEqual({});
  const retry = await save(page, finish);
  expect(retry).toMatchObject({
    profile: { credits: initialCredits + drift.delta + finish.delta },
    receipt: { outcome: finish, delta: finish.delta, newRecord: true },
  });
  expect(await save(page, finish)).toEqual(retry);
  const profile = await load(page);
  expect(profile?.credits).toBe(initialCredits + drift.delta + finish.delta);
  expect(Object.values(profile?.records ?? {})).toEqual([102]);
});

test('отказ после старта сохраняет DNF и возвращает к арке', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#time-trial').click();
  await expect(page.locator('#course-guide')).toBeVisible({ timeout: 15_000 });
  await page.locator('#pause-drive').click();
  await page.locator('#abandon-race').click();

  await expect(page.locator('#start-race')).toBeVisible();
  const receipts = await page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open('afterlight-solo');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const read = db
            .transaction('receipts')
            .objectStore('receipts')
            .getAll();
          read.onsuccess = () => resolve(read.result);
          read.onerror = () => reject(read.error);
          db.close();
        };
      })
  );
  expect(receipts).toMatchObject([
    { delta: 0, outcome: { result: { status: 'dnf' } } },
  ]);
  expect(await load(page)).toMatchObject({ credits: initialCredits });
});
