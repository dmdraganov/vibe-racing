import { content, settings } from '@game/content';
import { buildCircuit, createCircuitRace, type RaceGate } from '@game/core';
import { expect, test } from 'vitest';

const circuit = buildCircuit(content.circuits['bay-circuit']);
const { tickRate } = settings.physics;
const { countdownSeconds, timeoutSeconds, resetPenaltySeconds } = settings.race;
const [x, , z] = circuit.area.spawn.position;
const start = { x, z };

function setup() {
  return createCircuitRace(circuit, settings.race, tickRate);
}

function cross(gate: RaceGate, side = 0, reverse = false, distance = 1) {
  const [x, , z] = gate.position;
  const nx = Math.sin(gate.rotation);
  const nz = Math.cos(gate.rotation);
  const centerX = x + nz * side;
  const centerZ = z - nx * side;
  const offset = reverse ? -distance : distance;
  return [
    { x: centerX - nx * offset, z: centerZ - nz * offset },
    { x: centerX + nx * offset, z: centerZ + nz * offset },
  ] as const;
}

function launch(race = setup()) {
  expect(race.start(start)).toEqual(circuit.spawnPoints[0]);
  for (let tick = 0; tick < countdownSeconds * tickRate; tick++) {
    race.step(start, start);
  }
  return race;
}

test('событие доступно у старта, ворота и штрафы выключены до конца отсчёта', () => {
  const race = setup();
  expect(race.start({ x: x + 20, z })).toBeUndefined();
  expect(race.start(start)).toEqual(circuit.spawnPoints[0]);
  expect(race.getState()).toEqual({
    phase: 'countdown',
    secondsRemaining: countdownSeconds,
  });
  const fastCrossing = cross(circuit.gates[0]!, 0, false, 15);
  for (let tick = 1; tick < countdownSeconds * tickRate; tick++)
    race.step(...fastCrossing);
  expect(race.getState()).toMatchObject({
    phase: 'countdown',
    secondsRemaining: 1 / tickRate,
  });
  expect(race.reset()).toBeUndefined();
  race.step(...fastCrossing);
  expect(race.getState()).toMatchObject({
    phase: 'racing',
    passedGates: 0,
    elapsedSeconds: 0,
  });
});

test('учитывает только очередные ворота по ходу движения и в границах створа', () => {
  const race = launch();
  const [first, second] = circuit.gates;
  race.step(...cross(circuit.gates.at(-1)!)); // Start line is also the finish.
  race.step(...cross(second!));
  race.step(...cross(first!, first!.width / 2 + 0.1));
  expect(race.getState()).toMatchObject({ passedGates: 0, wrongWay: false });
  race.step(...cross(first!, 0, true));
  expect(race.getState()).toMatchObject({ passedGates: 0, wrongWay: true });
  race.step(...cross(first!, 0, false, 12));
  expect(race.getState()).toMatchObject({ passedGates: 1, wrongWay: false });
  race.step(...cross(first!));
  expect(race.getState()).toMatchObject({ passedGates: 1 });
  race.step(...cross(second!));
  expect(race.getState()).toMatchObject({ passedGates: 2 });
});

test('штрафной сброс сохраняет прогресс и ставит за последними зачтёнными воротами', () => {
  const race = launch();
  expect(race.reset()).toEqual(circuit.spawnPoints[0]);
  race.step(...cross(circuit.gates[0]!));
  race.step(...cross(circuit.gates[2]!));
  const pose = race.reset()!;
  expect(pose).toEqual(circuit.gates[0]!.respawn);
  const [x, , z] = pose.position;
  race.step({ x, z }, { x, z });
  expect(race.getState()).toMatchObject({
    passedGates: 1,
    penaltySeconds: 2 * resetPenaltySeconds,
  });
});

test('проезд под верхними воротами не даёт прогресс, а сброс сохраняет их уровень', () => {
  const first = circuit.gates[0]!;
  const elevated: RaceGate = {
    ...first,
    position: [first.position[0], 8, first.position[2]],
    respawn: {
      ...first.respawn,
      position: [first.respawn.position[0], 8, first.respawn.position[2]],
    },
  };
  const race = launch(
    createCircuitRace(
      { ...circuit, gates: [elevated, ...circuit.gates.slice(1)] },
      settings.race,
      tickRate
    )
  );
  const [before, after] = cross(elevated);
  race.step(before, after);
  expect(race.getState()).toMatchObject({ passedGates: 0 });
  race.step({ ...before, y: 8 }, { ...after, y: 8 });
  expect(race.getState()).toMatchObject({ passedGates: 1 });
  expect(race.reset()).toEqual(elevated.respawn);
});

test('первый финиш переключает круг, второй фиксирует результат и повтор начинается с нуля', () => {
  const race = launch();
  for (const gate of circuit.gates) race.step(...cross(gate));
  expect(race.getState()).toMatchObject({
    phase: 'racing',
    lap: 2,
    passedGates: 0,
  });
  expect(race.reset()).toEqual(circuit.gates.at(-1)!.respawn);
  for (const gate of circuit.gates) race.step(...cross(gate));
  const elapsedSeconds = (circuit.laps * circuit.gates.length - 0.5) / tickRate;
  expect(race.getState()).toEqual({
    phase: 'results',
    result: {
      status: 'finished',
      completedLaps: circuit.laps,
      elapsedSeconds,
      penaltySeconds: resetPenaltySeconds,
      totalSeconds: elapsedSeconds + resetPenaltySeconds,
    },
  });
  expect(race.reset()).toBeUndefined();
  expect(race.leave()).toEqual(circuit.area.spawn);
  launch(race);
  expect(race.getState()).toMatchObject({
    phase: 'racing',
    lap: 1,
    passedGates: 0,
    penaltySeconds: 0,
    elapsedSeconds: 0,
  });
});

test('по истечении времени фиксируется DNF с пройденными кругами и штрафами', () => {
  const race = launch();
  for (const gate of circuit.gates) race.step(...cross(gate));
  race.reset();
  for (
    let tick = circuit.gates.length;
    tick < timeoutSeconds * tickRate - 1;
    tick++
  ) {
    race.step(start, start);
  }
  expect(race.phase).toBe('racing');
  race.step(start, start);
  expect(race.getState()).toEqual({
    phase: 'results',
    result: {
      status: 'dnf',
      completedLaps: 1,
      elapsedSeconds: timeoutSeconds,
      penaltySeconds: resetPenaltySeconds,
      totalSeconds: null,
    },
  });
});

test('без отсчёта первый шаг гоночный, общий лимит может закончиться внутри шага', () => {
  const rules = {
    ...settings.race,
    countdownSeconds: 0,
    timeoutSeconds: 0.5 / tickRate,
  };
  const finish = circuit.gates.at(-1)!;
  const race = createCircuitRace(
    { ...circuit, gates: [finish], laps: 1 },
    rules,
    tickRate
  );
  expect(race.start(start)).toEqual(circuit.spawnPoints[0]);
  expect(race.phase).toBe('racing');
  race.step(...cross(finish, 0, false, 1));
  expect(race.getState()).toMatchObject({
    phase: 'results',
    result: { status: 'finished', elapsedSeconds: rules.timeoutSeconds },
  });
  race.leave();
  race.start(start);
  race.step(start, start);
  expect(race.getState()).toMatchObject({
    phase: 'results',
    result: { status: 'dnf', elapsedSeconds: rules.timeoutSeconds },
  });
});
