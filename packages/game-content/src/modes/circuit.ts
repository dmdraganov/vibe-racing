import { settings } from '../settings.ts';
import type { RaceModeConfig } from '../types/mode.ts';

export const circuit = {
  id: 'circuit',
  type: 'circuit',
  name: 'Кольцевая гонка',
  laps: 2,
  maxPlayers: settings.maxPlayers,
  countdown: 3,
  collisions: false,
  respawn: true,
} satisfies RaceModeConfig;
