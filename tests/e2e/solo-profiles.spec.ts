/// <reference lib="dom" />
import { expect, test, type Page } from '@playwright/test';
import { settings } from '@game/content';
import {
  raceOutcome,
  stockVehicle,
  type EventOutcome,
  type GarageCommand,
} from '@game/core';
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

function garage(page: Page, command: GarageCommand) {
  return page.evaluate(
    async ({ path, command }) => {
      const { saveLocalGarage }: LocalProfiles = await import(path);
      return saveLocalGarage(command);
    },
    { path: modulePath, command }
  );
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

test('IndexedDB v1 переносит рекорды MX-5 NA один раз и сохраняет гараж и квитанцию', async ({
  page,
}) => {
  await page.route('/seed', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
  );
  await page.goto('/seed');
  const outcome = raceOutcome(
    'na',
    'mx5',
    {
      status: 'finished',
      completedLaps: 2,
      elapsedSeconds: 100,
      penaltySeconds: 0,
      totalSeconds: 100,
    },
    false,
    null,
    settings.economy
  );
  const legacy = {
    profileId: 'solo',
    credits: initialCredits + outcome.delta,
    ownedVehicles: ['mx5'],
    garage: { mx5: { ...stockVehicle(), hp: 72 } },
    records: {
      'bay-circuit:mx5:stock': 100,
      'bay-circuit:mx5:1000000': 92,
      'hill:mx5:0100001': 85,
      'hill:gtr:stock': 80,
    },
  };
  const receipt = {
    outcome,
    delta: outcome.delta,
    balance: legacy.credits,
    newRecord: true,
  };
  await page.evaluate(
    ({ legacy, receipt }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('afterlight-solo', 1);
        open.onupgradeneeded = () => {
          open.result.createObjectStore('profiles').add(legacy, 'solo');
          open.result
            .createObjectStore('receipts')
            .add(receipt, [receipt.outcome.eventId, 'solo']);
        };
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          open.result.close();
          resolve();
        };
      }),
    { legacy, receipt }
  );
  const records = {
    'bay-circuit:mx5-na:stock': 100,
    'bay-circuit:mx5-na:1000000': 92,
    'hill:mx5-na:0100001': 85,
    'hill:gtr:stock': 80,
  };
  expect(await save(page, outcome)).toEqual({
    profile: { ...legacy, records },
    receipt,
  });
  const nd = {
    ...outcome,
    eventId: 'nd',
    result: { ...outcome.result, elapsedSeconds: 110, totalSeconds: 110 },
  };
  expect(await save(page, nd)).toMatchObject({ receipt: { newRecord: true } });
  expect((await load(page))?.records).toEqual({
    ...records,
    'bay-circuit:mx5:stock': 110,
  });
});

test('гараж P1.2 получает базовые машины; прерывание и повтор не удваивают списание', async ({
  page,
}) => {
  await page.goto('/');
  await save(page, drift);
  const legacy = {
    profileId: 'solo',
    credits: initialCredits + drift.delta,
    ownedVehicles: ['mx5', '350z'],
    records: { 'bay-circuit:mx5:stock': 120 },
  };
  await page.evaluate(
    (profile) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('afterlight-solo');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('profiles', 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          tx.objectStore('profiles').put(profile, 'solo');
          db.close();
        };
      }),
    legacy
  );
  const normalized = {
    ...legacy,
    ownedVehicles: ['mx5', '370z'],
    garage: { mx5: stockVehicle(), '370z': stockVehicle() },
  };
  expect(await load(page)).toEqual(normalized);
  const upgrade = {
    eventId: 'upgrade',
    kind: 'upgrade',
    vehicleId: '370z',
    category: 'engine',
    level: 1,
  } as const;
  expect(await garage(page, { ...upgrade, eventId: drift.eventId })).toBe(
    'conflict'
  );
  await abortNextReceipt(page);
  expect(await garage(page, upgrade)).toBe('unavailable');
  expect(await load(page)).toEqual(normalized);
  const first = await garage(page, upgrade);
  expect(first).toMatchObject({ receipt: { delta: -1500 } });
  expect(await save(page, { ...drift, eventId: upgrade.eventId })).toBe(
    'conflict'
  );
  const damage = {
    eventId: 'evacuate',
    vehicleId: '370z',
    kind: 'damage',
    damage: 100,
  } as const;
  const evacuated = await garage(page, damage);
  expect(evacuated).toMatchObject({
    receipt: { evacuated: true, delta: -800 },
  });
  await page.reload();
  expect(await garage(page, damage)).toEqual(evacuated);
  expect(await garage(page, upgrade)).toMatchObject({
    profile: {
      credits: legacy.credits - 2300,
      garage: {
        mx5: stockVehicle(),
        '370z': { hp: 100, levels: { engine: 1 } },
      },
      records: legacy.records,
    },
    receipt: { balance: legacy.credits - 1500 },
  });
  expect(await save(page, drift)).toMatchObject({
    receipt: { balance: legacy.credits },
  });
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
