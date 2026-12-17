import type { TrackConfig } from '../../types/track.ts';
import { desertColliders } from './colliders.ts';

export const desert = {
  id: 'desert',
  name: 'Desert Valley',
  surface: 'asphalt',
  colliders: desertColliders,
  spawnPoints: [
    { position: [0, 0, 0], rotation: 0 },
    { position: [3, 0, 0], rotation: 0 },
    { position: [0, 0, -6], rotation: 0 },
    { position: [3, 0, -6], rotation: 0 },
  ],
  checkpoints: [
    { position: [0, 0, 20], radius: 5 },
    { position: [40, 0, 60], radius: 5 },
  ],
} satisfies TrackConfig;
