import { isVehicleId, settings, upgradeOrder } from '@game/content';
import { stockVehicle } from '@game/core';
import { readGarageMessage, readGarageRequest } from '@game/protocol';
import { expect, test } from 'vitest';

function message() {
  return {
    status: 'ready',
    eventId: '',
    delta: 0,
    credits: 3000,
    ownedVehicles: ['mx5'],
    garage: { mx5: stockVehicle() },
    records: {},
  };
}

test('категории и пределы уровней запросов и снимков совпадают с каталогом', () => {
  const { upgrades } = settings.economy;
  expect([...upgradeOrder].sort()).toEqual(Object.keys(upgrades).sort());
  for (const category of upgradeOrder) {
    const max = upgrades[category].prices.length;
    const snapshot = message();
    for (const level of [-1, 0, 1, 1.5, max, max + 1, NaN, Infinity]) {
      const request = {
        eventId: 'upgrade-1',
        kind: 'upgrade',
        vehicleId: 'mx5',
        category,
        level,
      };
      const valid = Number.isInteger(level) && level >= 0 && level <= max;
      expect(readGarageRequest(request, isVehicleId)).toEqual(
        valid && level > 0 ? request : null
      );
      snapshot.garage.mx5.levels[category] = level;
      expect(readGarageMessage(snapshot, isVehicleId)).toEqual(
        valid ? snapshot : null
      );
    }
  }
});

test('снимок гаража копирует только известные уровни и список машин', () => {
  const snapshot = message();
  Object.assign(snapshot.garage.mx5.levels, { extra: 1 });
  const parsed = readGarageMessage(snapshot, isVehicleId);
  snapshot.garage.mx5.levels.engine = 2;
  snapshot.ownedVehicles.length = 0;
  expect(parsed).toEqual(message());
});
