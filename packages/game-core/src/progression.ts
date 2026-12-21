import type { EconomySettings, RaceEventConfig } from '@game/content';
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

interface DriftOutcome {
  kind: 'drift';
  eventId: string;
  status: 'finished' | 'interrupted';
  score: number;
  delta: number;
}

interface PursuitOutcome {
  kind: 'pursuit';
  eventId: string;
  status: 'escaped' | 'caught' | 'interrupted';
  peakLevel: number;
  delta: number;
}

export type EventOutcome = RaceOutcome | DriftOutcome | PursuitOutcome;

function driftReward(
  score: number,
  status: DriftOutcome['status'],
  rules: EconomySettings
) {
  if (!Number.isFinite(score) || score < 0) return;
  if (status === 'interrupted') return 0;
  if (status === 'finished')
    return Math.min(
      rules.drift.maxCredits,
      Math.floor(score / rules.drift.pointsPerCredit)
    );
}

export function driftOutcome(
  eventId: string,
  score: number,
  status: DriftOutcome['status'],
  rules: EconomySettings
): DriftOutcome {
  const delta = driftReward(score, status, rules);
  if (delta === undefined) throw new RangeError('Invalid drift result');
  return { kind: 'drift', eventId, score, status, delta };
}

function pursuitReward(
  peakLevel: number,
  status: PursuitOutcome['status'],
  rules: EconomySettings
) {
  const reward = rules.pursuit.rewards[peakLevel - 1];
  if (reward === undefined) return;
  switch (status) {
    case 'escaped':
      return reward;
    // The transaction caps the fine at the available balance.
    case 'caught':
      return -rules.pursuit.fine;
    case 'interrupted':
      return 0;
  }
}

export function pursuitOutcome(
  eventId: string,
  peakLevel: number,
  status: PursuitOutcome['status'],
  rules: EconomySettings
): PursuitOutcome {
  const delta = pursuitReward(peakLevel, status, rules);
  if (delta === undefined) throw new RangeError('Invalid pursuit result');
  return { kind: 'pursuit', eventId, peakLevel, status, delta };
}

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

export interface RaceAttempt {
  eventId: string;
  vehicleId: string;
  setup: string;
  nightAtStart: boolean;
  event: Pick<RaceEventConfig, 'id' | 'mode'>;
}

export function raceOutcome(
  { eventId, vehicleId, setup, nightAtStart, event }: RaceAttempt,
  result: RaceResult,
  competition:
    { format: 'time-trial' } | { format: 'competition'; place: number | null },
  rules: Pick<EconomySettings, 'nightMultiplier'>
): RaceOutcome {
  const {
    status,
    completedLaps,
    elapsedSeconds,
    penaltySeconds,
    totalSeconds,
  } = result;
  const place = competition.format === 'competition' ? competition.place : null;
  if (
    competition.format === 'competition' &&
    (status === 'finished') !== (place !== null)
  )
    throw new RangeError('Inconsistent race place');
  const base =
    status === 'dnf'
      ? 0
      : place === null
        ? event.mode.timeTrial
        : event.mode.prizes[place - 1];
  if (base === undefined) throw new RangeError('Missing prize for race place');
  const delta = Math.floor(base * (nightAtStart ? rules.nightMultiplier : 1));
  return {
    kind: 'race',
    eventId,
    routeId: event.id,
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
  if (a.kind === 'drift')
    return b.kind === 'drift' && a.score === b.score && a.status === b.status;
  if (a.kind === 'pursuit')
    return (
      b.kind === 'pursuit' &&
      a.peakLevel === b.peakLevel &&
      a.status === b.status
    );
  if (b.kind !== 'race') return false;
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
  previous: EventReceipt | undefined,
  rules: EconomySettings
): Settlement | 'conflict' {
  if (previous) {
    return sameOutcome(previous.outcome, outcome)
      ? { profile, receipt: previous }
      : 'conflict';
  }
  if (!outcome.eventId) return 'conflict';
  if (
    outcome.kind === 'drift' &&
    driftReward(outcome.score, outcome.status, rules) !== outcome.delta
  )
    return 'conflict';
  if (
    outcome.kind === 'pursuit' &&
    pursuitReward(outcome.peakLevel, outcome.status, rules) !== outcome.delta
  )
    return 'conflict';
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
