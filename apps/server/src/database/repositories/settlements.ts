import { settings } from '@game/content';
import {
  settleEvent,
  type EventOutcome,
  type GarageReceipt,
  type EventReceipt,
} from '@game/core';
import { and, eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { profiles, receipts, records, vehicles } from '../schema.ts';
import { readProfile, vehicleRow } from './profiles.ts';
import {
  settleGarageWrite,
  type GarageWrite,
} from '../../modules/players/garage-command.ts';

async function readReceipt(
  db: NodePgDatabase,
  profileId: string,
  eventId: string
) {
  const [previous] = await db
    .select({ receipt: receipts.receipt })
    .from(receipts)
    .where(
      and(eq(receipts.profileId, profileId), eq(receipts.eventId, eventId))
    );
  return previous?.receipt;
}

async function saveReceipt(
  db: NodePgDatabase,
  profileId: string,
  eventId: string,
  receipt: EventReceipt | GarageReceipt
) {
  if (receipt.delta !== 0) {
    await db
      .update(profiles)
      .set({ credits: receipt.balance })
      .where(eq(profiles.id, profileId));
  }
  await db.insert(receipts).values({ profileId, eventId, receipt });
}

export async function garage(
  db: NodePgDatabase,
  profileId: string,
  command: GarageWrite
) {
  const profile = await readProfile(db, { profileId });
  if (!profile) return 'unavailable' as const;
  const { eventId, vehicleId } = command;
  const previous = await readReceipt(db, profileId, eventId);
  if (previous && 'outcome' in previous) return 'conflict' as const;
  const result = settleGarageWrite(profile, command, previous);
  if (typeof result === 'string' || previous) return result;

  const position = result.profile.ownedVehicles.indexOf(vehicleId);
  const row = vehicleRow(result.profile, vehicleId, position);
  await db
    .insert(vehicles)
    .values(row)
    .onConflictDoUpdate({
      target: [vehicles.profileId, vehicles.vehicleId],
      set: row,
    });
  await saveReceipt(db, profileId, eventId, result.receipt);
  return result;
}

export async function settle(
  db: NodePgDatabase,
  profileId: string,
  outcome: EventOutcome
) {
  const profile = await readProfile(db, { profileId });
  if (!profile) return 'unavailable' as const;
  const { eventId } = outcome;
  const previous = await readReceipt(db, profileId, eventId);
  if (previous && 'command' in previous) return 'conflict' as const;
  const result = settleEvent(profile, outcome, previous, settings.economy);
  if (result === 'conflict' || previous) return result;

  const { receipt } = result;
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
  await saveReceipt(db, profileId, eventId, receipt);
  return result;
}
