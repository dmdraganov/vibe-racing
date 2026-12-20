import { recordKey, type PlayerProfile } from '@game/core';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { profiles, records, vehicles } from '../schema.ts';

export function vehicleRow(
  profile: PlayerProfile,
  vehicleId: string,
  position: number
) {
  const state = profile.garage[vehicleId];
  if (!state) throw new Error('Missing owned vehicle state');
  return {
    profileId: profile.profileId,
    vehicleId,
    position,
    hp: state.hp,
    ...state.levels,
  };
}

export async function insertProfile(
  db: NodePgDatabase,
  profile: PlayerProfile,
  tokenHash: string
) {
  const { profileId, credits, ownedVehicles } = profile;
  await db.insert(profiles).values({ id: profileId, tokenHash, credits });
  await db
    .insert(vehicles)
    .values(
      ownedVehicles.map((id, position) => vehicleRow(profile, id, position))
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
    .select({
      vehicleId: vehicles.vehicleId,
      hp: vehicles.hp,
      engine: vehicles.engine,
      turbo: vehicles.turbo,
      gear: vehicles.gear,
      brake: vehicles.brake,
      suspension: vehicles.suspension,
      tire: vehicles.tire,
      nitro: vehicles.nitro,
    })
    .from(vehicles)
    .where(eq(vehicles.profileId, profile.profileId))
    .orderBy(vehicles.position);
  const times = await db
    .select()
    .from(records)
    .where(eq(records.profileId, profile.profileId));
  return {
    ...profile,
    ownedVehicles: garage.map(({ vehicleId }) => vehicleId),
    garage: Object.fromEntries(
      garage.map(({ vehicleId, hp, ...levels }) => [vehicleId, { hp, levels }])
    ),
    records: Object.fromEntries(
      times.map(({ vehicleId, routeId, setup, seconds }) => [
        recordKey(vehicleId, routeId, setup),
        seconds,
      ])
    ),
  };
}
