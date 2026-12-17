import type { TrackConfig } from '../../types/track.ts';

export const forest = {
  id: 'forest',
  name: 'Pine Ridge',
  surface: 'gravel',
  colliders: [{ position: [0, -0.5, 40], halfExtents: [40, 0.5, 60] }],
  spawnPoints: [
    { position: [-2, 0, 0], rotation: 0 },
    { position: [2, 0, 0], rotation: 0 },
    { position: [-2, 0, -6], rotation: 0 },
    { position: [2, 0, -6], rotation: 0 },
  ],
  checkpoints: [
    { position: [0, 0, 25], radius: 5 },
    { position: [-20, 0, 75], radius: 5 },
  ],
} satisfies TrackConfig;
