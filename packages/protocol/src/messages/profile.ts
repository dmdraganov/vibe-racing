export type ProfileMessage =
  | { status: 'offline' }
  | {
      status: 'ready';
      token: string;
      credits: number;
      records: Record<string, number>;
    }
  | {
      status: 'saved';
      raceId: number;
      credits: number;
      delta: number;
      nightBonus: number;
      newRecord: boolean;
      records: Record<string, number>;
    }
  | { status: 'saving' | 'unavailable' | 'conflict'; raceId: number };

export function isProfileToken(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length === 64 && !/[^a-f0-9]/.test(value)
  );
}

export function isObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function readRecords(value: unknown): Record<string, number> | null {
  if (!isObject(value)) return null;
  const records = new Map<string, number>();
  for (const [key, seconds] of Object.entries(value)) {
    if (
      typeof seconds !== 'number' ||
      !Number.isFinite(seconds) ||
      seconds <= 0
    )
      return null;
    records.set(key, seconds);
  }
  return Object.fromEntries(records);
}

export function readProfileMessage(value: unknown): ProfileMessage | null {
  if (!isObject(value)) return null;
  const { status, token, raceId, credits, delta, nightBonus, newRecord } =
    value;
  if (status === 'offline') return { status };
  if (status === 'ready') {
    if (!isProfileToken(token) || !isSafeInteger(credits) || credits < 0)
      return null;
    const records = readRecords(value.records);
    return records ? { status, token, credits, records } : null;
  }
  if (!isSafeInteger(raceId) || raceId < 1 || raceId > 0xffffffff) return null;
  if (status === 'saving' || status === 'unavailable' || status === 'conflict')
    return { status, raceId };
  if (
    status !== 'saved' ||
    !isSafeInteger(credits) ||
    credits < 0 ||
    !isSafeInteger(delta) ||
    !isSafeInteger(nightBonus) ||
    nightBonus < 0 ||
    nightBonus > Math.max(0, delta) ||
    typeof newRecord !== 'boolean'
  )
    return null;
  const records = readRecords(value.records);
  return records
    ? { status, raceId, credits, delta, nightBonus, newRecord, records }
    : null;
}
