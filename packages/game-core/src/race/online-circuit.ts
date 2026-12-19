import type { RaceSettings, RoadPose } from '@game/content';
import type { Circuit } from '../tracks/circuit.ts';
import { createCircuitRace, type RaceResult } from './circuit-race.ts';

interface Point {
  x: number;
  y?: number;
  z: number;
}

interface Entrant {
  id: string;
  name: string;
  vehicleId: string;
  position: Point;
}

export interface OnlineResult extends RaceResult {
  id: string;
  name: string;
  vehicleId: string;
  place: number | null;
}

export function createOnlineCircuit(
  circuit: Circuit,
  rules: RaceSettings,
  tickRate: number
) {
  type Phase = 'free-drive' | 'countdown' | 'racing' | 'results';
  const activation = createCircuitRace(circuit, rules, tickRate);
  const racers = new Map<
    string,
    {
      name: string;
      vehicleId: string;
      grid: number;
      race: ReturnType<typeof createCircuitRace>;
      position: Point;
    }
  >();
  const countdownTicks = Math.round(rules.countdownSeconds * tickRate);
  const timeoutTicks = Math.round(rules.timeoutSeconds * tickRate);
  const waitTicks = Math.round(rules.finishWaitSeconds * tickRate);
  let phase: Phase = 'free-drive';
  let ticks = 0;
  let deadline = timeoutTicks;
  let results: OnlineResult[] = [];

  function getResult(race: ReturnType<typeof createCircuitRace>) {
    const state = race.getState();
    return state.phase === 'results' ? state.result : undefined;
  }

  function finishIfDone() {
    if (ticks >= deadline) {
      for (const { race } of racers.values()) race.markDnf();
    }
    if ([...racers.values()].some(({ race }) => race.phase !== 'results'))
      return;
    results = [...racers]
      .map(([id, { name, vehicleId, grid, race }]) => ({
        ...getResult(race)!,
        id,
        name,
        vehicleId,
        grid,
      }))
      .sort(
        (a, b) =>
          (a.totalSeconds ?? Infinity) - (b.totalSeconds ?? Infinity) ||
          (a.status === 'finished' ? a.elapsedSeconds - b.elapsedSeconds : 0) ||
          a.grid - b.grid
      )
      .map(
        (
          {
            id,
            name,
            vehicleId,
            status,
            completedLaps,
            elapsedSeconds,
            penaltySeconds,
            totalSeconds,
          },
          index
        ) => ({
          id,
          name,
          vehicleId,
          status,
          completedLaps,
          elapsedSeconds,
          penaltySeconds,
          totalSeconds,
          place: status === 'finished' ? index + 1 : null,
        })
      );
    phase = 'results';
  }

  function clear() {
    racers.clear();
    results = [];
    phase = 'free-drive';
  }

  return {
    get phase() {
      return phase;
    },
    get results(): readonly OnlineResult[] {
      return results;
    },
    get size() {
      return racers.size;
    },
    get elapsedSeconds() {
      return phase === 'countdown' ? 0 : ticks / tickRate;
    },
    get remainingSeconds() {
      if (phase === 'countdown') return (countdownTicks - ticks) / tickRate;
      return phase === 'racing' ? (deadline - ticks) / tickRate : 0;
    },
    inStartZone: activation.canStart,
    stateOf(id: string) {
      return racers.get(id)?.race.getState();
    },
    gridOf(id: string) {
      return racers.get(id)?.grid;
    },
    start(entrants: readonly Entrant[]): Map<string, RoadPose> | undefined {
      if (
        phase !== 'free-drive' ||
        entrants.length < 2 ||
        entrants.length > circuit.spawnPoints.length ||
        new Set(entrants.map(({ id }) => id)).size !== entrants.length ||
        entrants.some(({ position }) => !activation.canStart(position))
      )
        return;
      const poses = new Map<string, RoadPose>();
      entrants.forEach(({ id, name, vehicleId, position }, grid) => {
        const race = createCircuitRace(circuit, rules, tickRate);
        poses.set(id, race.start(position, grid)!);
        racers.set(id, { name, vehicleId, grid, race, position });
      });
      phase = 'countdown';
      ticks = 0;
      deadline = timeoutTicks;
      return poses;
    },
    step(move: (id: string) => readonly [Point, Point]) {
      if (phase !== 'countdown' && phase !== 'racing') return;
      ticks++;
      for (const [id, entrant] of racers) {
        const { race, position } = entrant;
        if (race.phase === 'results') continue;
        const [before, after] =
          phase === 'racing' ? move(id) : [position, position];
        entrant.position = after;
        race.step(before, after);
        if (getResult(race)?.status === 'finished') {
          deadline = Math.min(deadline, ticks + waitTicks);
        }
      }
      if (phase === 'countdown') {
        if (ticks === countdownTicks) {
          phase = 'racing';
          ticks = 0;
        }
      } else {
        finishIfDone();
      }
    },
    withdraw(id: string) {
      if (phase === 'countdown') {
        if (racers.delete(id) && racers.size < 2) clear();
      } else if (phase === 'racing' && racers.has(id)) {
        racers.get(id)!.race.markDnf();
        finishIfDone();
      }
    },
    reset(id: string) {
      return racers.get(id)?.race.reset();
    },
    positions() {
      const ranked = [...racers].flatMap(([id, { race, position, grid }]) => {
        const state = race.getState();
        if (state.phase === 'results' && state.result.status === 'finished') {
          return [
            {
              id,
              grid,
              progress: Infinity,
              distance: state.result.totalSeconds!,
            },
          ];
        }
        if (state.phase !== 'racing') return [];
        return [
          {
            id,
            grid,
            progress:
              (state.lap - 1) * circuit.gates.length + state.passedGates,
            distance: Math.hypot(
              state.nextGate.position[0] - position.x,
              state.nextGate.position[2] - position.z
            ),
          },
        ];
      });
      ranked.sort(
        (a, b) =>
          b.progress - a.progress || a.distance - b.distance || a.grid - b.grid
      );
      return new Map(ranked.map(({ id }, index) => [id, index + 1]));
    },
    clearResults() {
      if (phase === 'results') clear();
    },
  };
}
