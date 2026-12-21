import { settings } from '@game/content';
import {
  environmentAt,
  type DriveState,
  type FreeDrive,
  type WeatherSchedule,
} from '@game/core';
import {
  decodeCooldowns,
  raceNetwork,
  type InputFrame,
  type InputPacket,
  type RacePlayer,
} from '@game/protocol';

export function angleDelta(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function createPrediction(
  drive: FreeDrive,
  send: (packet: InputPacket) => void
) {
  let sequence = 0;
  let revision = -1;
  let pending: InputPacket[] = [];
  let unbatched: InputFrame | undefined;
  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  let offsetYaw = 0;
  let snap = true;
  let tick = 0;
  let weather: WeatherSchedule;

  function simulate(input: InputFrame) {
    const { grip } = environmentAt(
      ++tick,
      weather,
      settings.environment,
      settings.physics.tickRate
    );
    drive.step(input, grip);
  }

  function step(input: InputFrame) {
    if (revision < 0) return;
    simulate(input);
    if (!unbatched) {
      unbatched = { ...input };
      return;
    }
    const packet: InputPacket = {
      seq: ++sequence,
      revision,
      frames: [unbatched, { ...input }],
    };
    unbatched = undefined;
    pending.push(packet);
    if (pending.length > 30) pending.shift();
    send(packet);
  }

  return {
    step,
    suspend() {
      revision = -1;
      pending = [];
      unbatched = undefined;
    },
    replaceDrive(next: FreeDrive) {
      drive = next;
      revision = -1;
    },
    neutral() {
      if (revision < 0) return;
      // The server drops its queued frames on receipt, including any still in transit.
      pending = [];
      unbatched = undefined;
      send({ seq: ++sequence, revision, frames: [] });
    },
    reconcile(
      player: RacePlayer,
      serverTick: number,
      schedule: WeatherSchedule
    ) {
      const { car } = player;
      const contacts = decodeCooldowns(car.cooldowns);
      if (!contacts) return false;
      tick = serverTick;
      weather = schedule;
      const before = drive.getState();
      drive.restore(car, contacts);
      if (revision !== player.revision) {
        revision = player.revision;
        pending = [];
        unbatched = undefined;
        offsetX = offsetY = offsetZ = offsetYaw = 0;
        snap = true;
        return true;
      }
      if (player.status === 'free-drive' || player.status === 'racing') {
        pending = pending.filter(
          ({ seq }) =>
            seq > player.appliedSeq ||
            (seq === player.appliedSeq &&
              player.appliedSteps < raceNetwork.stepsPerInput)
        );
        for (const packet of pending) {
          const first =
            packet.seq === player.appliedSeq ? player.appliedSteps : 0;
          for (const frame of packet.frames.slice(first)) simulate(frame);
        }
        if (unbatched) simulate(unbatched);
      } else {
        pending = [];
        unbatched = undefined;
      }
      const after = drive.getState();
      offsetX += before.x - after.x;
      offsetY += before.y - after.y;
      offsetZ += before.z - after.z;
      offsetYaw += angleDelta(after.yaw, before.yaw);
      if (
        Math.hypot(offsetX, offsetY, offsetZ) > 8 ||
        Math.abs(offsetYaw) > 1.2
      ) {
        offsetX = offsetY = offsetZ = offsetYaw = 0;
        snap = true;
      }
      return true;
    },
    sample(dt: number): { pose: DriveState; snap: boolean } {
      const fade = Math.exp(-14 * dt);
      offsetX *= fade;
      offsetY *= fade;
      offsetZ *= fade;
      offsetYaw *= fade;
      const pose = drive.getState();
      pose.x += offsetX;
      pose.y += offsetY;
      pose.z += offsetZ;
      pose.yaw += offsetYaw;
      const result = { pose, snap };
      snap = false;
      return result;
    },
  };
}

type Pose = Pick<DriveState, 'x' | 'y' | 'z' | 'yaw'>;

export function createRemoteInterpolation(tickRate: number) {
  const delayTicks = (tickRate * raceNetwork.interpolationMs) / 1000;
  type Sample = Pose & { tick: number };
  let samples: Sample[] = [];
  let revision = -1;
  let receivedAt = 0;
  let cursor = -Infinity;
  let sampledAt = 0;
  return {
    push(
      tick: number,
      nextRevision: number,
      { x, y, z, yaw }: Pose,
      now: number
    ) {
      if (nextRevision < revision) return;
      if (revision !== nextRevision) {
        samples = [];
        cursor = -Infinity;
      }
      if ((samples.at(-1)?.tick ?? -1) >= tick) return;
      revision = nextRevision;
      receivedAt = now;
      samples.push({ tick, x, y, z, yaw });
      if (samples.length > 12) samples.shift();
    },
    sample(now: number): Pose | undefined {
      const latest = samples.at(-1);
      if (!latest) return;
      const target =
        latest.tick +
        Math.min(delayTicks, ((now - receivedAt) * tickRate) / 1000) -
        delayTicks;
      // Absorb arrival jitter by varying playback speed within 10%. After
      // a long gap, catch up to the oldest sample still in the buffer.
      const elapsed = (Math.max(0, now - sampledAt) * tickRate) / 1000;
      const tick =
        cursor === -Infinity
          ? Math.max(samples[0]!.tick, target)
          : Math.min(
              latest.tick,
              Math.max(
                samples[0]!.tick,
                cursor + elapsed * 0.9,
                Math.min(target, cursor + elapsed * 1.1)
              )
            );
      cursor = tick;
      sampledAt = now;
      const next = samples.findIndex((sample) => sample.tick >= tick);
      if (next === 0) return samples[0];
      if (next < 0) return latest;
      const a = samples[next - 1]!;
      const b = samples[next]!;
      const blend = (tick - a.tick) / (b.tick - a.tick);
      return {
        x: a.x + (b.x - a.x) * blend,
        y: a.y + (b.y - a.y) * blend,
        z: a.z + (b.z - a.z) * blend,
        yaw: a.yaw + angleDelta(a.yaw, b.yaw) * blend,
      };
    },
  };
}
