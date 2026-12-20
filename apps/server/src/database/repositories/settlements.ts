import { settleEvent, type EventOutcome } from '@game/core';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { profiles, receipts, records } from '../schema.ts';
import { readProfile } from './profiles.ts';

export async function settle(
  db: NodePgDatabase,
  profileId: string,
  outcome: EventOutcome
) {
  const profile = await readProfile(db, { profileId });
  if (!profile) return 'unavailable' as const;
  const { eventId } = outcome;
  const [previous] = await db
    .select({ receipt: receipts.receipt })
    .from(receipts)
    .where(
      and(eq(receipts.profileId, profileId), eq(receipts.eventId, eventId))
    );
  const result = settleEvent(profile, outcome, previous?.receipt);
  if (result === 'conflict' || previous) return result;

  const { receipt } = result;
  if (receipt.delta !== 0) {
    await db
      .update(profiles)
      .set({ credits: result.profile.credits })
      .where(eq(profiles.id, profileId));
  }
  if (
    receipt.newRecord &&
    outcome.kind === 'race' &&
    outcome.result.totalSeconds !== null
  ) {
    const { routeId, vehicleId, setup } = outcome;
    const seconds = outcome.result.totalSeconds;
    await db
      .insert(records)
      .values({ profileId, routeId, vehicleId, setup, seconds })
      .onConflictDoUpdate({
        target: [
          records.profileId,
          records.routeId,
          records.vehicleId,
          records.setup,
        ],
        set: { seconds },
      });
  }
  await db.insert(receipts).values({ profileId, eventId, receipt });
  return result;
}
