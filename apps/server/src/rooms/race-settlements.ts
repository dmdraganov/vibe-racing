import { setTimeout as delay } from 'node:timers/promises';
import type { EventOutcome } from '@game/core';
import type { ProfileMessage } from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';

type SaveMessage = Extract<ProfileMessage, { raceId: number }>;

export interface RaceSaveProgress {
  message: SaveMessage;
  revision: number;
}

const retryDelaysMs = [250, 1_000, 4_000];

async function settle(
  store: NonNullable<typeof profiles>,
  profileId: string,
  outcome: EventOutcome
) {
  let result = await store.settle(profileId, outcome);
  for (const delayMs of retryDelaysMs) {
    if (result !== 'unavailable') break;
    await delay(delayMs);
    result = await store.settle(profileId, outcome);
  }
  return result;
}

export class RaceSettlements {
  private readonly pending = new Map<string, Promise<void>>();
  private readonly latest = new Map<string, RaceSaveProgress>();
  private latestRaceId = 0;
  private revision = 0;
  private readonly publish: (
    profileId: string,
    progress: RaceSaveProgress
  ) => void;

  constructor(
    publish: (profileId: string, progress: RaceSaveProgress) => void
  ) {
    this.publish = publish;
  }

  get version() {
    return this.revision;
  }

  latestFor(profileId: string) {
    return this.latest.get(profileId);
  }

  save(raceId: number, outcomes: ReadonlyMap<string, EventOutcome>) {
    const store = profiles;
    if (!store) return;
    this.latestRaceId = raceId;
    this.latest.clear();
    for (const [profileId, outcome] of outcomes) {
      this.update(profileId, { status: 'saving', raceId });
      // Keep writes for this profile in race order. Jobs outlive the room clock.
      const task = Promise.resolve(this.pending.get(profileId)).then(
        async () => {
          const result = await settle(store, profileId, outcome);
          if (typeof result === 'string') {
            this.update(profileId, { status: result, raceId });
          } else {
            this.update(profileId, {
              status: 'saved',
              raceId,
              credits: result.profile.credits,
              delta: result.receipt.delta,
              nightBonus: outcome.kind === 'race' ? outcome.nightBonus : 0,
              newRecord: result.receipt.newRecord,
              records: result.profile.records,
            });
          }
        }
      );
      this.pending.set(profileId, task);
      void task.then(() => {
        if (this.pending.get(profileId) === task)
          this.pending.delete(profileId);
      });
    }
  }

  private update(profileId: string, message: SaveMessage) {
    const progress = { message, revision: ++this.revision };
    if (message.raceId === this.latestRaceId)
      this.latest.set(profileId, progress);
    this.publish(profileId, progress);
  }
}
