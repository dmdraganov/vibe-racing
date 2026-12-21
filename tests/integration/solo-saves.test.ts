import { expect, test } from 'vitest';
import { playableVehicles, settings } from '@game/content';
import {
  createProfile,
  driftOutcome,
  settleEvent,
  settleGarage,
  type EventOutcome,
  type EventReceipt,
  type GarageCommand,
  type GarageReceipt,
} from '@game/core';
import { createSoloSaves } from '../../apps/client/src/scenes/solo-saves.ts';

function storage() {
  const receipts = new Map<string, GarageReceipt>();
  const outcomes = new Map<string, EventReceipt>();
  let profile = createProfile('solo', settings.economy);
  return {
    get profile() {
      return profile;
    },
    async saveOutcome(outcome: EventOutcome) {
      const saved = settleEvent(
        profile,
        outcome,
        outcomes.get(outcome.eventId),
        settings.economy
      );
      if (typeof saved !== 'string') {
        profile = saved.profile;
        outcomes.set(outcome.eventId, saved.receipt);
      }
      return saved;
    },
    async save(command: GarageCommand) {
      const saved = settleGarage(
        profile,
        command,
        receipts.get(command.eventId),
        playableVehicles,
        settings.economy
      );
      if (typeof saved !== 'string') {
        profile = saved.profile;
        receipts.set(command.eventId, saved.receipt);
      }
      return saved;
    },
  };
}

const hit = { kind: 'damage', vehicleId: 'mx5', damage: 35 } as const;

test('выход повторяет несохранённые удары в порядке столкновений', async () => {
  const db = storage();
  let unavailable = true;
  const saves = createSoloSaves(async (command) =>
    unavailable ? 'unavailable' : db.save(command)
  );
  for (const eventId of ['first', 'second', 'third']) {
    await saves.damage({ ...hit, eventId });
  }
  await saves.damage({ ...hit, eventId: 'fourth', damage: 8 });
  unavailable = false;
  await saves.finish();
  expect(db.profile.garage.mx5?.hp).toBe(92);
  expect(db.profile.credits).toBe(3000 - settings.economy.evacuationCost);
});

test('ремонт и следующий удар ждут сохранения предыдущего урона', async () => {
  const db = storage();
  const saves = createSoloSaves(db.save);
  const first = saves.damage({ ...hit, eventId: 'first' });
  const repair = saves.afterPending(() =>
    db.save({ kind: 'repair', vehicleId: 'mx5', hp: 65, eventId: 'repair' })
  );
  const second = saves.damage({ ...hit, eventId: 'second' });
  await Promise.all([first, repair, second]);
  expect(db.profile.garage.mx5?.hp).toBe(65);
  expect(db.profile.credits).toBe(3000 - 35 * settings.economy.repairPerHp);
});

test('повтор после потери подтверждения списывает эвакуацию однократно до результата', async () => {
  const db = storage();
  let unavailable = false;
  const saves = createSoloSaves(async (command) => {
    const saved = await db.save(command);
    return unavailable ? 'unavailable' : saved;
  });
  for (const eventId of ['first', 'second']) {
    await saves.damage({ ...hit, eventId });
  }
  unavailable = true;
  expect(await saves.damage({ ...hit, damage: 30, eventId: 'last' })).toBe(
    'unavailable'
  );
  const result = () => saves.afterPending(async () => db.profile);
  expect(await result()).toBe('unavailable');
  unavailable = false;
  expect(await result()).toMatchObject({
    credits: 3000 - settings.economy.evacuationCost,
    garage: { mx5: { hp: 100 } },
  });
});

test('выход дожидается результата и повторяет запись после потери подтверждения', async () => {
  const db = storage();
  const reward = driftOutcome('finish', 100000, 'finished', settings.economy);
  const before = db.profile.credits;
  expect(reward.delta).toBeGreaterThan(0);
  let lost = true;
  const saves = createSoloSaves(db.save, async (outcome) => {
    const saved = await db.saveOutcome(outcome);
    if (!lost) return saved;
    lost = false;
    return 'unavailable';
  });
  const first = saves.outcome(reward);
  const exit = saves.finish();
  expect(await first).toBe('unavailable');
  expect(await exit).toBeUndefined();
  expect(db.profile.credits).toBe(before + reward.delta);
  expect(await saves.outcome({ ...reward })).toMatchObject({
    receipt: { balance: before + reward.delta },
  });
  expect(db.profile.credits).toBe(before + reward.delta);
});

test('новая попытка и урон остаются за несохранённым результатом до восстановления хранилища', async () => {
  const db = storage();
  let offline = true;
  const saves = createSoloSaves(db.save, async (outcome) =>
    offline ? 'unavailable' : db.saveOutcome(outcome)
  );
  const reward = driftOutcome('first', 100000, 'finished', settings.economy);
  const before = db.profile.credits;
  expect(await saves.outcome(reward)).toBe('unavailable');
  expect(await saves.damage({ ...hit, eventId: 'hit' })).toBe('unavailable');
  expect(await saves.outcome({ ...reward, eventId: 'again' })).toBe(
    'unavailable'
  );
  expect(await saves.finish()).toBe('unavailable');
  expect(db.profile.garage.mx5?.hp).toBe(100);
  offline = false;
  expect(await saves.finish()).toBeUndefined();
  expect(db.profile.garage.mx5?.hp).toBe(65);
  expect(db.profile.credits).toBe(before + 2 * reward.delta);
});
