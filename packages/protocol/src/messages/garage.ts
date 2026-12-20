import { isObject, readRecords } from './profile.ts';

const categories = [
  'engine',
  'turbo',
  'gear',
  'brake',
  'suspension',
  'tire',
  'nitro',
] as const;
type Category = (typeof categories)[number];
type Levels = Record<Category, number>;

function isCategory(value: unknown): value is Category {
  return categories.some((key) => key === value);
}

function bounded(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

function isLevels(value: unknown): value is Levels {
  return (
    isObject(value) && categories.every((key) => bounded(value[key], 0, 3))
  );
}

function requestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
}

export type GarageRequest = { eventId: string; vehicleId: string } & (
  | { kind: 'select' }
  | { kind: 'buy' }
  | { kind: 'upgrade'; category: Category; level: number }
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
  if (kind === 'upgrade' && isCategory(category) && bounded(level, 1, 3))
    return { kind, eventId, vehicleId, category, level };
  return null;
}

type GarageCar = { hp: number; levels: Levels };
export interface GarageMessage {
  eventId: string;
  status:
    | 'ready'
    | 'invalid'
    | 'conflict'
    | 'insufficient'
    | 'unavailable'
    | 'evacuated'
    | 'repaired';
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
  const { eventId, status, credits, delta, ownedVehicles, garage } = value;
  if (
    (eventId !== '' && !requestId(eventId)) ||
    (status !== 'ready' &&
      status !== 'invalid' &&
      status !== 'conflict' &&
      status !== 'insufficient' &&
      status !== 'unavailable' &&
      status !== 'evacuated' &&
      status !== 'repaired') ||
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
    if (!isObject(car) || !bounded(car.hp, 1, 100) || !isLevels(car.levels))
      return null;
    cars[id] = { hp: car.hp, levels: car.levels };
  }
  return {
    eventId,
    status,
    credits,
    delta,
    records,
    ownedVehicles,
    garage: cars,
  };
}
