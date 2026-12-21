type Contact = { barrier: number; ticks: number };

export function encodeCooldowns(contacts: readonly Contact[] = []): string {
  return contacts.map(({ barrier, ticks }) => `${barrier}:${ticks}`).join(',');
}

export function decodeCooldowns(value: string): Contact[] | null {
  if (typeof value !== 'string') return null;
  if (value === '') return [];
  const contacts: Contact[] = [];
  const seen = new Set<number>();
  for (const pair of value.split(',')) {
    const match = /^(0|[1-9]\d*):([1-9]\d*)$/.exec(pair);
    if (!match) return null;
    const barrier = Number(match[1]);
    const ticks = Number(match[2]);
    if (
      !Number.isSafeInteger(barrier) ||
      !Number.isSafeInteger(ticks) ||
      seen.has(barrier)
    )
      return null;
    seen.add(barrier);
    contacts.push({ barrier, ticks });
  }
  return contacts;
}
