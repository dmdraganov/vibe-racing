import type { RaceModeConfig } from '../types/mode.ts';

export const circuit = {
  id: 'circuit',
  name: 'Кольцевая гонка',
  timeTrial: 1400,
  prizes: [2000, 1400, 900, 600],
} satisfies RaceModeConfig;
