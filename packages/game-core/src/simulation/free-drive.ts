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
  yawRate: number;
  damageCooldowns?: { barrier: number; ticks: number }[];
}

// Strongest barrier contact of a step, for effects only.
export interface BarrierContact extends Point3 {
  // Unit vector from the barrier towards the car.
  normalX: number;
  normalZ: number;
  // Sliding velocity of the body at the contact, along the barrier.
  velocityX: number;
  velocityZ: number;
  // Speed removed along the normal, m/s.
  impact: number;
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

// Corner radius of the car body, m.
const cornerRadius = 0.25;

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
  const driver = createDriver(vehicle, nitro, surfaceGrip, physics);
  const dt = world.timestep;
  const roadHeight = createRoadHeight(area.roadGraph);
  let yaw = area.spawn.rotation;
  let nitroActive = false;
  let impactSpeed = 0;
  let contact: BarrierContact | undefined;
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
        .setFriction(physics.barrierFriction)
        .setRestitution(physics.barrierRestitution)
    );
    barrierIds.set(barrier.handle, barrierIds.size);
  }
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setGravityScale(0)
      // Locking Y as well makes Rapier 0.21 drop contact friction altogether.
      // The road sets the height after every step instead.
      .enabledRotations(false, true, false)
      .setCcdEnabled(true)
      .setCanSleep(false)
  );
  const car = world.createCollider(
    // Rounded corners slide over barrier joints instead of catching on them.
    RAPIER.ColliderDesc.roundCuboid(
      vehicle.width / 2 - cornerRadius,
      0.45 - cornerRadius,
      vehicle.length / 2 - cornerRadius,
      cornerRadius
    )
      .setMass(vehicle.mass)
      .setFriction(physics.barrierFriction)
      .setRestitution(physics.barrierRestitution),
    body
  );

  function resolveImpacts(velocity: { x: number; z: number }) {
    impactSpeed = 0;
    contact = undefined;
    for (const [id, ticks] of cooldowns) {
      if (ticks <= 1) cooldowns.delete(id);
      else cooldowns.set(id, ticks - 1);
    }
    const after = body.linvel();
    world.contactPairsWith(car, (other) => {
      const id = barrierIds.get(other.handle);
      if (id === undefined) return;
      let speed = 0;
      world.contactPair(car, other, (manifold, flipped) => {
        // Static barriers: orient the normal from the barrier towards the car.
        const normal = manifold.normal();
        const length = Math.hypot(normal.x, normal.z);
        if (length < 0.5) return;
        const sign = (flipped ? 1 : -1) / length;
        const x = normal.x * sign;
        const z = normal.z * sign;
        // Rapier omits the impulse of some substeps, so check the velocity too.
        const impact = (after.x - velocity.x) * x + (after.z - velocity.z) * z;
        let touching = impact > 0.3;
        for (let i = 0; !touching && i < manifold.numContacts(); i++)
          touching = manifold.contactImpulse(i) > 0;
        if (!touching) return;
        speed = Math.max(speed, -(velocity.x * x + velocity.z * z));
        recordContact(manifold, x, z, impact);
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

  function recordContact(
    manifold: RAPIER.TempContactManifold,
    normalX: number,
    normalZ: number,
    impact: number
  ) {
    if (contact && contact.impact >= impact) return;
    let point: Point3 | null = null;
    let closest = Infinity;
    for (let i = 0; i < manifold.numSolverContacts(); i++) {
      const distance = manifold.solverContactDist(i);
      if (distance >= closest) continue;
      closest = distance;
      point = manifold.solverContactPoint(i);
    }
    if (!point) return;
    const center = body.translation();
    const velocity = body.linvel();
    const rate = body.angvel().y;
    const x = velocity.x + rate * (point.z - center.z);
    const z = velocity.z - rate * (point.x - center.x);
    const into = x * normalX + z * normalZ;
    contact = {
      x: point.x,
      y: point.y,
      z: point.z,
      normalX,
      normalZ,
      velocityX: x - into * normalX,
      velocityZ: z - into * normalZ,
      impact: Math.max(0, impact),
    };
  }

  // Crumpling panels resist sliding on top of the solver's dry friction.
  function scrape() {
    if (!contact) return;
    const { normalX, normalZ, impact } = contact;
    const { x, y, z } = body.linvel();
    const along = x * normalZ - z * normalX;
    // A mere touch barely slows the car; 2 m/s² of pressure is a full scrape.
    const pressure = Math.min(1, impact / (2 * dt));
    const drag =
      (physics.scrapeDrag + physics.scrapeDragRate * Math.abs(along)) *
      pressure *
      dt;
    const lost = Math.sign(along) * Math.min(Math.abs(along), drag);
    body.setLinvel({ x: x - lost * normalZ, y, z: z + lost * normalX }, true);
  }

  function place(pose: RoadPose) {
    impactSpeed = 0;
    contact = undefined;
    cooldowns.clear();
    const [x, y, z] = pose.position;
    yaw = pose.rotation;
    body.setTranslation({ x, y: y + 0.5, z }, true);
    body.setRotation(roadRotation(yaw), true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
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
    get contact() {
      return contact;
    },
    snapshot(): DriveSnapshot {
      const { x, z } = body.linvel();
      return {
        ...getState(),
        ...driver.snapshot(),
        velocityX: x,
        velocityZ: z,
        yawRate: body.angvel().y,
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
      contact = undefined;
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
      body.setAngvel({ x: 0, y: state.yawRate, z: 0 }, true);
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
        body.angvel().y,
        dt,
        weatherGrip,
        damageFactor(hp)
      );
      nitroActive = next.nitroActive;
      // Start from the snapshot value so that replayed steps match exactly.
      body.setRotation(roadRotation(yaw), true);
      body.setLinvel({ ...next.velocity, y: 0 }, true);
      body.setAngvel({ x: 0, y: next.yawRate, z: 0 }, true);
      const from = body.rotation();
      const level = body.translation().y;
      world.step();
      const to = body.rotation();
      // Accumulate the turn so that yaw stays continuous past ±π.
      yaw +=
        2 *
        Math.atan2(
          from.w * to.y - from.y * to.w,
          from.w * to.w + from.y * to.y
        );
      resolveImpacts(next.velocity);
      scrape();
      const { x, y, z } = body.translation();
      const height = roadHeight(x, level - 0.5, z) + 0.5;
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
    // Finds the barrier touched by another car, whose contacts are not simulated.
    contactAt(
      pose: Point3 & { yaw: number; velocityX: number; velocityZ: number },
      size: Pick<VehicleHandling, 'width' | 'length'>
    ): BarrierContact | undefined {
      const gap = 0.06;
      const center = { x: pose.x, y: pose.y + 0.5, z: pose.z };
      const shape = new RAPIER.Cuboid(
        size.width / 2 + gap,
        0.45,
        size.length / 2 + gap
      );
      const rotation = roadRotation(pose.yaw);
      let result: BarrierContact | undefined;
      world.intersectionsWithShape(
        center,
        rotation,
        shape,
        (barrier) => {
          const touch = barrier.contactShape(shape, center, rotation, 0);
          if (!touch) return true;
          const { x, z } = touch.normal1;
          const length = Math.hypot(x, z);
          if (length < 0.5) return true;
          const normalX = x / length;
          const normalZ = z / length;
          const into = pose.velocityX * normalX + pose.velocityZ * normalZ;
          result = {
            ...touch.point1,
            normalX,
            normalZ,
            velocityX: pose.velocityX - into * normalX,
            velocityZ: pose.velocityZ - into * normalZ,
            impact: 0,
          };
          return false;
        },
        RAPIER.QueryFilterFlags.ONLY_FIXED
      );
      return result;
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
