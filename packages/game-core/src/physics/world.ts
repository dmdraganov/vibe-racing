import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsSettings } from '@game/content';

let initialization: ReturnType<typeof RAPIER.init> | undefined;

export function preparePhysics() {
  return (initialization ??= RAPIER.init().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  }));
}

export async function createWorld({ gravity, tickRate }: PhysicsSettings) {
  if (!Number.isFinite(tickRate) || tickRate <= 0) {
    throw new RangeError('tickRate must be finite and positive');
  }
  await preparePhysics();
  const world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
  world.timestep = 1 / tickRate;
  return world;
}
