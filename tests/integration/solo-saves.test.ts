import { expect, test } from 'vitest';
import { playableVehicles, settings } from '@game/content';
import {
  createProfile,
  settleGarage,
  type GarageCommand,
  type GarageReceipt,
} from '@game/core';
import { createSoloSaves } from '../../apps/client/src/scenes/solo-saves.ts';

function storage() {
  const receipts = new Map<string, GarageReceipt>();
  let profile = createProfile('solo', settings.economy);
  return {
    get profile() {
      return profile;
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
  const repair = saves.afterDamage(() =>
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
  const result = () => saves.afterDamage(async () => db.profile);
  expect(await result()).toBe('unavailable');
  unavailable = false;
  expect(await result()).toMatchObject({
    credits: 3000 - settings.economy.evacuationCost,
    garage: { mx5: { hp: 100 } },
  });
});
