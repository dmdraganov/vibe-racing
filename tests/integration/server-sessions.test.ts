import { settings } from '@game/content';
import { createProfile, idleDrivingInput } from '@game/core';
import {
  isVehicleReadyRevision,
  raceMessages,
  RacePlayerState,
} from '@game/protocol';
import { expect, test } from 'vitest';
import { DriverInput } from '../../apps/server/src/rooms/driver-input.ts';
import {
  ProfileSession,
  profileSessions,
} from '../../apps/server/src/rooms/race-profiles.ts';
import {
  PendingGrid,
  startGrid,
} from '../../apps/server/src/rooms/race-snapshot.ts';
import { settleGarageWrite } from '../../apps/server/src/modules/players/garage-command.ts';

test('один профиль занимает только одно место, запоздалый выход его не освобождает', async () => {
  const profile = createProfile('one-seat', settings.economy);
  const first = new ProfileSession(profile, null);
  const second = new ProfileSession(profile, null);
  const third = new ProfileSession(profile, null);
  try {
    await first.open(false);
    await expect(second.open(false)).rejects.toThrow('profile-in-use');
    second.close();
    await expect(third.open(false)).rejects.toThrow('profile-in-use');
    first.close();
    await second.open(false);
    first.close();
    await expect(third.open(false)).rejects.toThrow('profile-in-use');
  } finally {
    first.close();
    second.close();
    third.close();
  }
});

test('поздняя выплата меняет гараж в новой комнате без выдачи чужого номера заезда', async () => {
  const profile = createProfile('late-reward', settings.economy);
  const first = new ProfileSession(profile, 'guest');
  const second = new ProfileSession(profile, 'guest');
  const sent: unknown[] = [];
  const client = {
    send(type: unknown, data?: unknown) {
      sent.push({ type, data });
    },
  };
  try {
    await first.open(false);
    first.send(client);
    first.close();
    await second.open(false);
    second.send(client);
    sent.length = 0;
    const updated = {
      ...profile,
      credits: 5000,
      records: { 'bay-circuit:mx5:stock': 100 },
    };
    profileSessions.settled(updated);
    expect(second.garage.profile).toEqual(updated);
    expect(first.garage.profile).toEqual(profile);
    expect(sent).toEqual([
      { type: raceMessages.garageState, data: second.garage.message() },
    ]);
  } finally {
    first.close();
    second.close();
  }
});

test('повтор запроса ремонта в памяти использует исходные HP и текущий профиль', () => {
  const profile = createProfile('garage', settings.economy);
  const vehicleId = settings.economy.initialVehicle;
  profile.garage[vehicleId]!.hp = 60;
  const request = {
    kind: 'repair-request',
    vehicleId,
    hp: 60,
    allowed: true,
    eventId: 'repair',
  } as const;
  const result = settleGarageWrite(profile, request, undefined);
  if (typeof result === 'string') throw new Error(result);
  const duplicate = { ...request, allowed: false, hp: 100 };
  expect(settleGarageWrite(result.profile, duplicate, result.receipt)).toEqual(
    result
  );
  expect(settleGarageWrite(result.profile, duplicate, undefined)).toBe(
    'invalid'
  );
  expect(
    settleGarageWrite(
      result.profile,
      { ...duplicate, vehicleId: '370z' },
      result.receipt
    )
  ).toBe('conflict');
});

test('подтверждение готовности принимает только ревизию машины из снимка', () => {
  for (const invalid of [
    -1,
    0.1,
    2 ** 32,
    NaN,
    true,
    '1',
    null,
    { revision: 1 },
  ])
    expect(isVehicleReadyRevision(invalid)).toBe(false);
  expect(isVehicleReadyRevision(1)).toBe(true);
  expect(new RacePlayerState().vehicleReady).toBe(false);
});

test('старт у арки ждёт готовности, учитывает выход и исключает поздний вход', () => {
  const race = {
    phase: 'free-drive',
    inStartZone: ({ x }: { x: number }) => x === 0,
  } as const;
  function driver(changing: boolean, x: number) {
    const pose = {
      x,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      hp: 100,
      nitro: 0,
      nitroActive: false,
    };
    return {
      player: new RacePlayerState({ vehicleReady: true }),
      changing,
      drive: { getState: () => pose },
    };
  }
  const waiting = driver(true, 0);
  const drivers = new Map([
    ['host', driver(false, 0)],
    ['guest', driver(false, 0)],
    ['waiting', waiting],
    ['outside', driver(true, 100)],
  ]);
  expect(startGrid(race, drivers, 'host')).toEqual([]);
  waiting.changing = false;
  expect(startGrid(race, drivers, 'host').map(({ id }) => id)).toEqual([
    'host',
    'guest',
    'waiting',
  ]);
  expect(startGrid(race, drivers, 'outside')).toEqual([]);
  const host = drivers.get('host')!;
  host.player.vehicleReady = false;
  expect(startGrid(race, drivers, 'host')).toEqual([]);
  host.player.vehicleReady = true;
  waiting.player.vehicleReady = false;
  const pending = () =>
    new PendingGrid('host', startGrid(race, drivers, 'host'), 30_000);
  const grid = pending();
  drivers.set('late', driver(false, 0));
  expect(grid.check(race, drivers, 'host', 29_999)).toEqual({
    status: 'waiting',
    size: 3,
    ready: 2,
  });
  const expired = grid.check(race, drivers, 'host', 30_000);
  expect(
    expired.status === 'start' && expired.entrants.map(({ id }) => id)
  ).toEqual(['host', 'guest']);
  drivers.delete('late');
  drivers.delete('guest');
  expect(pending().check(race, drivers, 'host', 30_000).status).toBe(
    'cancelled'
  );
  expect(pending().check(race, drivers, 'waiting', 10).status).toBe(
    'cancelled'
  );
  const disconnected = pending();
  const both = pending();
  waiting.player.vehicleReady = true;
  expect(both.check(race, drivers, 'host', 1000).status).toBe('start');
  drivers.delete('waiting');
  expect(disconnected.check(race, drivers, 'host', 2000).status).toBe(
    'cancelled'
  );
});

test('ввод подтверждает шаги, сбрасывается по ревизии и при отпускании клавиш', () => {
  const player = new RacePlayerState();
  const input = new DriverInput(player);
  const throttle = { ...idleDrivingInput, throttle: true };
  const packet = {
    seq: 1,
    revision: player.revision,
    frames: [throttle, throttle],
  };
  input.receive(packet, 0);
  expect(input.next(1)).toEqual(throttle);
  expect(player.appliedSteps).toBe(1);
  input.clear();
  input.receive({ ...packet, seq: 2 }, 1);
  expect(input.next(2)).toEqual(idleDrivingInput);
  input.receive({ ...packet, revision: player.revision, seq: 2 }, 2);
  expect(input.next(3)).toEqual(throttle);
  input.receive({ revision: player.revision, seq: 3, frames: [] }, 3);
  expect(input.next(4)).toEqual(idleDrivingInput);
  expect(player.appliedSeq).toBe(3);
});
