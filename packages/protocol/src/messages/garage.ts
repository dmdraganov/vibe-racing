import type { EconomySettings, Levels, Upgrade } from '@game/content';
import { isObject, readRecords } from './profile.ts';

const maxLevel: EconomySettings['upgrades'][Upgrade]['prices']['length'] = 3;
const stockLevels: Levels = {
  engine: 0,
  turbo: 0,
  gear: 0,
  brake: 0,
  suspension: 0,
  tire: 0,
  nitro: 0,
};

function isCategory(value: unknown): value is Upgrade {
  return typeof value === 'string' && Object.hasOwn(stockLevels, value);
}

const categories = Object.keys(stockLevels).filter(isCategory);

function bounded(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function readLevels(value: unknown): Levels | null {
  if (!isObject(value)) return null;
  const levels = { ...stockLevels };
  for (const key of categories) {
    const level = value[key];
    if (!bounded(level, 0, maxLevel)) return null;
    levels[key] = level;
  }
  return levels;
}

function requestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

export type GarageRequest = { eventId: string; vehicleId: string } & (
  | { kind: 'select' }
  | { kind: 'buy' }
  | { kind: 'upgrade'; category: Upgrade; level: number }
  | { kind: 'repair' }
);

// Damage, HP, prices and balances are never inputs from the network.
export function readGarageRequest(
  value: unknown,
  known: (id: unknown) => id is string
): GarageRequest | null {
  if (!isObject(value)) return null;
  const { eventId, vehicleId, kind, category, level } = value;
  if (!requestId(eventId) || !known(vehicleId)) return null;
  if (kind === 'select' || kind === 'buy' || kind === 'repair')
    return { kind, eventId, vehicleId };
  if (kind === 'upgrade' && isCategory(category) && bounded(level, 1, maxLevel))
    return { kind, eventId, vehicleId, category, level };
  return null;
}

type GarageCar = { hp: number; levels: Levels };
const garageStatuses = [
  'ready',
  'invalid',
  'conflict',
  'insufficient',
  'unavailable',
  'evacuated',
  'repaired',
] as const;

export interface GarageMessage {
  eventId: string;
  status: (typeof garageStatuses)[number];
  credits: number;
  delta: number;
  records: Record<string, number>;
  garage: Record<string, GarageCar>;
  ownedVehicles: string[];
}

export function readGarageMessage(
  value: unknown,
  known: (id: unknown) => id is string
): GarageMessage | null {
  if (!isObject(value)) return null;
  const { eventId, credits, delta, ownedVehicles, garage } = value;
  const status = garageStatuses.find((item) => item === value.status);
  if (
    (eventId !== '' && !requestId(eventId)) ||
    !status ||
    !bounded(credits, 0, Number.MAX_SAFE_INTEGER) ||
    !bounded(delta, -Number.MAX_SAFE_INTEGER, 0) ||
    !Array.isArray(ownedVehicles) ||
    !ownedVehicles.length ||
    !ownedVehicles.every(known) ||
    new Set(ownedVehicles).size !== ownedVehicles.length ||
    !isObject(garage)
  )
    return null;
  const records = readRecords(value.records);
  if (!records) return null;
  const cars: Record<string, GarageCar> = {};
  for (const id of ownedVehicles) {
    const car = garage[id];
    if (!isObject(car) || !bounded(car.hp, 1, 100)) return null;
    const levels = readLevels(car.levels);
    if (!levels) return null;
    cars[id] = { hp: car.hp, levels };
  }
  return {
    eventId,
    status,
    credits,
    delta,
    records,
    ownedVehicles: [...ownedVehicles],
    garage: cars,
  };
}
