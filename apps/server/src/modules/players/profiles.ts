import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { settings } from '@game/content';
import { isProfileToken } from '@game/protocol';
import {
  createProfile,
  type EventOutcome,
  type GarageCommand,
  type GarageSettlement,
  type PlayerProfile,
  type Settlement,
} from '@game/core';
import { createPostgresProfiles } from '../../database/postgres-profiles.ts';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createProfiles(connectionString: string) {
  const database = createPostgresProfiles(connectionString);
  return {
    async login(
      token?: string
    ): Promise<
      | { profile: PlayerProfile; token: string }
      | 'invalid-token'
      | 'unavailable'
    > {
      try {
        if (token !== undefined) {
          if (!isProfileToken(token)) return 'invalid-token';
          const profile = await database.findProfile(hashToken(token));
          return profile ? { profile, token } : 'invalid-token';
        }

        const guestToken = randomBytes(32).toString('hex');
        const profile = createProfile(randomUUID(), settings.economy);
        await database.insertProfile(profile, hashToken(guestToken));
        return { profile, token: guestToken };
      } catch {
        return 'unavailable';
      }
    },

    async settle(
      profileId: string,
      outcome: EventOutcome
    ): Promise<Settlement | 'conflict' | 'unavailable'> {
      try {
        return await database.settle(profileId, outcome);
      } catch {
        return 'unavailable';
      }
    },

    async garage(
      profileId: string,
      command: GarageCommand
    ): Promise<
      GarageSettlement | 'conflict' | 'invalid' | 'insufficient' | 'unavailable'
    > {
      try {
        return await database.garage(profileId, command);
      } catch {
        return 'unavailable';
      }
    },

    close(): Promise<void> {
      return database.close();
    },
  };
}

const connectionString = process.env.DATABASE_URL;
export const profiles = connectionString
  ? createProfiles(connectionString)
  : null;
