import type { EventOutcome, GarageCommand, PlayerProfile } from '@game/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { insertProfile, readProfile } from './repositories/profiles.ts';
import { garage, settle } from './repositories/settlements.ts';

export function createPostgresProfiles(connectionString: string) {
  const db = drizzle({
    connection: {
      connectionString,
      connectionTimeoutMillis: 3_000,
      statement_timeout: 5_000,
      query_timeout: 7_000,
    },
  });
  // Connection failures also emit error events outside the rejected query.
  db.$client.on('error', () => {});
  db.$client.on('connect', (client) => client.on('error', () => {}));
  let closing: Promise<void> | undefined;

  return {
    findProfile(tokenHash: string) {
      return db.transaction((tx) => readProfile(tx, { tokenHash }));
    },
    insertProfile(profile: PlayerProfile, tokenHash: string) {
      return db.transaction((tx) => insertProfile(tx, profile, tokenHash));
    },
    settle(profileId: string, outcome: EventOutcome) {
      return db.transaction((tx) => settle(tx, profileId, outcome));
    },
    garage(profileId: string, command: GarageCommand) {
      return db.transaction((tx) => garage(tx, profileId, command));
    },
    close(): Promise<void> {
      return (closing ??= db.$client.end());
    },
  };
}
