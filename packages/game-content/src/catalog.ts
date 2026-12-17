import { circuit } from './modes/circuit.ts';
import { sprint } from './modes/sprint.ts';
import { asphalt } from './surfaces/asphalt.ts';
import { afterlightBay } from './tracks/afterlight-bay.ts';
import { gravel } from './surfaces/gravel.ts';
import { bayCircuit } from './tracks/bay-circuit.ts';
import { desert } from './tracks/desert/track.ts';
import { forest } from './tracks/forest/track.ts';
import { practiceYard } from './tracks/practice-yard.ts';
import { muscle } from './vehicles/muscle.ts';
import { mx5 } from './vehicles/mx5.ts';
import { sport } from './vehicles/sport.ts';

export const content = {
  vehicles: { sport, muscle, mx5 },
  tracks: { desert, forest },
  circuits: { 'bay-circuit': bayCircuit },
  drivingAreas: { 'practice-yard': practiceYard },
  worlds: { 'afterlight-bay': afterlightBay },
  modes: { circuit, sprint },
  surfaces: { asphalt, gravel },
} as const;
