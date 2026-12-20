import { recordKey, type PlayerProfile } from '@game/core';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { profiles, records, vehicles } from '../schema.ts';

export async function insertProfile(
  db: NodePgDatabase,
  profile: PlayerProfile,
  tokenHash: string
) {
  const { profileId, credits, ownedVehicles } = profile;
  await db.insert(profiles).values({ id: profileId, tokenHash, credits });
  await db.insert(vehicles).values(
    ownedVehicles.map((vehicleId, position) => ({
      profileId,
      vehicleId,
      position,
    }))
  );
}

// All profile writers take the parent row lock before touching child rows.
export async function readProfile(
  db: NodePgDatabase,
  key: { tokenHash: string } | { profileId: string }
): Promise<PlayerProfile | undefined> {
  const login = 'tokenHash' in key;
  const [profile] = await db
    .select({ profileId: profiles.id, credits: profiles.credits })
    .from(profiles)
    .where(
      login
        ? eq(profiles.tokenHash, key.tokenHash)
        : eq(profiles.id, key.profileId)
    )
    .for(login ? 'share' : 'update');
  if (!profile) return undefined;
  const garage = await db
    .select({ id: vehicles.vehicleId })
    .from(vehicles)
    .where(eq(vehicles.profileId, profile.profileId))
    .orderBy(vehicles.position);
  const times = await db
    .select()
    .from(records)
    .where(eq(records.profileId, profile.profileId));
  return {
    ...profile,
    ownedVehicles: garage.map(({ id }) => id),
    records: Object.fromEntries(
      times.map(({ vehicleId, routeId, setup, seconds }) => [
        recordKey(vehicleId, routeId, setup),
        seconds,
      ])
    ),
  };
}
