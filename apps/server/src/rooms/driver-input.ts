import { settings } from '@game/content';
import { idleDrivingInput } from '@game/core';
import {
  isInputPacket,
  raceNetwork,
  type InputFrame,
  type InputPacket,
  type RacePlayer,
} from '@game/protocol';

const tickRate = settings.physics.tickRate;
const timeoutTicks = Math.ceil((raceNetwork.inputTimeoutMs * tickRate) / 1000);

export class DriverInput {
  private readonly queued: InputPacket[] = [];
  private readonly player: RacePlayer;
  private held: InputFrame = idleDrivingInput;
  private receivedSeq = 0;
  private lastTick = 0;
  private tokens = 10;
  private tokenTime = 0;

  constructor(player: RacePlayer) {
    this.player = player;
  }

  private release() {
    this.queued.length = 0;
    this.held = idleDrivingInput;
    this.player.appliedSeq = this.receivedSeq;
    this.player.appliedSteps = 0;
  }

  clear() {
    this.release();
    this.player.revision++;
  }

  receive(value: unknown, tick: number) {
    if (
      !isInputPacket(value) ||
      value.seq <= this.receivedSeq ||
      value.revision !== this.player.revision
    )
      return;
    this.tokens = Math.min(
      10,
      this.tokens + ((tick - this.tokenTime) * 45) / tickRate
    );
    this.tokenTime = tick;
    if (value.frames.length) {
      if (this.tokens < 1) return;
      this.tokens--;
    }
    this.receivedSeq = value.seq;
    this.lastTick = tick;
    if (!value.frames.length) this.release();
    else {
      this.queued.push(value);
      if (this.queued.length > 4) this.queued.shift();
    }
  }

  next(tick: number) {
    if (tick - this.lastTick > timeoutTicks) {
      this.queued.length = 0;
      this.held = idleDrivingInput;
    }
    const packet = this.queued[0];
    if (packet) {
      const { player } = this;
      const index = packet.seq === player.appliedSeq ? player.appliedSteps : 0;
      this.held = packet.frames[index]!;
      player.appliedSeq = packet.seq;
      player.appliedSteps = index + 1;
      if (player.appliedSteps === raceNetwork.stepsPerInput)
        this.queued.shift();
    }
    return this.held;
  }
}
