import RAPIER from '@dimforge/rapier3d-compat';
import type {
  DrivingAreaConfig,
  NitroConfig,
  PhysicsSettings,
  RoadPose,
  VehicleHandling,
} from '@game/content';
import { createWorld } from '../physics/world.ts';
import {
  nearestRoadPose,
  nearestSafeRoadPose,
} from '../tracks/nearest-road.ts';
import {
  createDriver,
  type DriverState,
  type DrivingInput,
} from '../vehicles/driver.ts';

export interface DriveState {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  nitro: number;
  nitroActive: boolean;
}

export interface DriveSnapshot extends DriveState, DriverState {
  velocityX: number;
  velocityZ: number;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

function yawRotation(yaw: number) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

export async function createFreeDrive(
  physics: PhysicsSettings,
  area: DrivingAreaConfig,
  vehicle: VehicleHandling,
  nitro: NitroConfig,
  surfaceGrip: number
) {
  const world = await createWorld(physics);
  const driver = createDriver(vehicle, nitro, surfaceGrip);
  const dt = world.timestep;
  let yaw = area.spawn.rotation;
  let nitroActive = false;

  for (const {
    position: [x, y, z],
    halfExtents: [hx, hy, hz],
    rotation = 0,
  } of area.barriers) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setRotation(yawRotation(rotation))
        .setFriction(0.35)
    );
  }
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setGravityScale(0)
      .enabledTranslations(true, false, true)
      .lockRotations()
      .setCcdEnabled(true)
      .setCanSleep(false)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(vehicle.width / 2, 0.45, vehicle.length / 2)
      .setMass(vehicle.mass)
      .setFriction(0.35),
    body
  );

  function place(pose: RoadPose) {
    const [x, y, z] = pose.position;
    yaw = pose.rotation;
    body.setTranslation({ x, y: y + 0.5, z }, true);
    body.setRotation(yawRotation(yaw), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    driver.centerSteering();
    nitroActive = false;
  }

  function getState(): DriveState {
    const { x, z } = body.translation();
    const velocity = body.linvel();
    return {
      x,
      z,
      yaw,
      speed: Math.hypot(velocity.x, velocity.z),
      nitro: driver.nitro,
      nitroActive,
    };
  }

  place(area.spawn);
  // Populate Rapier's scene queries before the first rendered frame.
  world.step();
  return {
    getState,
    snapshot(): DriveSnapshot {
      const { x, z } = body.linvel();
      return {
        ...getState(),
        ...driver.snapshot(),
        velocityX: x,
        velocityZ: z,
      };
    },
    restore(state: DriveSnapshot) {
      yaw = state.yaw;
      nitroActive = state.nitroActive;
      driver.restore(state);
      body.setTranslation(
        { x: state.x, y: body.translation().y, z: state.z },
        true
      );
      body.setRotation(yawRotation(yaw), true);
      body.setLinvel({ x: state.velocityX, y: 0, z: state.velocityZ }, true);
      return getState();
    },
    place(pose: RoadPose, refillNitro = false) {
      place(pose);
      if (refillNitro) driver.refillNitro();
      return getState();
    },
    step(input: DrivingInput) {
      const next = driver.step(input, body.linvel(), yaw, dt);
      yaw = next.yaw;
      nitroActive = next.nitroActive;
      body.setRotation(yawRotation(yaw), true);
      body.setLinvel({ ...next.velocity, y: 0 }, true);
      world.step();
      return getState();
    },
    reset() {
      const { x, z } = body.translation();
      const pose = area.roadGraph
        ? nearestSafeRoadPose(
            area,
            x,
            z,
            yaw,
            Math.hypot(vehicle.width, vehicle.length) / 2 + 0.2
          )
        : nearestRoadPose(area.road, x, z);
      place(pose ?? area.spawn);
      return getState();
    },
    castBarrierRay(origin: Point3, direction: Point3, distance: number) {
      return world.castRay(
        new RAPIER.Ray(origin, direction),
        distance,
        true,
        RAPIER.QueryFilterFlags.ONLY_FIXED
      )?.timeOfImpact;
    },
    dispose() {
      world.free();
    },
  };
}

export type FreeDrive = Awaited<ReturnType<typeof createFreeDrive>>;
