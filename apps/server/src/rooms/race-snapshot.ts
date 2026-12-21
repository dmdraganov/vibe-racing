import type { createOnlineCircuit, FreeDrive } from '@game/core';
import {
  encodeCooldowns,
  RaceResultState,
  type RacePlayer,
  type RaceRoomSnapshot,
} from '@game/protocol';

type OnlineRace = ReturnType<typeof createOnlineCircuit>;
interface Driver {
  player: RacePlayer;
  drive: Pick<FreeDrive, 'snapshot' | 'getState'>;
  participant: boolean;
  changing: boolean;
}

export function startGrid(
  race: Pick<OnlineRace, 'phase' | 'inStartZone'>,
  drivers: ReadonlyMap<
    string,
    Pick<Driver, 'changing' | 'player'> & {
      drive: Pick<FreeDrive, 'getState'>;
    }
  >,
  host: string
) {
  if (race.phase !== 'free-drive') return [];
  const entrants = [];
  for (const [id, { player, drive, changing }] of drivers) {
    const position = drive.getState();
    if (!race.inStartZone(position)) continue;
    // The grid must include everyone at the arch, with a settled setup.
    if (changing) return [];
    entrants.push({
      id,
      name: player.name,
      vehicleId: player.vehicleId,
      position,
    });
  }
  return entrants.length >= 2 && entrants.some(({ id }) => id === host)
    ? entrants
    : [];
}

export function publishRace(
  state: RaceRoomSnapshot,
  race: OnlineRace,
  drivers: ReadonlyMap<string, Driver>
) {
  state.phase = race.phase;
  state.elapsedSeconds = race.elapsedSeconds;
  state.remainingSeconds = race.remainingSeconds;
  state.racerCount = race.size;
  state.canStart = startGrid(race, drivers, state.hostId).length > 0;
  const positions = race.positions();
  for (const [id, { player, drive, participant }] of drivers) {
    const progress = participant ? race.stateOf(id) : undefined;
    const { damageCooldowns, ...snapshot } = drive.snapshot();
    Object.assign(player.car, snapshot);
    player.car.cooldowns = encodeCooldowns(damageCooldowns);
    player.grid = participant ? (race.gridOf(id) ?? -1) : -1;
    player.status =
      progress?.phase === 'results' && race.phase === 'racing'
        ? 'waiting'
        : (progress?.phase ?? 'free-drive');
    player.position = participant ? (positions.get(id) ?? 0) : 0;
    if (progress?.phase === 'racing') {
      player.lap = progress.lap;
      player.passedGates = progress.passedGates;
      player.penaltySeconds = progress.penaltySeconds;
      player.wrongWay = progress.wrongWay;
    } else {
      player.lap = 0;
      player.passedGates = 0;
      player.penaltySeconds =
        progress?.phase === 'results' ? progress.result.penaltySeconds : 0;
      player.wrongWay = false;
    }
  }
  if (state.phase !== 'results') state.results.clear();
  else if (!state.results.length) {
    for (const result of race.results) {
      state.results.push(
        new RaceResultState({
          playerId: result.id,
          name: result.name,
          vehicleId: result.vehicleId,
          place: result.place ?? 0,
          completedLaps: result.completedLaps,
          elapsedSeconds: result.elapsedSeconds,
          penaltySeconds: result.penaltySeconds,
          totalSeconds: result.totalSeconds ?? 0,
        })
      );
    }
  }
}
