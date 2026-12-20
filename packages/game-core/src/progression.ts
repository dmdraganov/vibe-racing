import type { EconomySettings } from '@game/content';
import { stockVehicle, type VehicleState } from './garage.ts';
import type { RaceResult } from './race/circuit-race.ts';

export interface PlayerProfile {
  profileId: string;
  credits: number;
  ownedVehicles: string[];
  garage: Record<string, VehicleState>;
  records: Record<string, number>;
}

interface RaceOutcome {
  kind: 'race';
  eventId: string;
  routeId: string;
  vehicleId: string;
  setup: string;
  nightAtStart: boolean;
  nightBonus: number;
  place: number | null;
  result: RaceResult;
  delta: number;
}

export type EventOutcome =
  | RaceOutcome
  | {
      kind: 'drift' | 'pursuit';
      eventId: string;
      score: number;
      delta: number;
    };

export interface EventReceipt {
  outcome: EventOutcome;
  delta: number;
  balance: number;
  newRecord: boolean;
}

export interface Settlement {
  profile: PlayerProfile;
  receipt: EventReceipt;
}

export function createProfile(
  profileId: string,
  rules: EconomySettings
): PlayerProfile {
  return {
    profileId,
    credits: rules.initialCredits,
    ownedVehicles: [rules.initialVehicle],
    garage: { [rules.initialVehicle]: stockVehicle() },
    records: {},
  };
}

export function isNightHour(hour: number) {
  return hour >= 18 || hour < 6;
}

export function recordKey(vehicleId: string, routeId: string, setup = 'stock') {
  return `${routeId}:${vehicleId}:${setup}`;
}

export function raceOutcome(
  eventId: string,
  vehicleId: string,
  result: RaceResult,
  nightAtStart: boolean,
  place: number | null,
  rules: EconomySettings,
  setup = 'stock'
): RaceOutcome {
  const {
    status,
    completedLaps,
    elapsedSeconds,
    penaltySeconds,
    totalSeconds,
  } = result;
  const base =
    status === 'dnf'
      ? 0
      : place === null
        ? rules.timeTrial
        : rules.prizes[place - 1];
  if (base === undefined) throw new RangeError('Missing prize for race place');
  const delta = Math.floor(base * (nightAtStart ? rules.nightMultiplier : 1));
  return {
    kind: 'race',
    eventId,
    routeId: rules.routeId,
    vehicleId,
    setup,
    nightAtStart,
    nightBonus: delta - base,
    place,
    // Exclude the transient connection ID and display name from online results.
    result: {
      status,
      completedLaps,
      elapsedSeconds,
      penaltySeconds,
      totalSeconds,
    },
    delta,
  };
}

// Stored JSON may have a different property order from the original result.
function sameOutcome(a: EventOutcome, b: EventOutcome) {
  if (a.eventId !== b.eventId || a.kind !== b.kind || a.delta !== b.delta)
    return false;
  if (a.kind !== 'race' || b.kind !== 'race')
    return a.kind !== 'race' && b.kind !== 'race' && a.score === b.score;
  return (
    a.vehicleId === b.vehicleId &&
    a.routeId === b.routeId &&
    a.setup === b.setup &&
    a.place === b.place &&
    a.nightAtStart === b.nightAtStart &&
    a.nightBonus === b.nightBonus &&
    a.result.status === b.result.status &&
    a.result.completedLaps === b.result.completedLaps &&
    a.result.elapsedSeconds === b.result.elapsedSeconds &&
    a.result.penaltySeconds === b.result.penaltySeconds &&
    a.result.totalSeconds === b.result.totalSeconds
  );
}

/** Call inside the storage transaction that reads the profile and receipt. */
export function settleEvent(
  profile: PlayerProfile,
  outcome: EventOutcome,
  previous: EventReceipt | undefined
): Settlement | 'conflict' {
  if (previous) {
    return sameOutcome(previous.outcome, outcome)
      ? { profile, receipt: previous }
      : 'conflict';
  }
  const delta = Math.max(-profile.credits, outcome.delta);
  const balance = profile.credits + delta;
  if (!Number.isSafeInteger(outcome.delta) || !Number.isSafeInteger(balance))
    return 'conflict';
  let records = profile.records;
  if (outcome.kind === 'race' && outcome.result.status === 'finished') {
    const time = outcome.result.totalSeconds;
    if (time === null || !Number.isFinite(time) || time <= 0) return 'conflict';
    const key = recordKey(outcome.vehicleId, outcome.routeId, outcome.setup);
    if (time < (records[key] ?? Infinity))
      records = { ...records, [key]: time };
  }
  return {
    profile: { ...profile, credits: balance, records },
    receipt: {
      outcome,
      delta,
      balance,
      newRecord: records !== profile.records,
    },
  };
}
