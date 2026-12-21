import { isVehicleId, type VehicleId } from '@game/content';
import {
  setupKey,
  type FreeDrive,
  type PlayerProfile,
  type VehicleState,
  type tuneVehicle,
} from '@game/core';
import type { RaceRoomSnapshot } from '@game/protocol';
import type { createPrediction } from './prediction.ts';

type Vehicle = { id: VehicleId; setup: string };

// Public snapshots and the private garage can arrive in either order. The
// current drive stays alive for display while a replacement is being built.
export function bindVehicleSync(
  localId: string,
  initial: VehicleId,
  prediction: ReturnType<typeof createPrediction>,
  signal: AbortSignal,
  load: (
    id: VehicleId,
    state: VehicleState
  ) => Promise<{ drive: FreeDrive; tuned: ReturnType<typeof tuneVehicle> }>,
  install: (
    drive: FreeDrive,
    vehicle: Vehicle,
    tuned: ReturnType<typeof tuneVehicle>
  ) => void,
  failed: () => void
) {
  let active: Vehicle = { id: initial, setup: 'stock' };
  let latest: RaceRoomSnapshot | undefined;
  let profile: PlayerProfile | undefined;
  let loading = false;
  let ready = false;

  function matches({ id, setup }: Vehicle) {
    const player = latest?.players.get(localId);
    return player?.vehicleId === id && player.setup === setup;
  }

  function sync() {
    if (signal.aborted || !latest) return;
    const player = latest.players.get(localId);
    if (player && matches(active)) {
      ready = prediction.reconcile(player, latest.tick, latest.weather);
      if (!ready) prediction.suspend();
      return;
    }

    ready = false;
    prediction.suspend();
    if (loading || !player || !isVehicleId(player.vehicleId)) return;
    const id = player.vehicleId;
    const setup = player.setup;
    const state = profile?.garage[id];
    if (!state || setupKey(state.levels) !== setup) return;
    loading = true;
    void load(id, state)
      .then(({ drive: next, tuned }) => {
        loading = false;
        if (signal.aborted || !matches({ id, setup })) {
          next.dispose();
          if (!ready) sync();
          return;
        }
        active = { id, setup };
        install(next, active, tuned);
        prediction.replaceDrive(next);
        sync();
      })
      .catch(() => {
        loading = false;
        if (!signal.aborted) failed();
      });
  }

  return {
    get ready() {
      return ready;
    },
    snapshot(state: RaceRoomSnapshot) {
      latest = state;
      sync();
    },
    garage(next: PlayerProfile) {
      profile = next;
      if (!ready) sync();
    },
  };
}
