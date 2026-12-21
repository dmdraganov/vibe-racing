import type {
  EconomySettings,
  Levels,
  NitroConfig,
  Upgrade,
  VehicleConfig,
  VehicleHandling,
} from '@game/content';
import type { PlayerProfile } from './progression.ts';
import type { DriveState } from './simulation/free-drive.ts';
import { nearestRepair, repairLocation } from './tracks/repair.ts';
import type { RoadWorld } from './tracks/road-world.ts';
import { clampVehicleHp, fullVehicleHp as fullHp } from './vehicles/health.ts';

export interface VehicleState {
  hp: number;
  levels: Levels;
}

function repairCost(hp: number, rules: EconomySettings) {
  return Math.ceil(Math.max(0, fullHp - hp) * rules.repairPerHp);
}

export type RepairDecision =
  | { allowed: true; cost: number }
  | {
      allowed: false;
      reason:
        | 'outside'
        | 'healthy'
        | 'bay'
        | 'apron'
        | 'speed'
        | 'profile'
        | 'insufficient';
      cost: number;
    };

export function repairDecision(
  world: RoadWorld,
  car: Pick<DriveState, 'x' | 'y' | 'z' | 'speed' | 'hp'>,
  credits: number | undefined,
  rules: EconomySettings
): RepairDecision {
  const location = repairLocation(world, car);
  const cost = repairCost(car.hp, rules);
  if (!location) return { allowed: false, reason: 'outside', cost };
  if (car.hp >= fullHp) return { allowed: false, reason: 'healthy', cost };
  if (location !== 'marked') return { allowed: false, reason: location, cost };
  if (Math.abs(car.speed) > rules.repairSpeedKmh / 3.6)
    return { allowed: false, reason: 'speed', cost };
  if (credits === undefined) return { allowed: false, reason: 'profile', cost };
  if (credits < cost) return { allowed: false, reason: 'insufficient', cost };
  return { allowed: true, cost };
}

/** Pass the unchanged post-impact state to the race before applying evacuation. */
export function damageStep(
  world: RoadWorld,
  before: Pick<DriveState, 'hp'>,
  after: Pick<DriveState, 'hp' | 'x' | 'y' | 'z'>
) {
  const damage = Math.max(0, before.hp - after.hp);
  const evacuation =
    damage > 0 && after.hp === 0
      ? { pose: nearestRepair(world, after), hp: fullHp }
      : undefined;
  return { damage, evacuation };
}

export function stockVehicle(): VehicleState {
  return {
    hp: fullHp,
    levels: {
      engine: 0,
      turbo: 0,
      gear: 0,
      brake: 0,
      suspension: 0,
      tire: 0,
      nitro: 0,
    },
  };
}

export function setupKey(levels: Levels): string {
  const { engine, turbo, gear, brake, suspension, tire, nitro } = levels;
  const key = [engine, turbo, gear, brake, suspension, tire, nitro].join('');
  return key === '0000000' ? 'stock' : key;
}

export function tuneVehicle(
  vehicle: VehicleConfig,
  nitro: NitroConfig,
  levels: Levels,
  rules: EconomySettings
): { physics: VehicleHandling; nitro: NitroConfig } {
  const base = vehicle.physics;
  const { engine, turbo, gear, brake, suspension, tire } = rules.upgrades;
  return {
    physics: {
      ...base,
      acceleration:
        base.acceleration *
        (1 +
          engine.acceleration * levels.engine +
          turbo.acceleration * levels.turbo),
      topSpeed:
        base.topSpeed *
        (1 + turbo.topSpeed * levels.turbo + gear.topSpeed * levels.gear),
      braking: base.braking * (1 + brake.braking * levels.brake),
      lateralDamping:
        base.lateralDamping *
        (1 + suspension.lateralDamping * levels.suspension),
      steeringRate:
        base.steeringRate * (1 + suspension.steeringRate * levels.suspension),
      grip: base.grip * (1 + tire.grip * levels.tire),
    },
    nitro: {
      ...nitro,
      capacity: nitro.capacity + rules.upgrades.nitro.capacity * levels.nitro,
    },
  };
}

export type GarageCommand = { eventId: string; vehicleId: string } & (
  | { kind: 'buy' }
  | { kind: 'upgrade'; category: Upgrade; level: number }
  | { kind: 'repair'; hp: number }
  | { kind: 'damage'; damage: number }
);

export interface GarageReceipt {
  command: GarageCommand;
  delta: number;
  balance: number;
  evacuated: boolean;
}

export interface GarageSettlement {
  profile: PlayerProfile;
  receipt: GarageReceipt;
}

function sameCommand(a: GarageCommand, b: GarageCommand) {
  if (a.eventId !== b.eventId || a.vehicleId !== b.vehicleId) return false;
  switch (a.kind) {
    case 'buy':
      return b.kind === 'buy';
    case 'upgrade':
      return (
        b.kind === 'upgrade' && a.category === b.category && a.level === b.level
      );
    case 'repair':
      return b.kind === 'repair' && a.hp === b.hp;
    case 'damage':
      return b.kind === 'damage' && a.damage === b.damage;
  }
}

/** Read the profile and previous receipt in the same transaction. */
export function settleGarage(
  profile: PlayerProfile,
  command: GarageCommand,
  previous: GarageReceipt | undefined,
  vehicles: Readonly<Record<string, VehicleConfig>>,
  rules: EconomySettings
): GarageSettlement | 'conflict' | 'insufficient' | 'invalid' {
  if (previous) {
    return sameCommand(previous.command, command)
      ? { profile, receipt: previous }
      : 'conflict';
  }
  const { vehicleId } = command;
  const vehicle = vehicles[vehicleId];
  if (!command.eventId || !vehicle || vehicle.id !== vehicleId)
    return 'invalid';

  let ownedVehicles = profile.ownedVehicles;
  let state = profile.garage[vehicleId];
  let cost = 0;
  let evacuated = false;
  if (command.kind === 'buy') {
    if (state || ownedVehicles.includes(vehicleId)) return 'invalid';
    cost = vehicle.price;
    ownedVehicles = [...ownedVehicles, vehicleId];
    state = stockVehicle();
  } else {
    if (!state || !ownedVehicles.includes(vehicleId)) return 'invalid';
    switch (command.kind) {
      case 'upgrade': {
        const { category, level } = command;
        if (!Object.hasOwn(rules.upgrades, category)) return 'invalid';
        const price = rules.upgrades[category].prices[level - 1];
        if (price === undefined || level !== state.levels[category] + 1)
          return 'invalid';
        cost = price;
        state = { ...state, levels: { ...state.levels, [category]: level } };
        break;
      }
      case 'repair':
        if (command.hp !== state.hp || state.hp >= fullHp) return 'invalid';
        cost = repairCost(state.hp, rules);
        state = { ...state, hp: fullHp };
        break;
      case 'damage': {
        if (!Number.isSafeInteger(command.damage) || command.damage <= 0)
          return 'invalid';
        const hp = clampVehicleHp(state.hp - command.damage);
        evacuated = hp === 0;
        if (evacuated) cost = Math.min(profile.credits, rules.evacuationCost);
        state = { ...state, hp: evacuated ? fullHp : hp };
        break;
      }
      default:
        return 'invalid';
    }
  }
  const balance = profile.credits - cost;
  if (!Number.isSafeInteger(balance) || cost < 0) return 'invalid';
  if (balance < 0) return 'insufficient';
  return {
    profile: {
      ...profile,
      credits: balance,
      ownedVehicles,
      garage: { ...profile.garage, [vehicleId]: state },
    },
    receipt: { command, delta: balance - profile.credits, balance, evacuated },
  };
}
