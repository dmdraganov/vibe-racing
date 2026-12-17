import RAPIER from '@dimforge/rapier3d-compat';
import { settings } from '@game/content';
import { createWorld } from '@game/core';
import { expect, test } from 'vitest';

test('за секунду падения в Rapier скорость меняется на величину ускорения', async () => {
  const world = await createWorld(settings.physics);
  try {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setAdditionalMass(1));
    for (let i = 0; i < settings.physics.tickRate; i++) world.step();
    expect(body.linvel().y).toBeCloseTo(settings.physics.gravity, 3);
  } finally {
    world.free();
  }
});
