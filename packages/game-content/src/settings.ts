import type { NitroConfig } from './types/vehicle.ts';
import type { RaceSettings } from './types/track.ts';

export interface PhysicsSettings {
  tickRate: number;
  gravity: number;
}

export interface EnvironmentSettings {
  initialHour: number;
  secondsPerHour: number;
  minHoldSeconds: number;
  maxHoldSeconds: number;
  transitionSeconds: number;
  rainGrip: number;
}

export const settings = {
  contentVersion: 7,
  maxPlayers: 4,
  physics: { tickRate: 60, gravity: -9.81 } satisfies PhysicsSettings,
  environment: {
    initialHour: 12,
    secondsPerHour: 60,
    minHoldSeconds: 120,
    maxHoldSeconds: 240,
    transitionSeconds: 20,
    rainGrip: 0.82,
  } satisfies EnvironmentSettings,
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
