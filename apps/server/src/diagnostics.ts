type Failure =
  | 'database-pool'
  | 'database-connection'
  | 'profile-login'
  | 'garage-write'
  | 'result-write'
  | 'write-delayed'
  | 'profile-notification'
  | 'garage-action'
  | 'damage'
  | 'result';

// Driver errors may contain SQL parameters or connection strings.
const nextReport = new Map<Failure, number>();

export function reportFailure(category: Failure) {
  const now = performance.now();
  if (now < (nextReport.get(category) ?? 0)) return;
  nextReport.set(category, now + 30_000);
  console.warn('[server]', category);
}
