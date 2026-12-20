import {
  content,
  isVehicleId,
  playableVehicles,
  settings,
} from '@game/content';
import { buildCircuit, createOnlineCircuit, type RaceGate } from '@game/core';
import { isInputPacket, readGarageRequest, readRaceJoin } from '@game/protocol';
import { expect, test } from 'vitest';

const circuit = buildCircuit(content.circuits['bay-circuit']);
const [x, , z] = circuit.area.spawn.position;
const start = { x, z };
const idle = () => [start, start] as const;
const tickRate = settings.physics.tickRate;
const entrants = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id,
  vehicleId: id === 'd' ? '370z' : 'm3-g80',
  position: start,
}));

function setup(count = 2) {
  const race = createOnlineCircuit(circuit, settings.race, tickRate);
  race.start(entrants.slice(0, count));
  for (let tick = 0; tick < settings.race.countdownSeconds * tickRate; tick++) {
    race.step(idle);
  }
  return race;
}

function cross(gate: RaceGate, before = 1, after = 1) {
  const [x, , z] = gate.position;
  const nx = Math.sin(gate.rotation);
  const nz = Math.cos(gate.rotation);
  return [
    { x: x - nx * before, z: z - nz * before },
    { x: x + nx * after, z: z + nz * after },
  ] as const;
}

test('вход проверяет версию, имя и доступность машины в игровом каталоге', () => {
  const version = settings.contentVersion;
  const join = (value: unknown) => readRaceJoin(value, version, isVehicleId);
  const base = { name: ' Лев ', contentVersion: version };
  for (const vehicleId of Object.keys(playableVehicles)) {
    expect(join({ ...base, vehicleId, physics: {} })).toEqual({
      name: 'Лев',
      contentVersion: version,
      vehicleId,
    });
  }
  expect(join({ ...base, vehicleId: 'mx5', contentVersion: version - 1 })).toBe(
    'content-version'
  );
  expect(join({ ...base, name: ' ', vehicleId: 'mx5' })).toBe('player-name');
  expect(join(base)).toBe('vehicle-id');
  for (const vehicleId of [null, 1, {}, '', 'sport', ' mx5', '__proto__']) {
    expect(join({ ...base, vehicleId })).toBe('vehicle-id');
  }
});

test('онлайн принимает только корректные пакеты управления', () => {
  const frame = {
    throttle: true,
    brake: false,
    steering: 0,
    handbrake: false,
    nitro: false,
  };
  const packet = { seq: 1, revision: 3, frames: [frame, frame] };
  expect(isInputPacket(packet)).toBe(true);
  expect(isInputPacket({ ...packet, frames: [] })).toBe(true);
  for (const seq of [0, -1, NaN, 1.1, Infinity, 2 ** 32, '1']) {
    expect(isInputPacket({ ...packet, seq })).toBe(false);
  }
  for (const steering of [NaN, -2, Infinity, '0', 0.1]) {
    expect(
      isInputPacket({ ...packet, frames: [frame, { ...frame, steering }] })
    ).toBe(false);
  }
  expect(isInputPacket({ ...packet, frames: [frame] })).toBe(false);
  expect(isInputPacket({ ...packet, frames: new Array(2) })).toBe(false);
});

test('запрос гаража не задаёт деньги, урон и характеристики', () => {
  const command = {
    eventId: 'request-1',
    vehicleId: 'mx5',
    kind: 'upgrade',
    category: 'engine',
    level: 1,
  };
  expect(
    readGarageRequest({ ...command, credits: 9999, price: 0 }, isVehicleId)
  ).toEqual(command);
  for (const change of [
    { kind: 'damage', damage: 25 },
    { vehicleId: 'sport' },
    { eventId: '' },
    { category: '__proto__' },
    { level: 0 },
    { level: 1.5 },
    { level: 4 },
    { level: NaN },
  ])
    expect(
      readGarageRequest({ ...command, ...change }, isVehicleId)
    ).toBeNull();
  expect(
    readGarageRequest(
      { ...command, kind: 'repair', hp: 99, speed: 0, position: [0, 0, 0] },
      isVehicleId
    )
  ).toEqual({
    kind: 'repair',
    vehicleId: 'mx5',
    eventId: 'request-1',
  });
});

test('нулевой HP на шаге финиша исключает место и не прерывает гонку соперника', () => {
  const race = setup();
  for (let lap = 0; lap < circuit.laps; lap++) {
    for (const gate of circuit.gates) {
      const last = lap === circuit.laps - 1 && gate === circuit.gates.at(-1);
      race.step((id) => {
        const [before, after] = cross(gate);
        if (last && id === 'b') return idle();
        return [before, { ...after, hp: last ? 0 : 100 }];
      });
    }
  }
  expect(race.phase).toBe('racing');
  expect(race.stateOf('a')).toMatchObject({
    phase: 'results',
    result: { status: 'dnf', completedLaps: 1 },
  });
  race.step(() => cross(circuit.gates.at(-1)!));
  expect(race.results.map(({ id, place }) => [id, place])).toEqual([
    ['b', 1],
    ['a', null],
  ]);
});

test('общий отсчёт отменяется, если остаётся один игрок', () => {
  const race = createOnlineCircuit(circuit, settings.race, tickRate);
  expect(race.start(entrants.slice(0, 1))).toBeUndefined();
  expect([...race.start(entrants.slice(0, 2))!.values()]).toEqual(
    circuit.spawnPoints.slice(0, 2)
  );
  expect(race.reset('a')).toBeUndefined();
  race.withdraw('a');
  expect(race.phase).toBe('free-drive');
  expect(race.stateOf('b')).toBeUndefined();
  expect(race.start(entrants)?.size).toBe(4);
});

test('четыре участника получают места по итоговому времени, порядку финиша и решётке', () => {
  const race = setup(4);
  expect(race.reset('a')).toEqual(circuit.spawnPoints[0]);
  expect(race.stateOf('b')).toMatchObject({ penaltySeconds: 0 });
  race.withdraw('d');
  for (let lap = 0; lap < circuit.laps; lap++) {
    for (const gate of circuit.gates) {
      race.step((id) => (id === 'a' ? cross(gate, 1, 2) : cross(gate)));
    }
  }
  expect(race.results.map(({ id, place }) => [id, place])).toEqual([
    ['b', 1],
    ['c', 2],
    ['a', 3],
    ['d', null],
  ]);
  expect(race.results[2]).toMatchObject({
    vehicleId: 'm3-g80',
    penaltySeconds: settings.race.resetPenaltySeconds,
    completedLaps: 2,
  });
  expect(race.results[3]).toMatchObject({
    id: 'd',
    vehicleId: '370z',
    status: 'dnf',
  });
  expect(race.results[2]!.elapsedSeconds).toBeLessThan(
    race.results[0]!.elapsedSeconds
  );
  race.withdraw('b');
  expect(race.results[0]?.status).toBe('finished');
  race.clearResults();
  expect(race.start(entrants)?.size).toBe(4);
  expect(race.results).toHaveLength(0);
});

test('после финиша включается ожидание, по истечении времени фиксируется DNF', () => {
  const race = setup();
  for (let lap = 0; lap < circuit.laps; lap++) {
    for (const gate of circuit.gates) {
      race.step((id) => (id === 'a' ? cross(gate) : idle()));
    }
  }
  expect(race.phase).toBe('racing');
  expect(race.remainingSeconds).toBe(settings.race.finishWaitSeconds);
  race.withdraw('a');
  for (let tick = 1; tick < settings.race.finishWaitSeconds * tickRate; tick++)
    race.step(idle);
  expect(race.phase).toBe('racing');
  race.step(idle);
  expect(race.results.map(({ id, status }) => [id, status])).toEqual([
    ['a', 'finished'],
    ['b', 'dnf'],
  ]);
});

test('общий лимит завершает гонку, даже если никто не финишировал', () => {
  const race = setup();
  for (let tick = 0; tick < settings.race.timeoutSeconds * tickRate; tick++)
    race.step(idle);
  expect(race.phase).toBe('results');
  expect(
    race.results.every(
      ({ status, place }) => status === 'dnf' && place === null
    )
  ).toBe(true);
});
