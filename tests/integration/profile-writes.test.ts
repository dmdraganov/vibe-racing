import { expect, test } from 'vitest';
import {
  enqueueProfileWrite,
  pendingProfileWrite,
  readAfterWrites,
  retryWrite,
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

test('после долгого сбоя эвакуация восстанавливается раньше DNF', async () => {
  const saved: string[] = [];
  let failures = 6;
  const tow = enqueueProfileWrite('delayed', () =>
    retryWrite(
      async () => {
        if (failures-- > 0) return 'unavailable';
        saved.push('tow');
        return 'saved';
      },
      () => saved.push('delayed'),
      async () => {}
    )
  );
  const dnf = enqueueProfileWrite('delayed', async () => saved.push('dnf'));
  await Promise.all([tow, dnf]);
  expect(saved).toEqual(['delayed', 'tow', 'dnf']);
  expect(pendingProfileWrite('delayed')).toBeUndefined();
});

test('окончательный отказ не задерживает следующую запись', async () => {
  const rejected = enqueueProfileWrite('rejected', () =>
    retryWrite(async () => 'conflict')
  );
  const next = enqueueProfileWrite('rejected', async () => 'saved');
  expect(await rejected).toBe('conflict');
  expect(await next).toBe('saved');
});

test('при повторном входе учитывается и результат, добавленный за время ожидания', async () => {
  const saved: string[] = [];
  const tow = enqueueProfileWrite('rejoin', async () => saved.push('tow'));
  const read = readAfterWrites('rejoin', async () => [...saved]);
  const result = enqueueProfileWrite('rejoin', async () => saved.push('dnf'));
  await Promise.all([tow, result]);
  expect(await read).toEqual(['tow', 'dnf']);
});
