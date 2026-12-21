import { enqueueProfileWrite, retryWrite } from './profile-writes.ts';
import type { EventOutcome } from '@game/core';
import { profiles } from '../modules/players/profiles.ts';
import { reportFailure } from '../diagnostics.ts';
import { profileSessions, type SaveMessage } from './race-profiles.ts';

type ResultStore = Pick<NonNullable<typeof profiles>, 'settle'>;

export class RaceSettlements {
  private readonly store: ResultStore | null;
  private readonly latest = new Map<string, SaveMessage>();
  private latestRaceId = 0;
  private readonly publish: (profileId: string, progress: SaveMessage) => void;

  constructor(
    publish: (profileId: string, progress: SaveMessage) => void,
    store: ResultStore | null = profiles
  ) {
    this.publish = publish;
    this.store = store;
  }

  latestFor(profileId: string) {
    return this.latest.get(profileId);
  }

  save(raceId: number, outcomes: ReadonlyMap<string, EventOutcome>) {
    const store = this.store;
    if (!store) return;
    this.latestRaceId = raceId;
    this.latest.clear();
    for (const [profileId, outcome] of outcomes) {
      this.update(profileId, { status: 'saving', raceId });
      void enqueueProfileWrite(profileId, async () => {
        const result = await retryWrite(
          () => store.settle(profileId, outcome),
          () => this.update(profileId, { status: 'unavailable', raceId })
        );
        if (typeof result === 'string') {
          this.update(profileId, { status: result, raceId });
        } else {
          profileSessions.settled(result.profile);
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
      }).catch(() => reportFailure('result'));
    }
  }

  private update(profileId: string, message: SaveMessage) {
    if (message.raceId !== this.latestRaceId) return;
    this.latest.set(profileId, message);
    try {
      this.publish(profileId, message);
    } catch {
      reportFailure('profile-notification');
    }
  }
}
