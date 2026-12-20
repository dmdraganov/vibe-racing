import { enqueueProfileWrite, retryWrite } from './profile-writes.ts';
import { playableVehicles, settings } from '@game/content';
import {
  settleGarage,
  type GarageCommand,
  type GarageReceipt,
  type PlayerProfile,
} from '@game/core';
import type { GarageMessage } from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';

// Keep damage, evacuation and purchases in simulation order, including
// writes that are still pending when the player leaves the room.
export class SessionGarage {
  profile: PlayerProfile;
  private readonly receipts = new Map<string, GarageReceipt>();
  private writes = 0;

  constructor(profile: PlayerProfile) {
    this.profile = profile;
  }

  get busy() {
    return this.writes > 0;
  }

  message(
    eventId = '',
    status: GarageMessage['status'] = 'ready',
    delta = 0
  ): GarageMessage {
    const { credits, ownedVehicles, garage, records } = this.profile;
    return { eventId, status, delta, credits, ownedVehicles, garage, records };
  }

  apply(command: GarageCommand) {
    this.writes++;
    return enqueueProfileWrite(this.profile.profileId, async () => {
      const { eventId } = command;
      const store = profiles;
      const result = store
        ? await retryWrite(() => store.garage(this.profile.profileId, command))
        : settleGarage(
            this.profile,
            command,
            this.receipts.get(eventId),
            playableVehicles,
            settings.economy
          );
      if (typeof result === 'string') return this.message(eventId, result);
      if (!profiles) this.receipts.set(eventId, result.receipt);
      this.profile = result.profile;
      return this.message(
        eventId,
        result.receipt.evacuated
          ? 'evacuated'
          : command.kind === 'repair'
            ? 'repaired'
            : 'ready',
        result.receipt.delta
      );
    }).finally(() => {
      this.writes--;
    });
  }
}
