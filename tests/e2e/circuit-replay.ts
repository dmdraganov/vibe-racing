import { setImmediate } from 'node:timers/promises';
import {
  content,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  advanceWeather,
  buildRoadWorld,
  createCircuitRace,
  createFreeDrive,
  createWeatherSchedule,
  environmentAt,
  type DrivingInput,
} from '@game/core';

const config = content.circuits['bay-circuit'];
const circuit = buildRoadWorld(content.worlds['afterlight-bay'], config);
export const replayTicksPerFrame = 6;
export const replayWeatherRandom = () => 0;

// Reverse into the facade, turn right towards the bay, then brake with
// both pedals. Durations are in six-tick keyboard frames.
export const stationReplay = { reverse: 20, right: 14, straight: 4, brake: 10 };

// Generate a keyboard replay with a geometric target ahead of the car.
// The browser plays the inputs back through its normal keyboard handler.
export async function makeCircuitReplay(
  gridIndex = 0,
  reset = true,
  startTick = settings.race.countdownSeconds * settings.physics.tickRate,
  vehicleId: VehicleId = 'mx5'
) {
  const { physics, nitro, environment } = settings;
  const { tickRate } = physics;
  const weather = createWeatherSchedule(
    environment,
    tickRate,
    replayWeatherRandom
  );
  let roomTick = startTick;
  const drive = await createFreeDrive(
    physics,
    circuit.area,
    playableVehicles[vehicleId].physics,
    nitro,
    content.surfaces[config.surface].grip
  );
  const race = createCircuitRace(circuit, settings.race, tickRate);
  const frames: DrivingInput[] = [];
  const wrapAngle = (angle: number) =>
    Math.atan2(Math.sin(angle), Math.cos(angle));
  const poses = Array.from(
    { length: Math.ceil(circuit.route.length) + 60 },
    (_, i) => circuit.route.at(i - 30)
  );
  const sample = (distance: number) =>
    poses[(Math.round(distance) % Math.round(circuit.route.length)) + 30]!;
  try {
    let state = drive.place(race.start(drive.getState(), gridIndex)!);
    for (
      let tick = 0;
      tick < settings.race.countdownSeconds * tickRate;
      tick++
    ) {
      race.step(state, state);
    }
    // Include a reset in the replay so the browser verifies the penalty on finish.
    if (reset) state = drive.place(race.reset()!);
    let station = -8;
    while (race.phase === 'racing') {
      let closest = Infinity;
      let nearest = station;
      for (
        let candidate = station - 6;
        candidate <= station + 12;
        candidate++
      ) {
        const [x, , z] = sample(candidate).position;
        const distance = Math.hypot(x - state.x, z - state.z);
        if (distance < closest) {
          closest = distance;
          nearest = candidate;
        }
      }
      station = nearest;
      const [x, , z] = sample(
        station + Math.max(5, state.speed * 0.53)
      ).position;
      const error = wrapAngle(Math.atan2(x - state.x, z - state.z) - state.yaw);
      const turn = Math.abs(
        wrapAngle(sample(station + 24).rotation - sample(station).rotation)
      );
      // The 30 m hairpin exceeds the wet grip at 17 m/s.
      const limit = turn > 0.6 ? 14 : turn > 0.2 ? 17 : 26;
      const input: DrivingInput = {
        throttle: state.speed < limit,
        brake: state.speed > limit + 1,
        steering: error > 0.047 ? 1 : error < -0.047 ? -1 : 0,
        handbrake: false,
        nitro: false,
      };
      frames.push(input);
      // On the test server several replays are prepared concurrently. Keep
      // processing sockets so spectator input doesn't arrive in a single burst.
      if (frames.length % 20 === 0) await setImmediate();
      for (let tick = 0; tick < replayTicksPerFrame; tick++) {
        const previous = state;
        advanceWeather(
          weather,
          ++roomTick,
          environment,
          tickRate,
          replayWeatherRandom
        );
        const { grip } = environmentAt(
          roomTick,
          weather,
          environment,
          tickRate
        );
        state = drive.step(input, grip);
        race.step(previous, state);
      }
    }
    const finish = race.getState();
    if (finish.phase !== 'results' || finish.result.status !== 'finished') {
      throw new Error(
        `Replay failed at ${station} m: ${JSON.stringify(finish)}`
      );
    }
    return { frames, result: finish.result };
  } finally {
    drive.dispose();
  }
}
