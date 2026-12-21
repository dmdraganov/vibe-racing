import type { EventOutcome, GarageCommand } from '@game/core';
import { saveLocalGarage, saveLocalOutcome } from '../profiles/local.ts';

type Damage = Extract<GarageCommand, { kind: 'damage' }>;

// A lost acknowledgement must not reorder an evacuation and the next reward.
export function createSoloSaves(
  saveDamage: typeof saveLocalGarage,
  saveResult: typeof saveLocalOutcome = saveLocalOutcome
) {
  const pending: (Damage | EventOutcome)[] = [];
  let tail = Promise.resolve();

  function enqueue<T>(operation: () => Promise<T>) {
    const result = tail.then(operation);
    tail = result.then(
      () => {},
      () => {}
    );
    return result;
  }

  async function flush(until?: Damage | EventOutcome) {
    while (pending[0] && pending[0] !== until) {
      const first = pending[0];
      const saved =
        first.kind === 'damage'
          ? await saveDamage(first)
          : await saveResult(first);
      if (saved === 'unavailable') return saved;
      pending.shift();
      if (typeof saved === 'string') return saved;
    }
  }

  // Keep the original payload, even when the results dialog has been closed.
  // Explicit retries reuse the head of the queue, not a second queued copy.
  function write<T>(entry: Damage | EventOutcome, save: () => Promise<T>) {
    return enqueue(async () => {
      if (!pending.includes(entry)) pending.push(entry);
      if (await flush(entry)) return 'unavailable' as const;
      const result = await save();
      if (result !== 'unavailable') pending.shift();
      return result;
    });
  }

  return {
    damage(command: Damage) {
      return write(command, () => saveDamage(command));
    },
    outcome(result: EventOutcome) {
      return write(result, () => saveResult(result));
    },
    afterPending<T>(operation: () => Promise<T>) {
      return enqueue(async () => {
        if (typeof (await flush()) === 'string') return 'unavailable' as const;
        return operation();
      });
    },
    finish: () => enqueue(flush),
  };
}

// Survive exits to the menu and subsequent solo sessions in this tab.
export const soloSaves = createSoloSaves(saveLocalGarage);
