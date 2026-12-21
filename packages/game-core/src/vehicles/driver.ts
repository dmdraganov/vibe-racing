import type {
  NitroConfig,
  PhysicsSettings,
  VehicleHandling,
} from '@game/content';

export interface DrivingInput {
  throttle: boolean;
  brake: boolean;
  steering: -1 | 0 | 1;
  handbrake: boolean;
  nitro: boolean;
}

export const idleDrivingInput: DrivingInput = {
  throttle: false,
  brake: false,
  steering: 0,
  handbrake: false,
  nitro: false,
};

interface Velocity {
  x: number;
  z: number;
}

export interface DriverState {
  steering: number;
  nitro: number;
  rechargeDelay: number;
}

export function createDriver(
  profile: VehicleHandling,
  nitroConfig: NitroConfig,
  surfaceGrip: number,
  tires: Pick<
    PhysicsSettings,
    'tireAcceleration' | 'yawResponse' | 'yawAcceleration' | 'selfAlignment'
  >
) {
  let steering = 0;
  let nitro = nitroConfig.capacity;
  let rechargeDelay = 0;
  const stopped = 0.2;

  function step(
    input: DrivingInput,
    velocity: Velocity,
    yaw: number,
    yawRate: number,
    dt: number,
    weatherGrip: number,
    damageFactor: number
  ) {
    const grip = Math.max(
      0.35,
      Math.min(1.3, profile.grip * weatherGrip * surfaceGrip)
    );
    const speed = velocity.x * Math.sin(yaw) + velocity.z * Math.cos(yaw);
    steering +=
      (input.steering - steering) *
      (1 - Math.exp(-profile.steeringResponse * dt));
    const turningSpeed =
      Math.min(1, Math.abs(speed) / 4) / (1 + Math.abs(speed) / 35);
    const tireLimit = tires.tireAcceleration * grip;
    let targetRate = 0;
    if (Math.abs(speed) >= stopped) {
      targetRate =
        steering * profile.steeringRate * Math.sign(speed) * turningSpeed;
      if (!input.handbrake) {
        // Front tyres cannot turn the car faster than the grip bends its path.
        const limit = tireLimit / Math.abs(speed);
        targetRate = Math.max(-limit, Math.min(limit, targetRate));
        const slide = velocity.x * Math.cos(yaw) - velocity.z * Math.sin(yaw);
        if (speed > 0)
          targetRate += tires.selfAlignment * Math.atan2(slide, speed);
      }
    }
    // Impacts spin the body; the tyres need time to bring it back.
    const maxTurn = tires.yawAcceleration * grip * dt;
    const turn = Math.max(
      -maxTurn,
      Math.min(
        maxTurn,
        (targetRate - yawRate) * (1 - Math.exp(-tires.yawResponse * dt))
      )
    );
    const nextRate = yawRate + turn;
    const heading = yaw + nextRate * dt;
    const forwardX = Math.sin(heading);
    const forwardZ = Math.cos(heading);
    // Project the existing velocity onto the new heading to retain lateral inertia.
    const forward = velocity.x * forwardX + velocity.z * forwardZ;
    const sideways = velocity.x * forwardZ - velocity.z * forwardX;
    const direction = Number(input.throttle) - Number(input.brake);
    const shifting =
      (direction > 0 && forward < -stopped) ||
      (direction < 0 && forward > stopped);
    const braking = shifting || (input.throttle && input.brake);
    const nitroActive =
      damageFactor > 0 &&
      input.nitro &&
      direction === 1 &&
      forward > nitroConfig.minimumSpeed &&
      nitro > 0;

    if (nitroActive) {
      nitro = Math.max(0, nitro - nitroConfig.burnRate * dt);
      if (nitro < 1e-8) nitro = 0;
      rechargeDelay = nitroConfig.rechargeDelay;
    } else {
      const rechargeTime = Math.max(0, dt - rechargeDelay);
      rechargeDelay = Math.max(0, rechargeDelay - dt);
      nitro = Math.min(
        nitroConfig.capacity,
        nitro + rechargeTime * nitroConfig.rechargeRate
      );
    }

    const limit =
      direction < 0
        ? profile.reverseSpeed
        : profile.topSpeed *
          damageFactor *
          (nitroActive ? nitroConfig.speedMultiplier : 1);
    const acceleration =
      braking || damageFactor === 0
        ? 0
        : direction *
          profile.acceleration *
          damageFactor *
          Math.max(0, 1 - Math.abs(forward) / limit) *
          Math.min(1, grip) *
          (nitroActive ? nitroConfig.accelerationMultiplier : 1);
    const drag = Math.abs(forward) > 0.01 ? 0.12 + 0.0008 * forward ** 2 : 0;
    const brake =
      grip * profile.braking * (Number(braking) + (input.handbrake ? 0.25 : 0));
    const rolling =
      Math.sign(forward) * Math.max(0, Math.abs(forward) - (drag + brake) * dt);
    const longitudinal = rolling + acceleration * dt;
    // Acceleration, braking and cornering share the same grip. The remainder
    // bends the path; beyond it the car slides outwards.
    const used = Math.abs(acceleration) + brake;
    const cornering =
      Math.sqrt(Math.max(0.15 * tireLimit ** 2, tireLimit ** 2 - used ** 2)) *
      (input.handbrake ? (1 + profile.handbrakeGrip) / 2 : 1);
    const damped =
      Math.abs(sideways) *
      (1 -
        Math.exp(
          -profile.lateralDamping *
            grip *
            (input.handbrake ? profile.handbrakeGrip : 1) *
            dt
        ));
    const lateral =
      sideways - Math.sign(sideways) * Math.min(damped, cornering * dt);
    return {
      yawRate: nextRate,
      velocity: {
        x: forwardX * longitudinal + forwardZ * lateral,
        z: forwardZ * longitudinal - forwardX * lateral,
      },
      nitroActive,
    };
  }

  return {
    step,
    snapshot(): DriverState {
      return { steering, nitro, rechargeDelay };
    },
    restore(state: DriverState) {
      ({ steering, nitro, rechargeDelay } = state);
    },
    get nitro() {
      return nitro;
    },
    centerSteering() {
      steering = 0;
    },
    refillNitro() {
      nitro = nitroConfig.capacity;
      rechargeDelay = 0;
    },
  };
}
