import type { RaceSettings, RoadPose } from '@game/content';
import type { Circuit, RaceGate } from '../tracks/circuit.ts';
import { createRaceClock, type RaceClock } from './clock.ts';

export interface Point {
  hp?: number;
  x: number;
  y?: number;
  z: number;
}

export interface RaceResult {
  status: 'finished' | 'dnf';
  completedLaps: number;
  elapsedSeconds: number;
  penaltySeconds: number;
  totalSeconds: number | null;
}

export type RaceState =
  | { phase: 'free-drive' }
  | { phase: 'countdown'; secondsRemaining: number }
  | {
      phase: 'racing';
      lap: number;
      passedGates: number;
      nextGate: RaceGate;
      elapsedSeconds: number;
      penaltySeconds: number;
      wrongWay: boolean;
    }
  | { phase: 'results'; result: RaceResult };

export function crossing(gate: RaceGate, previous: Point, current: Point) {
  const [x, y, z] = gate.position;
  const nx = Math.sin(gate.rotation);
  const nz = Math.cos(gate.rotation);
  const first = (previous.x - x) * nx + (previous.z - z) * nz;
  const last = (current.x - x) * nx + (current.z - z) * nz;
  // Give the plane to the forward side, so a sample on the plane counts once.
  if (first < 0 === last < 0) return;
  const fraction = first / (first - last);
  const startY = previous.y ?? 0;
  const hitY = startY + ((current.y ?? 0) - startY) * fraction;
  if (Math.abs(hitY - y) > 1) return;
  const hitX = previous.x + (current.x - previous.x) * fraction;
  const hitZ = previous.z + (current.z - previous.z) * fraction;
  if (Math.abs((hitX - x) * nz - (hitZ - z) * nx) > gate.width / 2) return;
  return { gate, fraction, forward: first < 0 };
}

export function inStartZone(
  { start }: Circuit,
  rules: RaceSettings,
  { x, y = 0, z }: Point
) {
  return (
    Math.abs(y - start.position[1]) <= 1 &&
    Math.hypot(x - start.position[0], z - start.position[2]) <=
      rules.activationRadius
  );
}

export function createRacer(
  circuit: Circuit,
  rules: RaceSettings,
  clock: RaceClock,
  gridPose: RoadPose
) {
  const { gates, laps } = circuit;
  const finish = gates[gates.length - 1]!;
  let completedLaps = 0;
  let next = 0;
  let penaltySeconds = 0;
  let wrongWayUntil = 0;
  let recovery = gridPose;
  let result: RaceResult | undefined;

  function end(status: RaceResult['status'], elapsedSeconds: number) {
    result = {
      status,
      completedLaps,
      elapsedSeconds,
      penaltySeconds,
      totalSeconds:
        status === 'finished' ? elapsedSeconds + penaltySeconds : null,
    };
  }

  return {
    get phase(): 'countdown' | 'racing' | 'results' {
      return result ? 'results' : clock.phase;
    },
    get result() {
      return result;
    },
    getState(): RaceState {
      if (result) return { phase: 'results', result };
      if (clock.phase === 'countdown')
        return { phase: 'countdown', secondsRemaining: clock.remainingSeconds };
      return {
        phase: 'racing',
        lap: completedLaps + 1,
        passedGates: next,
        nextGate: gates[next]!,
        elapsedSeconds: clock.elapsedSeconds,
        penaltySeconds,
        wrongWay: clock.tick < wrongWayUntil,
      };
    },
    step(previous: Point, current: Point) {
      if (current.hp === 0) {
        end('dnf', clock.elapsedSeconds);
        return;
      }
      const crossings = gates
        .map((gate) => crossing(gate, previous, current))
        .filter((hit) => hit !== undefined)
        .sort((a, b) => a.fraction - b.fraction);
      for (const { gate, fraction, forward } of crossings) {
        if (!clock.accepts(fraction)) break;
        if (!forward) {
          wrongWayUntil = clock.tick + 2 * clock.tickRate;
          continue;
        }
        if (gate !== gates[next]) continue;
        wrongWayUntil = 0;
        recovery = gate.respawn;
        if (gate === finish) {
          next = 0;
          if (++completedLaps === laps) {
            end('finished', clock.finish(fraction));
            return;
          }
        } else {
          next++;
        }
      }
    },
    reset(): RoadPose | undefined {
      if (result || clock.phase !== 'racing') return;
      penaltySeconds += rules.resetPenaltySeconds;
      wrongWayUntil = 0;
      return recovery;
    },
    markDnf() {
      if (!result && clock.phase === 'racing') end('dnf', clock.elapsedSeconds);
    },
  };
}

export function createCircuitRace(
  circuit: Circuit,
  rules: RaceSettings,
  tickRate: number
) {
  let attempt:
    { clock: RaceClock; racer: ReturnType<typeof createRacer> } | undefined;

  function canStart(at: Point) {
    return !attempt && inStartZone(circuit, rules, at);
  }

  return {
    get phase(): RaceState['phase'] {
      return attempt?.racer.phase ?? 'free-drive';
    },
    getState(): RaceState {
      return attempt?.racer.getState() ?? { phase: 'free-drive' };
    },
    canStart,
    start(at: Point, gridIndex = 0): RoadPose | undefined {
      const pose = circuit.spawnPoints[gridIndex];
      if (!pose || !canStart(at)) return;
      const clock = createRaceClock(rules, tickRate);
      attempt = { clock, racer: createRacer(circuit, rules, clock, pose) };
      return pose;
    },
    step(previous: Point, current: Point) {
      if (!attempt || attempt.racer.result || !attempt.clock.advance()) return;
      attempt.racer.step(previous, current);
      if (attempt.clock.expired) attempt.racer.markDnf();
    },
    reset() {
      return attempt?.racer.reset();
    },
    markDnf() {
      attempt?.racer.markDnf();
    },
    leave(): RoadPose {
      attempt = undefined;
      return circuit.area.spawn;
    },
  };
}
