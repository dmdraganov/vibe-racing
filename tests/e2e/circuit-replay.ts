import { content, settings } from '@game/content';
import {
  buildRoadWorld,
  createCircuitRace,
  createFreeDrive,
  type DrivingInput,
} from '@game/core';

const config = content.circuits['bay-circuit'];
const circuit = buildRoadWorld(content.worlds['afterlight-bay'], config);
export const replayTicksPerFrame = 6;

// Generate a keyboard replay with a geometric target ahead of the car.
// The browser plays the inputs back through its normal keyboard handler.
export async function makeCircuitReplay(gridIndex = 0, reset = true) {
  const { physics, nitro } = settings;
  const { tickRate } = physics;
  const drive = await createFreeDrive(
    physics,
    circuit.area,
    content.vehicles.mx5.physics,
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
      const limit = turn > 0.2 ? 17 : 26;
      const input: DrivingInput = {
        throttle: state.speed < limit,
        brake: state.speed > limit + 1,
        steering: error > 0.047 ? 1 : error < -0.047 ? -1 : 0,
        handbrake: false,
        nitro: false,
      };
      frames.push(input);
      for (let tick = 0; tick < replayTicksPerFrame; tick++) {
        const previous = state;
        state = drive.step(input);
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
