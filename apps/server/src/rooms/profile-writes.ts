import { setTimeout as delay } from 'node:timers/promises';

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

export async function retryWrite<T>(save: () => Promise<T>) {
  let result = await save();
  for (const ms of [250, 1000, 4000]) {
    if (result !== 'unavailable') break;
    await delay(ms);
    result = await save();
  }
  return result;
}
