import { setTimeout as delay } from 'node:timers/promises';
import { reportFailure } from '../diagnostics.ts';

// A DNF can be produced on the same tick as a tow. Keep the two writes in
// order even if the driver leaves, joins another room or a retry is needed.
const pending = new Map<string, Promise<void>>();

export function pendingProfileWrite(profileId: string) {
  return pending.get(profileId);
}

export function enqueueProfileWrite<T>(
  profileId: string,
  write: () => Promise<T>
) {
  const task = Promise.resolve(pending.get(profileId)).then(write);
  const cleanup = () => {
    if (pending.get(profileId) === done) pending.delete(profileId);
  };
  const done = task.then(cleanup, cleanup);
  pending.set(profileId, done);
  return task;
}

// Do not reserve a seat indefinitely while queued writes recover. Check the
// tail again after waiting: the previous room may have just posted results.
export async function readAfterWrites<T>(
  profileId: string,
  read: () => Promise<T>
) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<false>((resolve) => {
    timeout = setTimeout(() => resolve(false), 6000);
  });
  try {
    for (
      let tail = pending.get(profileId);
      tail;
      tail = pending.get(profileId)
    ) {
      if ((await Promise.race([tail, expired])) === false) return;
    }
    return enqueueProfileWrite(profileId, read);
  } finally {
    clearTimeout(timeout);
  }
}

// Keep the head of the queue, including its original event id, until the
// database gives a definitive answer. A lost COMMIT response is ambiguous.
export async function retryWrite<T>(
  save: () => Promise<T>,
  delayed?: () => void,
  wait: (ms: number) => Promise<void> = delay
) {
  const backoff = [250, 1000, 4000];
  for (let attempt = 0; ; attempt++) {
    const result = await save();
    if (result !== 'unavailable') return result;
    if (attempt === backoff.length) {
      reportFailure('write-delayed');
      // Transport failures must not discard the head of the queue.
      try {
        delayed?.();
      } catch {
        reportFailure('profile-notification');
      }
    }
    await wait(backoff[attempt] ?? 10_000);
  }
}
