import { circuit } from './modes/circuit.ts';
import { sprint } from './modes/sprint.ts';
import { asphalt } from './surfaces/asphalt.ts';
import { afterlightBay } from './tracks/afterlight-bay.ts';
import { gravel } from './surfaces/gravel.ts';
import { bayCircuit } from './tracks/bay-circuit.ts';
import { desert } from './tracks/desert/track.ts';
import { forest } from './tracks/forest/track.ts';
import { practiceYard } from './tracks/practice-yard.ts';
import { nissan370z } from './vehicles/370z.ts';
import { gtr } from './vehicles/gtr.ts';
import { m3G80 } from './vehicles/m3-g80.ts';
import { muscle } from './vehicles/muscle.ts';
import { mx5 } from './vehicles/mx5.ts';
import { sport } from './vehicles/sport.ts';
import { porsche911Gt3Rs } from './vehicles/911-gt3-rs-992.ts';

export const playableVehicles = {
  mx5,
  'm3-g80': m3G80,
  '370z': nissan370z,
  '911-gt3-rs-992': porsche911Gt3Rs,
  gtr,
} as const;
export type VehicleId = keyof typeof playableVehicles;
export const defaultVehicleId = mx5.id satisfies VehicleId;

export function isVehicleId(value: unknown): value is VehicleId {
  return typeof value === 'string' && Object.hasOwn(playableVehicles, value);
}

export const content = {
  vehicles: playableVehicles,
  testVehicles: { sport, muscle },
  tracks: { desert, forest },
  circuits: { 'bay-circuit': bayCircuit },
  drivingAreas: { 'practice-yard': practiceYard },
  worlds: { 'afterlight-bay': afterlightBay },
  modes: { circuit, sprint },
  surfaces: { asphalt, gravel },
} as const;
