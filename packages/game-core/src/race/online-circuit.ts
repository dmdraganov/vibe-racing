import type { RaceSettings, RoadPose } from '@game/content';
import type { Circuit } from '../tracks/circuit.ts';
import {
  createRacer,
  crossing,
  inStartZone,
  type Point,
  type RaceResult,
} from './circuit-race.ts';
import { createRaceClock, type RaceClock } from './clock.ts';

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
  const racers = new Map<
    string,
    {
      name: string;
      vehicleId: string;
      grid: number;
      race: ReturnType<typeof createRacer>;
      position: Point;
    }
  >();
  let clock: RaceClock | undefined;
  let results: OnlineResult[] = [];
  const finish = circuit.gates.at(-1)!;
  const canExpireInFirstFinishStep = rules.finishWaitSeconds * tickRate < 1;

  function eligible(position: Point) {
    return inStartZone(circuit, rules, position);
  }

  function classified(): OnlineResult[] {
    return [...racers]
      .flatMap(([id, { name, vehicleId, grid, race }]) =>
        race.result
          ? [{ grid, result: { ...race.result, id, name, vehicleId } }]
          : []
      )
      .sort(
        ({ result: a, grid: gridA }, { result: b, grid: gridB }) =>
          (a.totalSeconds ?? Infinity) - (b.totalSeconds ?? Infinity) ||
          (a.status === 'finished' ? a.elapsedSeconds - b.elapsedSeconds : 0) ||
          gridA - gridB
      )
      .map(({ result }, index) => ({
        ...result,
        place: result.status === 'finished' ? index + 1 : null,
      }));
  }

  function finishIfDone() {
    for (const { race } of racers.values()) if (!race.result) return;
    results = classified();
  }

  function clear() {
    racers.clear();
    results = [];
    clock = undefined;
  }

  return {
    get phase(): 'free-drive' | 'countdown' | 'racing' | 'results' {
      return results.length ? 'results' : (clock?.phase ?? 'free-drive');
    },
    get results(): readonly OnlineResult[] {
      return results;
    },
    get size() {
      return racers.size;
    },
    get elapsedSeconds() {
      return clock?.elapsedSeconds ?? 0;
    },
    get remainingSeconds() {
      return results.length ? 0 : (clock?.remainingSeconds ?? 0);
    },
    inStartZone: eligible,
    stateOf(id: string) {
      return racers.get(id)?.race.getState();
    },
    gridOf(id: string) {
      return racers.get(id)?.grid;
    },
    start(entrants: readonly Entrant[]): Map<string, RoadPose> | undefined {
      if (
        clock ||
        entrants.length < 2 ||
        entrants.length > circuit.spawnPoints.length ||
        new Set(entrants.map(({ id }) => id)).size !== entrants.length ||
        entrants.some(({ position }) => !eligible(position))
      )
        return;
      const poses = new Map<string, RoadPose>();
      clock = createRaceClock(rules, tickRate);
      for (const [grid, { id, name, vehicleId }] of entrants.entries()) {
        const pose = circuit.spawnPoints[grid]!;
        const [x, y, z] = pose.position;
        const race = createRacer(circuit, rules, clock, pose);
        poses.set(id, pose);
        racers.set(id, { name, vehicleId, grid, race, position: { x, y, z } });
      }
      return poses;
    },
    step(move: (id: string) => readonly [Point, Point]) {
      if (!clock || results.length || !clock.advance()) return;
      const moves: {
        race: ReturnType<typeof createRacer>;
        before: Point;
        after: Point;
      }[] = [];
      for (const [id, entrant] of racers) {
        const { race } = entrant;
        if (race.result) continue;
        const [before, after] = move(id);
        entrant.position = after;
        moves.push({ race, before, after });
      }
      if (canExpireInFirstFinishStep) {
        // A sub-step waiting period can expire in the leader's own step.
        const finishFraction = ({ before, after }: (typeof moves)[number]) => {
          if (after.hp === 0) return Infinity;
          const hit = crossing(finish, before, after);
          return hit?.forward ? hit.fraction : Infinity;
        };
        moves.sort((a, b) => finishFraction(a) - finishFraction(b));
      }
      for (const { race, before, after } of moves) {
        race.step(before, after);
      }
      if (clock.expired) {
        for (const { race } of moves) race.markDnf();
      }
      finishIfDone();
    },
    withdraw(id: string) {
      if (!clock || results.length) return;
      if (clock.phase === 'countdown') {
        if (racers.delete(id) && racers.size < 2) clear();
      } else {
        racers.get(id)?.race.markDnf();
        finishIfDone();
      }
    },
    reset(id: string) {
      const entrant = racers.get(id);
      const pose = entrant?.race.reset();
      if (entrant && pose) {
        const [x, y, z] = pose.position;
        entrant.position = { x, y, z };
      }
      return pose;
    },
    positions() {
      const finished = (results.length ? results : classified()).filter(
        ({ status }) => status === 'finished'
      );
      const ranked = [...racers].flatMap(([id, { race, position, grid }]) => {
        const state = race.getState();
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
      return new Map(
        [...finished, ...ranked].map(({ id }, index) => [id, index + 1])
      );
    },
    clearResults() {
      if (results.length) clear();
    },
  };
}
