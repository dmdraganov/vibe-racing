import type { RaceSettings } from '@game/content';

/** One clock per attempt, shared by every participant. Times are in ticks. */
export function createRaceClock(rules: RaceSettings, tickRate: number) {
  const countdown = Math.round(rules.countdownSeconds * tickRate);
  const wait = rules.finishWaitSeconds * tickRate;
  let tick = -countdown;
  let deadline = rules.timeoutSeconds * tickRate;

  return {
    tickRate,
    get phase(): 'countdown' | 'racing' {
      return tick < 0 ? 'countdown' : 'racing';
    },
    get tick() {
      return tick;
    },
    get elapsedSeconds() {
      return Math.max(0, Math.min(tick, deadline)) / tickRate;
    },
    get remainingSeconds() {
      return (tick < 0 ? -tick : Math.max(0, deadline - tick)) / tickRate;
    },
    get expired() {
      return tick >= deadline;
    },
    advance() {
      return ++tick > 0;
    },
    accepts(fraction: number) {
      return tick - 1 + fraction <= deadline;
    },
    finish(fraction: number) {
      const finish = tick - 1 + fraction;
      // Several cars may finish in this step, in any iteration order.
      deadline = Math.min(deadline, finish + wait);
      return finish / tickRate;
    },
  };
}

export type RaceClock = ReturnType<typeof createRaceClock>;
