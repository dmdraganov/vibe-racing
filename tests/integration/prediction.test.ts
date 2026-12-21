import { content, settings } from '@game/content';
import {
  buildCircuit,
  createFreeDrive,
  createProfile,
  createWeatherSchedule,
  environmentAt,
  idleDrivingInput,
  setupKey,
  tuneVehicle,
} from '@game/core';
import {
  RacePlayerState,
  RaceRoomState,
  type InputPacket,
} from '@game/protocol';
import { bindVehicleSync } from '../../apps/client/src/network/vehicle-sync.ts';
import { expect, test } from 'vitest';
import {
  createPrediction,
  createRemoteInterpolation,
} from '../../apps/client/src/network/prediction.ts';

test.each(Object.values(content.vehicles))(
  '$id: при коррекции ввод повторяется с погодой каждого неподтверждённого тика',
  async ({ id, physics }) => {
    const config = content.circuits['bay-circuit'];
    const circuit = buildCircuit(config);
    const create = () =>
      createFreeDrive(
        settings.physics,
        circuit.area,
        physics,
        settings.nitro,
        content.surfaces[config.surface].grip
      );
    const [local, server] = await Promise.all([create(), create()]);
    try {
      const packets: InputPacket[] = [];
      const prediction = createPrediction(local, (packet) =>
        packets.push(packet)
      );
      const player = new RacePlayerState();
      player.vehicleId = id;
      Object.assign(player.car, server.snapshot());
      const {
        environment,
        physics: { tickRate },
      } = settings;
      const weather = createWeatherSchedule(environment, tickRate, () => 0);
      let tick = weather.startTick + weather.durationTicks / 2;
      const grip = () =>
        environmentAt(++tick, weather, environment, tickRate).grip;
      prediction.reconcile(player, tick, weather);
      const throttle = { ...idleDrivingInput, throttle: true };
      const turn = { ...throttle, steering: 1 as const };
      prediction.step(throttle);
      prediction.step(turn);
      prediction.step(turn);
      expect(packets[0]?.frames).toEqual([throttle, turn]);
      // The packet reaches the server ten ticks after the original snapshot.
      tick += 10;
      server.step(throttle, grip());
      player.appliedSeq = 1;
      player.appliedSteps = 1;
      Object.assign(player.car, server.snapshot());
      prediction.reconcile(player, tick, weather);
      server.step(turn, grip());
      server.step(turn, grip());
      expect(local.snapshot()).toEqual(server.snapshot());
      prediction.step(turn);
      server.step(turn, grip());
      expect(local.snapshot()).toEqual(server.snapshot());
      player.revision++;
      server.place(circuit.spawnPoints[1]!);
      Object.assign(player.car, server.snapshot());
      prediction.reconcile(player, tick, weather);
      expect(local.snapshot()).toEqual(server.snapshot());
      expect(prediction.sample(0).snap).toBe(true);
    } finally {
      local.dispose();
      server.dispose();
    }
  }
);

test('соперник интерполируется через короткий поворот и сразу переносится при сбросе', () => {
  const path = createRemoteInterpolation(60);
  path.push(10, 0, { x: 0, y: 0, z: 0, yaw: Math.PI - 0.1 }, 0);
  path.push(18, 0, { x: 8, y: 4, z: 0, yaw: -Math.PI + 0.1 }, 100);
  const between = path.sample(100 + ((7.2 - 4) * 1000) / 60)!;
  expect(between.x).toBeCloseTo(4);
  expect(between.y).toBeCloseTo(2);
  expect(between.yaw).toBeCloseTo(Math.PI);
  path.push(19, 1, { x: -40, y: 8, z: 30, yaw: 0 }, 120);
  expect(path.sample(120)).toMatchObject({ x: -40, y: 8, z: 30, yaw: 0 });
});

test('задержка снимка не откатывает движение соперника и не мешает сбросу', () => {
  const path = createRemoteInterpolation(60);
  const push = (tick: number, now: number, revision = 0, x = tick) =>
    path.push(tick, revision, { x, y: 0, z: 0, yaw: 0 }, now);
  push(92, -130);
  push(96, -65);
  push(100, 0);
  const before = path.sample(100)!.x;
  expect(before).toBeCloseTo(98.8);
  push(104, 100);
  expect(path.sample(100)!.x).toBe(before);
  expect(path.sample(116)!.x).toBeGreaterThan(before);
  expect(path.sample(500)!.x).toBe(104);
  push(108, 501, 1, -10);
  push(107, 502);
  expect(path.sample(502)!.x).toBe(-10);
});

test.each(['garage', 'snapshot'])(
  'смена тюнинга: сначала %s, применяется последний совместимый снимок',
  async (first) => {
    const circuit = buildCircuit(content.circuits['bay-circuit']);
    const profile = createProfile('driver', settings.economy);
    const state = profile.garage.mx5!;
    state.levels.engine = 1;
    const model = content.vehicles.mx5;
    const tuned = tuneVehicle(
      model,
      settings.nitro,
      state.levels,
      settings.economy
    );
    const drive = (config: typeof tuned) =>
      createFreeDrive(
        settings.physics,
        circuit.area,
        config.physics,
        config.nitro,
        1
      );
    const original = await drive({
      physics: model.physics,
      nitro: settings.nitro,
    });
    const replacement = await drive(tuned);
    const room = new RaceRoomState();
    const player = new RacePlayerState();
    player.vehicleId = 'mx5';
    room.players.set('local', player);
    const controller = new AbortController();
    const packets: InputPacket[] = [];
    const prediction = createPrediction(original, (packet) =>
      packets.push(packet)
    );
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    let installed = false;
    const sync = bindVehicleSync(
      'local',
      'mx5',
      prediction,
      controller.signal,
      async () => {
        await loading;
        return { drive: replacement, tuned };
      },
      () => {
        installed = true;
      },
      () => {
        throw new Error('Failed to install drive');
      }
    );
    try {
      sync.snapshot(room);
      expect(sync.ready).toBe(true);
      if (first === 'garage') sync.garage(profile);
      player.setup = setupKey(state.levels);
      player.revision++;
      player.car.x = 5;
      sync.snapshot(room);
      expect(sync.ready).toBe(false);
      if (first === 'snapshot') sync.garage(profile);
      player.car.x = 10;
      room.tick += 4;
      sync.snapshot(room);
      prediction.step(idleDrivingInput);
      prediction.step(idleDrivingInput);
      expect(original.getState().x).toBe(0);
      expect(packets).toEqual([]);
      release();
      await loading;
      await Promise.resolve();
      expect(installed).toBe(true);
      expect(sync.ready).toBe(true);
      expect(replacement.getState().x).toBe(10);
      player.car.cooldowns = 'invalid';
      player.car.x = 20;
      sync.snapshot(room);
      expect(sync.ready).toBe(false);
      expect(replacement.getState().x).toBe(10);
      player.car.cooldowns = '';
      sync.snapshot(room);
      expect(sync.ready).toBe(true);
      expect(replacement.getState().x).toBe(20);
    } finally {
      controller.abort();
      original.dispose();
      replacement.dispose();
    }
  }
);
