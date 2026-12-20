import { expect, test } from 'vitest';
import {
  enqueueProfileWrite,
  pendingProfileWrite,
} from '../../apps/server/src/rooms/profile-writes.ts';

test('запись DNF ждёт эвакуацию своего профиля, другой игрок продолжает заезд', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const saved: string[] = [];
  const tow = enqueueProfileWrite('driver', async () => {
    await gate;
    saved.push('evacuated');
  });
  const record = enqueueProfileWrite('driver', async () => saved.push('dnf'));
  const reconnect = pendingProfileWrite('driver');
  await enqueueProfileWrite('other', async () => saved.push('finished'));
  expect(saved).toEqual(['finished']);
  release();
  await reconnect;
  expect(saved).toEqual(['finished', 'evacuated', 'dnf']);
  expect(pendingProfileWrite('driver')).toBeUndefined();
  await Promise.all([tow, record]);
});
