import { isCompatibleJoin, type JoinOptions } from './join.ts';
import { isObject, isProfileToken } from './profile.ts';

export const raceMessages = {
  input: 'input',
  start: 'startRace',
  ready: 'vehicleReady',
  reset: 'resetCar',
  abandon: 'abandonRace',
  continue: 'continueDriving',
  profile: 'profile',
  requestProfile: 'requestProfile',
  garage: 'garage',
  garageState: 'garageState',
} as const;

export { isCounter as isVehicleReadyRevision };

type InputBatch = [InputFrame, InputFrame];

export const raceNetwork = {
  snapshotHz: 15,
  stepsPerInput: 2 satisfies InputBatch['length'],
  interpolationMs: 120,
  inputTimeoutMs: 500,
} as const;

export interface RaceJoinOptions<
  VehicleId extends string = string,
> extends JoinOptions {
  name: string;
  vehicleId: VehicleId;
  profileToken?: string;
}

export function validPlayerName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.trim().length > 0 &&
    Array.from(name.trim()).length <= 16 &&
    !/[\p{Cc}\p{Cf}]/u.test(name)
  );
}

export function readRaceJoin<VehicleId extends string>(
  value: unknown,
  version: number,
  isVehicleId: (value: unknown) => value is VehicleId
):
  | RaceJoinOptions<VehicleId>
  | 'content-version'
  | 'player-name'
  | 'vehicle-id'
  | 'profile-token' {
  if (!isCompatibleJoin(value, version)) return 'content-version';
  if (!('name' in value) || !validPlayerName(value.name)) return 'player-name';
  if (!('vehicleId' in value) || !isVehicleId(value.vehicleId))
    return 'vehicle-id';
  const token = 'profileToken' in value ? value.profileToken : undefined;
  if (token !== undefined && !isProfileToken(token)) return 'profile-token';
  return {
    contentVersion: version,
    name: value.name.trim(),
    vehicleId: value.vehicleId,
    ...(token === undefined ? {} : { profileToken: token }),
  };
}

export interface InputFrame {
  throttle: boolean;
  brake: boolean;
  steering: -1 | 0 | 1;
  handbrake: boolean;
  nitro: boolean;
}

export interface InputPacket {
  seq: number;
  revision: number;
  // An empty packet releases all controls immediately.
  frames: [] | InputBatch;
}

function isCounter(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0xffffffff
  );
}

function isFrame(frame: unknown): frame is InputFrame {
  return (
    isObject(frame) &&
    typeof frame.throttle === 'boolean' &&
    typeof frame.brake === 'boolean' &&
    typeof frame.handbrake === 'boolean' &&
    typeof frame.nitro === 'boolean' &&
    (frame.steering === -1 || frame.steering === 0 || frame.steering === 1)
  );
}

export function isInputPacket(packet: unknown): packet is InputPacket {
  if (!isObject(packet)) return false;
  const { seq, revision, frames } = packet;
  if (
    !isCounter(seq) ||
    seq === 0 ||
    !isCounter(revision) ||
    !Array.isArray(frames)
  )
    return false;
  if (frames.length === 0) return true;
  if (frames.length !== raceNetwork.stepsPerInput) return false;
  for (const frame of frames) if (!isFrame(frame)) return false;
  return true;
}
