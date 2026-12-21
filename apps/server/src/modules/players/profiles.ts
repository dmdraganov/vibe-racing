import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { settings } from '@game/content';
import { isProfileToken } from '@game/protocol';
import {
  createProfile,
  type EventOutcome,
  type GarageSettlement,
  type PlayerProfile,
  type Settlement,
} from '@game/core';
import { createPostgresProfiles } from '../../database/postgres-profiles.ts';
import { reportFailure } from '../../diagnostics.ts';
import type { GarageWrite } from './garage-command.ts';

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
        reportFailure('profile-login');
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
        reportFailure('result-write');
        return 'unavailable';
      }
    },

    async garage(
      profileId: string,
      command: GarageWrite
    ): Promise<
      GarageSettlement | 'conflict' | 'invalid' | 'insufficient' | 'unavailable'
    > {
      try {
        return await database.garage(profileId, command);
      } catch {
        reportFailure('garage-write');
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
