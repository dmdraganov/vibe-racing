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
import { createRoadHeight } from '../tracks/road-height.ts';
import {
  createDriver,
  type DriverState,
  type DrivingInput,
} from '../vehicles/driver.ts';
import { clampVehicleHp, fullVehicleHp } from '../vehicles/health.ts';

export interface DriveState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  hp: number;
  nitro: number;
  nitroActive: boolean;
}

export interface DriveSnapshot extends DriveState, DriverState {
  velocityX: number;
  velocityZ: number;
  damageCooldowns?: { barrier: number; ticks: number }[];
}

function damageFactor(hp: number) {
  if (hp >= 80) return 1;
  if (hp >= 50) return 0.95;
  if (hp >= 20) return 0.85;
  return hp > 0 ? 0.7 : 0;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

function roadRotation(yaw: number, pitch = 0) {
  const s = Math.sin(yaw / 2);
  const c = Math.cos(yaw / 2);
  const p = Math.sin(pitch / 2);
  const q = Math.cos(pitch / 2);
  return { x: c * p, y: s * q, z: -s * p, w: c * q };
}

export async function createFreeDrive(
  physics: PhysicsSettings,
  area: DrivingAreaConfig,
  vehicle: VehicleHandling,
  nitro: NitroConfig,
  surfaceGrip: number,
  initialHp = fullVehicleHp
) {
  const world = await createWorld(physics);
  const driver = createDriver(vehicle, nitro, surfaceGrip);
  const dt = world.timestep;
  const roadHeight = createRoadHeight(area.roadGraph);
  let yaw = area.spawn.rotation;
  let nitroActive = false;
  let impactSpeed = 0;
  let hp = fullVehicleHp;
  const barrierIds = new Map<number, number>();
  const cooldowns = new Map<number, number>();
  const cooldownTicks = Math.ceil(0.5 * physics.tickRate);

  function setHp(value: number) {
    hp = clampVehicleHp(value);
    if (hp === 0) nitroActive = false;
  }
  setHp(initialHp);

  for (const {
    position: [x, y, z],
    halfExtents: [hx, hy, hz],
    rotation = 0,
    pitch = 0,
  } of area.barriers) {
    const barrier = world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setRotation(roadRotation(rotation, pitch))
        .setFriction(0.35)
    );
    barrierIds.set(barrier.handle, barrierIds.size);
  }
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setGravityScale(0)
      .enabledTranslations(true, false, true)
      .lockRotations()
      .setCcdEnabled(true)
      .setCanSleep(false)
  );
  const car = world.createCollider(
    RAPIER.ColliderDesc.cuboid(vehicle.width / 2, 0.45, vehicle.length / 2)
      .setMass(vehicle.mass)
      .setFriction(0.35),
    body
  );

  function resolveImpacts(velocity: { x: number; z: number }) {
    impactSpeed = 0;
    for (const [id, ticks] of cooldowns) {
      if (ticks <= 1) cooldowns.delete(id);
      else cooldowns.set(id, ticks - 1);
    }
    world.contactPairsWith(car, (other) => {
      const id = barrierIds.get(other.handle);
      if (id === undefined) return;
      let speed = 0;
      world.contactPair(car, other, (manifold, flipped) => {
        for (let i = 0; i < manifold.numContacts(); i++) {
          if (manifold.contactImpulse(i) <= 0) continue;
          // Static barriers: orient the normal from the car toward the barrier.
          const normal = manifold.normal();
          const projection = velocity.x * normal.x + velocity.z * normal.z;
          speed = Math.max(speed, flipped ? -projection : projection);
          break;
        }
      });
      impactSpeed = Math.max(impactSpeed, speed);
      if (cooldowns.has(id) || hp === 0) return;
      const damage = Math.min(35, Math.round(Math.max(0, speed - 4) * 1.5));
      if (damage > 0) {
        setHp(hp - damage);
        cooldowns.set(id, cooldownTicks);
      }
    });
  }

  function place(pose: RoadPose) {
    impactSpeed = 0;
    cooldowns.clear();
    const [x, y, z] = pose.position;
    yaw = pose.rotation;
    body.setTranslation({ x, y: y + 0.5, z }, true);
    body.setRotation(roadRotation(yaw), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    driver.centerSteering();
    nitroActive = false;
  }

  function getState(): DriveState {
    const { x, y, z } = body.translation();
    const velocity = body.linvel();
    return {
      x,
      y: y - 0.5,
      z,
      yaw,
      speed: Math.hypot(velocity.x, velocity.z),
      hp,
      nitro: driver.nitro,
      nitroActive,
    };
  }

  place(area.spawn);
  // Populate Rapier's scene queries before the first rendered frame.
  world.step();
  return {
    getState,
    setHp,
    get impactSpeed() {
      return impactSpeed;
    },
    snapshot(): DriveSnapshot {
      const { x, z } = body.linvel();
      return {
        ...getState(),
        ...driver.snapshot(),
        velocityX: x,
        velocityZ: z,
        ...(cooldowns.size && {
          damageCooldowns: Array.from(cooldowns, ([barrier, ticks]) => ({
            barrier,
            ticks,
          })),
        }),
      };
    },
    restore(state: DriveSnapshot, contacts = state.damageCooldowns) {
      impactSpeed = 0;
      yaw = state.yaw;
      nitroActive = state.nitroActive;
      setHp(state.hp);
      cooldowns.clear();
      for (const { barrier, ticks } of contacts ?? [])
        cooldowns.set(barrier, ticks);
      driver.restore(state);
      body.setTranslation({ x: state.x, y: state.y + 0.5, z: state.z }, true);
      body.setRotation(roadRotation(yaw), true);
      body.setLinvel({ x: state.velocityX, y: 0, z: state.velocityZ }, true);
      return getState();
    },
    place(pose: RoadPose, refillNitro = false) {
      place(pose);
      if (refillNitro) driver.refillNitro();
      return getState();
    },
    step(input: DrivingInput, weatherGrip = 1) {
      const next = driver.step(
        input,
        body.linvel(),
        yaw,
        dt,
        weatherGrip,
        damageFactor(hp)
      );
      yaw = next.yaw;
      nitroActive = next.nitroActive;
      body.setRotation(roadRotation(yaw), true);
      body.setLinvel({ ...next.velocity, y: 0 }, true);
      world.step();
      resolveImpacts(next.velocity);
      const { x, y, z } = body.translation();
      const height = roadHeight(x, y - 0.5, z) + 0.5;
      if (height !== y) body.setTranslation({ x, y: height, z }, true);
      return getState();
    },
    reset() {
      const { x, y, z } = body.translation();
      const pose = area.roadGraph
        ? nearestSafeRoadPose(
            area,
            x,
            y - 0.5,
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
