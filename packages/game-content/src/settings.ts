import type { NitroConfig } from './types/vehicle.ts';
import type { RaceSettings } from './types/track.ts';
import { mx5 } from './vehicles/mx5.ts';
import { bayCircuit } from './tracks/bay-circuit.ts';

export interface EconomySettings {
  initialCredits: number;
  initialVehicle: string;
  routeId: string;
  timeTrial: number;
  prizes: readonly number[];
  nightMultiplier: number;
}

export interface PhysicsSettings {
  tickRate: number;
  gravity: number;
}

interface WeatherProfile {
  id: string;
  next: readonly [number, ...number[]];
  grip: number;
  wetness: number;
  clouds: number;
  downpour: number;
  storm: number;
}

export interface EnvironmentSettings {
  initialHour: number;
  secondsPerHour: number;
  minHoldSeconds: number;
  maxHoldSeconds: number;
  transitionSeconds: number;
  weather: readonly WeatherProfile[];
}

export const settings = {
  contentVersion: 9,
  economy: {
    initialCredits: 3000,
    initialVehicle: mx5.id,
    routeId: bayCircuit.id,
    timeTrial: 1400,
    prizes: [2000, 1400, 900, 600],
    nightMultiplier: 1.25,
  } satisfies EconomySettings,
  maxPlayers: 4,
  physics: { tickRate: 60, gravity: -9.81 } satisfies PhysicsSettings,
  environment: {
    initialHour: 12,
    secondsPerHour: 60,
    minHoldSeconds: 120,
    maxHoldSeconds: 240,
    transitionSeconds: 20,
    // Indices are wire IDs. Zero is also the initial weather.
    weather: [
      {
        id: 'clear',
        next: [1, 2],
        grip: 1,
        wetness: 0,
        clouds: 0,
        downpour: 0,
        storm: 0,
      },
      {
        id: 'sun-rain',
        next: [0, 2],
        grip: 0.82,
        wetness: 1,
        clouds: 0,
        downpour: 0,
        storm: 0,
      },
      {
        id: 'cloudy',
        next: [0, 1, 3],
        grip: 0.97,
        wetness: 0,
        clouds: 1,
        downpour: 0,
        storm: 0,
      },
      {
        id: 'heavy-rain',
        next: [2, 4],
        grip: 0.72,
        wetness: 1,
        clouds: 1,
        downpour: 1,
        storm: 0,
      },
      {
        id: 'storm',
        next: [3],
        grip: 0.65,
        wetness: 1,
        clouds: 1,
        downpour: 1,
        storm: 1,
      },
    ],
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
