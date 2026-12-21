import type { CircuitConfig } from '../types/track.ts';

export const bayCircuit = {
  id: 'bay-circuit' as const,
  name: 'Bay Circuit',
  surface: 'asphalt' as const,
  roadWidth: 14,
  corners: [
    { x: -320, z: -180, radius: 0 }, // Start/finish on the waterfront
    { x: -320, z: 318, radius: 65 },
    { x: 260, z: 318, radius: 65 }, // End of the fast straight
    { x: 350, z: 180, radius: 65 },
    { x: 350, z: -20, radius: 60 }, // City blocks
    { x: 230, z: -130, radius: 55 },
    { x: 230, z: -258, radius: 48 },
    { x: 80, z: -365, radius: 55 }, // Port entrance
    { x: -90, z: -365, radius: 54 },
    { x: -170, z: -269, radius: 50 },
    { x: -320, z: -390, radius: 30 },
  ],
  checkpoints: [
    140, 410, 550, 820, 1085, 1240, 1395, 1565, 1710, 1870, 2050, 2200, 2390,
  ],
  grid: [
    { behindLine: 8, lateral: -3 },
    { behindLine: 8, lateral: 3 },
    { behindLine: 14, lateral: -3 },
    { behindLine: 14, lateral: 3 },
  ],
  laps: 2,
} satisfies CircuitConfig;
