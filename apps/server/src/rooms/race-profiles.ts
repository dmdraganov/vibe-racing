import { ErrorCode, ServerError, type Client } from '@colyseus/core';
import { isVehicleId, settings, type VehicleId } from '@game/content';
import type { PlayerProfile } from '@game/core';
import {
  raceMessages,
  readRaceJoin,
  type ProfileMessage,
  type RaceJoinOptions,
} from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';
import { reportFailure } from '../diagnostics.ts';
import { SessionGarage } from './garage.ts';
import { readAfterWrites } from './profile-writes.ts';

export type SaveMessage = Extract<ProfileMessage, { raceId: number }>;

export interface RaceAuth extends Pick<
  RaceJoinOptions<VehicleId>,
  'name' | 'vehicleId'
> {
  profile: PlayerProfile;
  token: string | null;
  returning: boolean;
}

function authFailure(reason: string): never {
  throw new ServerError(ErrorCode.AUTH_FAILED, reason);
}

export async function authenticate(
  value: unknown,
  temporary: () => PlayerProfile
): Promise<RaceAuth> {
  const options = readRaceJoin(value, settings.contentVersion, isVehicleId);
  if (typeof options === 'string') authFailure(options);
  const { name, vehicleId, profileToken } = options;
  if (!profiles)
    return {
      name,
      vehicleId,
      profile: temporary(),
      token: null,
      returning: false,
    };
  const login = await profiles.login(profileToken);
  if (typeof login === 'string')
    authFailure(login === 'invalid-token' ? login : 'profile-unavailable');
  return { name, vehicleId, ...login, returning: profileToken !== undefined };
}

class ProfileSessions {
  private readonly active = new Map<string, ProfileSession>();

  claim(session: ProfileSession) {
    const id = session.garage.profile.profileId;
    if (this.active.has(id)) return false;
    this.active.set(id, session);
    return true;
  }

  release(session: ProfileSession) {
    const id = session.garage.profile.profileId;
    if (this.active.get(id) === session) this.active.delete(id);
  }

  // Only the profile travels across rooms. Race numbers are local.
  settled(profile: PlayerProfile) {
    this.active.get(profile.profileId)?.refresh(profile);
  }
}

export const profileSessions = new ProfileSessions();

export class ProfileSession {
  readonly garage: SessionGarage;
  private readonly token: string | null;
  private client?: Pick<Client, 'send'>;

  constructor(profile: PlayerProfile, token: string | null) {
    this.garage = new SessionGarage(profile);
    this.token = token;
  }

  async open(returning: boolean) {
    if (!profileSessions.claim(this)) authFailure('profile-in-use');
    const store = profiles;
    const token = this.token;
    if (!returning || !store || !token) return;
    const { profileId } = this.garage.profile;
    // Auth may have read the previous owner's state just before they left.
    const refreshed = await readAfterWrites(profileId, async () => {
      const login = await store.login(token);
      if (typeof login === 'string') return false;
      this.garage.profile = login.profile;
      return true;
    });
    if (!refreshed) authFailure('profile-unavailable');
  }

  close() {
    this.client = undefined;
    profileSessions.release(this);
  }

  refresh(profile: PlayerProfile) {
    this.garage.profile = profile;
    try {
      this.client?.send(raceMessages.garageState, this.garage.message());
    } catch {
      reportFailure('profile-notification');
    }
  }

  progress(message: SaveMessage) {
    const { credits, records } = this.garage.profile;
    this.client?.send(
      raceMessages.profile,
      message.status === 'saved' ? { ...message, credits, records } : message
    );
  }

  send(client: Pick<Client, 'send'>, latest?: SaveMessage) {
    this.client = client;
    const { credits, records } = this.garage.profile;
    const message: ProfileMessage = this.token
      ? { status: 'ready', token: this.token, credits, records }
      : { status: 'offline' };
    client.send(raceMessages.profile, message);
    client.send(raceMessages.garageState, this.garage.message());
    if (latest) this.progress(latest);
  }
}
