import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { DriveState, FreeDrive } from '@game/core';

export function createChaseCamera(
  scene: Scene,
  castBarrierRay: FreeDrive['castBarrierRay'],
  topSpeed: number
) {
  const camera = new FreeCamera('chase', Vector3.Zero(), scene);
  camera.minZ = 0.1;
  camera.maxZ = 650;
  const target = Vector3.Zero();
  const offset = Vector3.Zero();
  let yaw = 0;
  let clearance = 1;
  let fov = 65;

  return {
    setTopSpeed(value: number) {
      topSpeed = value;
    },
    update(state: DriveState, dt: number, snap = false) {
      const turn = state.yaw - yaw;
      yaw = snap
        ? state.yaw
        : yaw +
          Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-7 * dt));
      target.set(state.x, state.y + 0.85, state.z);
      offset.set(-Math.sin(yaw) * 6, 1.95, -Math.cos(yaw) * 6);
      const distance = offset.length();
      offset.scaleInPlace(1 / distance);
      const hit = castBarrierRay(target, offset, distance);
      const available =
        hit === undefined ? 1 : Math.max(0.06, (hit - 0.23) / distance);
      clearance = snap
        ? available
        : Math.min(
            available,
            clearance + (1 - clearance) * (1 - Math.exp(-5 * dt))
          );
      camera.position
        .copyFrom(target)
        .addInPlace(offset.scaleInPlace(distance * clearance));
      // Keep the collision ray on the car, but leave room for the skyline.
      target.y += 0.58 * clearance;
      camera.setTarget(target);
      const targetFov = 65 + 20 * Math.min(1, state.speed / (topSpeed * 0.75));
      fov = snap
        ? targetFov
        : fov + (targetFov - fov) * (1 - Math.exp(-5 * dt));
      camera.fov = (fov * Math.PI) / 180;
    },
  };
}
