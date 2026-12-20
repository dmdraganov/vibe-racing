import type { GarageCommand } from '@game/core';
import type { saveLocalGarage } from '../profiles/local.ts';

type Damage = Extract<GarageCommand, { kind: 'damage' }>;

// Keep relative losses in order, including across a failed write. A retry
// reuses the event ID in case the transaction actually committed.
export function createSoloSaves(save: typeof saveLocalGarage) {
  const pending: Damage[] = [];
  let tail = Promise.resolve();

  function enqueue<T>(operation: () => Promise<T>) {
    const result = tail.then(operation);
    tail = result.then(() => {});
    return result;
  }

  async function flush() {
    let receipt;
    while (pending[0]) {
      const saved = await save(pending[0]);
      if (typeof saved === 'string') return saved;
      receipt = saved.receipt;
      pending.shift();
    }
    return receipt;
  }

  return {
    damage(command: Damage) {
      return enqueue(async () => {
        pending.push(command);
        return flush();
      });
    },
    afterDamage<T>(operation: () => Promise<T>) {
      return enqueue(async () => {
        if (typeof (await flush()) === 'string') return 'unavailable' as const;
        return operation();
      });
    },
    finish: () => enqueue(flush),
  };
}
