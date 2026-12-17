import { circuit } from './modes/circuit.ts';
import { sprint } from './modes/sprint.ts';
import { asphalt } from './surfaces/asphalt.ts';
import { gravel } from './surfaces/gravel.ts';
import { desert } from './tracks/desert/track.ts';
import { forest } from './tracks/forest/track.ts';
import { muscle } from './vehicles/muscle.ts';
import { sport } from './vehicles/sport.ts';

export const content = {
  vehicles: { sport, muscle },
  tracks: { desert, forest },
  modes: { circuit, sprint },
  surfaces: { asphalt, gravel },
} as const;
