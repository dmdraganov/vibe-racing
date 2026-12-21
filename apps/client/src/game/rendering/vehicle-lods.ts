export const carThresholds = [16, 42, 95] as const;
const retryDelaysMs = [1000, 4000];
const fallbackOrder = [...carThresholds.map((_, index) => index + 1), 0];

export function vehicleLodPath(path: string, level: number) {
  return path.replace(/-lod0\.glb$/, `-lod${level}.glb`);
}

type LoadResult<T> =
  | { status: 'loaded'; model: T }
  | { status: 'unavailable' | 'invalid' | 'disposed' };

// Each car has its own desired level. The loader shares files across cars.
// Only retry the desired level, driven by frames, with no timers after disposal.
export function createVehicleLods<T extends object>(
  load: (level: number) => Promise<LoadResult<T>>,
  show: (model: T | null) => void,
  now: () => number
) {
  const models = new Map<number, T>();
  const pending = new Set<number>();
  const failures = new Map<number, { attempts: number; retryAt: number }>();
  let target = 0;
  let failureReported = false;

  async function request(level: number): Promise<void> {
    pending.add(level);
    const result = await load(level);
    pending.delete(level);
    if (result.status === 'disposed') return;
    if (result.status === 'loaded') {
      failures.delete(level);
      models.set(level, result.model);
      if (models.size === 1 || level === target) show(result.model);
      return;
    }

    const attempts = failures.get(level)?.attempts ?? 0;
    const delay =
      result.status === 'unavailable' ? retryDelaysMs[attempts] : undefined;
    failures.set(level, {
      attempts: attempts + 1,
      retryAt: delay === undefined ? Infinity : now() + delay,
    });
    if (models.size || pending.size || failureReported) return;
    const next = fallbackOrder.find((index) => !failures.has(index));
    if (next !== undefined) return request(next);
    failureReported = true;
    show(null);
  }

  return (level: number) => {
    target = level;
    const model = models.get(level);
    if (model) return show(model);
    if (pending.has(level) || now() < (failures.get(level)?.retryAt ?? 0))
      return;
    return request(level);
  };
}
