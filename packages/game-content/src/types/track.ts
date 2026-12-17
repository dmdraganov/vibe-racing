export type Position = [number, number, number];

export interface RoadPose {
  position: Position;
  rotation: number;
}

export interface TrackCollider {
  position: Position;
  halfExtents: Position;
  rotation?: number;
}

export interface TrackConfig {
  id: string;
  name: string;
  model?: `/assets/tracks/${string}.glb`;
  surface: string;
  colliders: TrackCollider[];
  spawnPoints: RoadPose[];
  checkpoints: { position: Position; radius: number }[];
}

export interface DrivingAreaConfig {
  id: string;
  name: string;
  surface: string;
  spawn: RoadPose;
  // Closed road centerline. Each pair of consecutive vertices forms a segment.
  road: Position[];
  roadWidth: number;
  barriers: TrackCollider[];
}

export interface CircuitConfig {
  id: string;
  name: string;
  surface: string;
  roadWidth: number;
  // The straight through the first vertex contains the start/finish line.
  corners: { x: number; z: number; radius: number }[];
  // Distances from start/finish, in driving order. The finish is implicit.
  checkpoints: number[];
  grid: { behindLine: number; lateral: number }[];
  laps: number;
}

export interface RaceSettings {
  activationRadius: number;
  countdownSeconds: number;
  timeoutSeconds: number;
  resetPenaltySeconds: number;
  finishWaitSeconds: number;
}
