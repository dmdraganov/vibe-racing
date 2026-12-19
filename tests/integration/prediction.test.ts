import { content, settings } from '@game/content';
import {
  buildCircuit,
  createFreeDrive,
  createWeatherSchedule,
  environmentAt,
  idleDrivingInput,
} from '@game/core';
import { RacePlayerState, type InputPacket } from '@game/protocol';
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
