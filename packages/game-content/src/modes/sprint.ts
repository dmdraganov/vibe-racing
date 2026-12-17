import { settings } from '../settings.ts';
import type { RaceModeConfig } from '../types/mode.ts';

export const sprint = {
  id: 'sprint',
  type: 'sprint',
  name: 'Спринт',
  laps: 1,
  maxPlayers: settings.maxPlayers,
  countdown: 3,
  collisions: false,
  respawn: true,
} satisfies RaceModeConfig;
