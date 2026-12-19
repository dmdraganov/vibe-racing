import { expect, test } from 'vitest';
import { frameReport } from '../frame-report.ts';

test('замер учитывает зависание в среднем FPS и верхних процентилях', () => {
  const intervals = [1100, 100, 50, ...Array<number>(97).fill(10)];
  expect(frameReport(intervals)).toEqual({
    count: 100,
    durationMs: 2220,
    fps: 100_000 / 2220,
    p50Ms: 10,
    p95Ms: 10,
    p99Ms: 100,
    maxMs: 1100,
    over50Ms: 2,
    over100Ms: 1,
    over1000Ms: 1,
  });
  expect(intervals[0]).toBe(1100);
});

test('отсутствие кадров не считается замером FPS', () => {
  expect(frameReport([])).toMatchObject({ fps: null, p95Ms: null, count: 0 });
});
