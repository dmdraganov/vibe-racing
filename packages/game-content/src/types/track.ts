type Position = [number, number, number];

export interface TrackCollider {
  position: Position;
  halfExtents: Position;
}

export interface TrackConfig {
  id: string;
  name: string;
  model?: `/assets/tracks/${string}.glb`;
  surface: string;
  colliders: TrackCollider[];
  spawnPoints: { position: Position; rotation: number }[];
  checkpoints: { position: Position; radius: number }[];
}
