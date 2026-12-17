import type { NitroConfig } from './types/vehicle.ts';
import type { RaceSettings } from './types/track.ts';

export interface PhysicsSettings {
  tickRate: number;
  gravity: number;
}

export const settings = {
  contentVersion: 6,
  maxPlayers: 4,
  physics: { tickRate: 60, gravity: -9.81 } satisfies PhysicsSettings,
  race: {
    activationRadius: 15,
    countdownSeconds: 3,
    timeoutSeconds: 300,
    resetPenaltySeconds: 3,
    finishWaitSeconds: 30,
  } satisfies RaceSettings,
  nitro: {
    capacity: 100,
    burnRate: 20,
    rechargeRate: 5,
    rechargeDelay: 2,
    minimumSpeed: 30 / 3.6,
    accelerationMultiplier: 1.35,
    speedMultiplier: 1.1,
  } satisfies NitroConfig,
} as const;
