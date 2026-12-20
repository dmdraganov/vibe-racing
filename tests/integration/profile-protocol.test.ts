import { isVehicleId, settings } from '@game/content';
import { stockVehicle } from '@game/core';
import {
  readGarageMessage,
  readProfileMessage,
  readRaceJoin,
} from '@game/protocol';
import { expect, test } from 'vitest';

test('клиент принимает только согласованный гараж с допустимыми HP и уровнями', () => {
  const car = stockVehicle();
  const message = {
    status: 'ready',
    eventId: '',
    delta: 0,
    credits: 3000,
    ownedVehicles: ['mx5'],
    garage: { mx5: car },
    records: {},
  };
  expect(
    readGarageMessage({ ...message, token: 'private' }, isVehicleId)
  ).toEqual(message);
  for (const change of [
    { ownedVehicles: ['mx5', 'mx5'] },
    { ownedVehicles: ['m3-g80'] },
    { garage: { mx5: { ...car, hp: 0 } } },
    { garage: { mx5: { ...car, hp: 101 } } },
    { garage: { mx5: { ...car, levels: { ...car.levels, engine: 4 } } } },
    { garage: { mx5: { ...car, levels: {} } } },
    { credits: -1 },
    { delta: 1 },
    { records: { 'bay-circuit:mx5:stock': Infinity } },
  ])
    expect(
      readGarageMessage({ ...message, ...change }, isVehicleId)
    ).toBeNull();
});

const token = '0123456789abcdef'.repeat(4);
const records = { 'bay-circuit:mx5:stock': 123.45 };

test('вход принимает необязательный токен сетевого профиля', () => {
  const options = {
    name: 'Лев',
    vehicleId: 'mx5',
    contentVersion: settings.contentVersion,
  };
  const join = (value: unknown) =>
    readRaceJoin(value, settings.contentVersion, isVehicleId);
  expect(join(options)).toEqual(options);
  expect(join({ ...options, profileToken: token })).toEqual({
    ...options,
    profileToken: token,
  });
  for (const profileToken of [
    token.toUpperCase(),
    token.slice(1),
    `${token.slice(1)}\n`,
    `${token}0`,
    '',
    null,
    1,
  ]) {
    expect(join({ ...options, profileToken })).toBe('profile-token');
  }
  expect(join({ ...options, contentVersion: options.contentVersion - 1 })).toBe(
    'content-version'
  );
});

test('личные сообщения читаются по статусу и копируют только поля протокола', () => {
  const ready = { status: 'ready', token, credits: 3_000, records };
  const saved = {
    status: 'saved',
    raceId: 1,
    credits: 2_500,
    delta: -500,
    nightBonus: 0,
    newRecord: false,
    records,
  };
  for (const message of [
    { status: 'offline' },
    ready,
    saved,
    { status: 'saving', raceId: 1 },
    { status: 'unavailable', raceId: 1 },
    { status: 'conflict', raceId: 1 },
  ]) {
    expect(readProfileMessage({ ...message, profileId: 'private' })).toEqual(
      message
    );
  }
  expect(readProfileMessage({ ...saved, token })).toEqual(saved);
});

test('личные сообщения отклоняют ошибочные токены, числа и словари рекордов', () => {
  const saved = {
    status: 'saved',
    raceId: 1,
    credits: 3_000,
    delta: 0,
    nightBonus: 0,
    newRecord: false,
    records,
  };
  for (const message of [
    null,
    [],
    { status: 'unknown', raceId: 1 },
    { status: 'ready', token: 'bad', credits: 0, records },
    { status: 'saving' },
    { ...saved, raceId: 0 },
    { ...saved, raceId: 2 ** 32 },
    { ...saved, delta: Infinity },
    { ...saved, delta: 1.5 },
    { ...saved, nightBonus: 50 },
    { ...saved, credits: -1 },
    { ...saved, credits: Number.MAX_SAFE_INTEGER + 1 },
    { ...saved, newRecord: 1 },
    { ...saved, records: [] },
    { ...saved, records: { mx5: -1 } },
    { ...saved, records: { mx5: 0 } },
    { ...saved, records: { mx5: '123' } },
    { ...saved, records: { mx5: NaN } },
  ]) {
    expect(readProfileMessage(message)).toBeNull();
  }
});
