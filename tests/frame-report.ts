export function distribution(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const percentile = (p: number) =>
    sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return {
    count: sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
    maxMs: sorted.at(-1) ?? null,
  };
}

export function frameReport(intervals: number[]) {
  const durationMs = intervals.reduce((sum, dt) => sum + dt, 0);
  return {
    ...distribution(intervals),
    durationMs,
    fps: durationMs ? (1000 * intervals.length) / durationMs : null,
    over50Ms: intervals.filter((dt) => dt > 50).length,
    over100Ms: intervals.filter((dt) => dt > 100).length,
    over1000Ms: intervals.filter((dt) => dt > 1000).length,
  };
}
