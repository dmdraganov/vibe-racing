import { enqueueProfileWrite, retryWrite } from './profile-writes.ts';
import type { EventOutcome } from '@game/core';
import type { ProfileMessage } from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';

type SaveMessage = Extract<ProfileMessage, { raceId: number }>;

export interface RaceSaveProgress {
  message: SaveMessage;
  revision: number;
}

export class RaceSettlements {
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
      void enqueueProfileWrite(profileId, async () => {
        const result = await retryWrite(() => store.settle(profileId, outcome));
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
