import type { RaceModeConfig } from '../types/mode.ts';

export const sprint = {
  id: 'sprint',
  name: 'Спринт',
  timeTrial: 1260,
  prizes: [1800, 1260, 810, 540],
} satisfies RaceModeConfig;
