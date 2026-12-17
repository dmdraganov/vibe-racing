import type { DrivingAreaConfig } from '../types/track.ts';

export const practiceYard = {
  id: 'practice-yard',
  name: 'Портовый полигон',
  surface: 'asphalt' as const,
  spawn: { position: [-46, 0, 0], rotation: 0 },
  road: [
    [-46, 0, -26],
    [-46, 0, 284],
    [46, 0, 284],
    [46, 0, -26],
  ],
  roadWidth: 16,
  barriers: [
    { position: [-54.5, 0.65, 129], halfExtents: [0.5, 0.65, 163.5] },
    { position: [54.5, 0.65, 129], halfExtents: [0.5, 0.65, 163.5] },
    { position: [0, 0.65, -34.5], halfExtents: [54, 0.65, 0.5] },
    { position: [0, 0.65, 292.5], halfExtents: [54, 0.65, 0.5] },
    { position: [0, 0.65, 129], halfExtents: [38, 0.65, 147] },
  ],
} satisfies DrivingAreaConfig;
