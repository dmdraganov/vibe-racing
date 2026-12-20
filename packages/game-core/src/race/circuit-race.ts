import type { RaceSettings, RoadPose } from '@game/content';
import type { Circuit, RaceGate } from '../tracks/circuit.ts';

interface Point {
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

function crossing(gate: RaceGate, previous: Point, current: Point) {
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

export function createCircuitRace(
  circuit: Circuit,
  rules: RaceSettings,
  tickRate: number
) {
  const { gates, laps, spawnPoints, area } = circuit;
  const finish = gates[gates.length - 1]!;
  const countdownTicks = Math.round(rules.countdownSeconds * tickRate);
  const timeoutTicks = Math.round(rules.timeoutSeconds * tickRate);
  let phase: RaceState['phase'] = 'free-drive';
  let ticks = 0;
  let completedLaps = 0;
  let next = 0;
  let penaltySeconds = 0;
  let wrongWayUntil = 0;
  let recovery = spawnPoints[0]!;
  let result: RaceResult;

  function canStart({ x, y = 0, z }: Point) {
    return (
      phase === 'free-drive' &&
      Math.abs(y - finish.position[1]) <= 1 &&
      Math.hypot(x - finish.position[0], z - finish.position[2]) <=
        rules.activationRadius
    );
  }

  function end(status: RaceResult['status'], elapsedSeconds: number) {
    phase = 'results';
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
    get phase() {
      return phase;
    },
    getState(): RaceState {
      switch (phase) {
        case 'free-drive':
          return { phase };
        case 'countdown':
          return {
            phase,
            secondsRemaining: (countdownTicks - ticks) / tickRate,
          };
        case 'racing':
          return {
            phase,
            lap: completedLaps + 1,
            passedGates: next,
            nextGate: gates[next]!,
            elapsedSeconds: ticks / tickRate,
            penaltySeconds,
            wrongWay: ticks < wrongWayUntil,
          };
        case 'results':
          return { phase, result };
      }
    },
    canStart,
    start(at: Point, gridIndex = 0): RoadPose | undefined {
      const gridPose = spawnPoints[gridIndex];
      if (!gridPose || !canStart(at)) return;
      phase = 'countdown';
      ticks = completedLaps = next = penaltySeconds = wrongWayUntil = 0;
      recovery = gridPose;
      return recovery;
    },
    step(previous: Point, current: Point) {
      if (phase === 'countdown') {
        if (++ticks === countdownTicks) {
          phase = 'racing';
          ticks = 0;
        }
        return;
      }
      if (phase !== 'racing') return;

      ticks++;
      if (current.hp === 0) {
        end('dnf', ticks / tickRate);
        return;
      }
      const crossings = gates
        .map((gate) => crossing(gate, previous, current))
        .filter((hit) => hit !== undefined)
        .sort((a, b) => a.fraction - b.fraction);
      for (const { gate, fraction, forward } of crossings) {
        if (!forward) {
          wrongWayUntil = ticks + 2 * tickRate;
          continue;
        }
        if (gate !== gates[next]) continue;
        wrongWayUntil = 0;
        recovery = gate.respawn;
        if (gate === finish) {
          next = 0;
          if (++completedLaps === laps) {
            end('finished', (ticks - 1 + fraction) / tickRate);
            return;
          }
        } else {
          next++;
        }
      }
      if (ticks >= timeoutTicks) end('dnf', ticks / tickRate);
    },
    reset(): RoadPose | undefined {
      if (phase !== 'racing') return;
      penaltySeconds += rules.resetPenaltySeconds;
      wrongWayUntil = 0;
      return recovery;
    },
    markDnf() {
      if (phase === 'racing') end('dnf', ticks / tickRate);
    },
    leave(): RoadPose {
      phase = 'free-drive';
      return area.spawn;
    },
  };
}
