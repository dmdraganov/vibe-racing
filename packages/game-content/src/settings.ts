import type { NitroConfig } from './types/vehicle.ts';
import type { RaceSettings } from './types/track.ts';
import { defaultVehicleId } from './catalog.ts';

interface UpgradePrices {
  prices: readonly [number, number, number];
}

interface Upgrades {
  engine: UpgradePrices & { acceleration: number };
  turbo: UpgradePrices & { acceleration: number; topSpeed: number };
  gear: UpgradePrices & { topSpeed: number };
  brake: UpgradePrices & { braking: number };
  suspension: UpgradePrices & { lateralDamping: number; steeringRate: number };
  tire: UpgradePrices & { grip: number };
  nitro: UpgradePrices & { capacity: number };
}

export type Upgrade = keyof Upgrades;
export type Levels = Record<Upgrade, number>;

// Persisted setup keys use this order. A change requires a record migration.
export const upgradeOrder = [
  'engine',
  'turbo',
  'gear',
  'brake',
  'suspension',
  'tire',
  'nitro',
] as const satisfies readonly Upgrade[];

export interface EconomySettings {
  initialCredits: number;
  initialVehicle: string;
  nightMultiplier: number;
  upgrades: Upgrades;
  repairPerHp: number;
  repairSpeedKmh: number;
  evacuationCost: number;
  drift: { pointsPerCredit: number; maxCredits: number };
  pursuit: { rewards: readonly number[]; fine: number };
}

export interface PhysicsSettings {
  tickRate: number;
  gravity: number;
  // Peak horizontal tyre acceleration at grip 1, m/s².
  tireAcceleration: number;
  // Tyre yaw response, 1/s, and its peak angular acceleration at grip 1, rad/s².
  yawResponse: number;
  yawAcceleration: number;
  // Rate at which sliding tyres turn the car towards its velocity, 1/s.
  selfAlignment: number;
  barrierFriction: number;
  barrierRestitution: number;
  // Bodywork grinding along a barrier: base deceleration, m/s², and its growth
  // with sliding speed, 1/s.
  scrapeDrag: number;
  scrapeDragRate: number;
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
  contentVersion: 17,
  gridWaitSeconds: 30,
  economy: {
    initialCredits: 3000,
    initialVehicle: defaultVehicleId,
    nightMultiplier: 1.25,
    repairPerHp: 8,
    repairSpeedKmh: 5,
    evacuationCost: 800,
    drift: { pointsPerCredit: 10, maxCredits: 2500 },
    pursuit: { rewards: [300, 600, 900, 1400, 2000], fine: 1000 },
    upgrades: {
      engine: { prices: [1500, 3000, 5000], acceleration: 0.06 },
      turbo: { prices: [1800, 3400, 5500], acceleration: 0.04, topSpeed: 0.02 },
      gear: { prices: [1200, 2400, 4000], topSpeed: 0.03 },
      brake: { prices: [900, 1800, 3000], braking: 0.07 },
      suspension: {
        prices: [1000, 2000, 3200],
        lateralDamping: 0.05,
        steeringRate: 0.03,
      },
      tire: { prices: [1100, 2200, 3500], grip: 0.05 },
      nitro: { prices: [1300, 2600, 4200], capacity: 10 },
    },
  } satisfies EconomySettings,
  maxPlayers: 4,
  physics: {
    tickRate: 60,
    gravity: -9.81,
    tireAcceleration: 12,
    yawResponse: 12,
    yawAcceleration: 10,
    selfAlignment: 1.2,
    barrierFriction: 0.35,
    barrierRestitution: 0.1,
    scrapeDrag: 2,
    scrapeDragRate: 0.2,
  } satisfies PhysicsSettings,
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
