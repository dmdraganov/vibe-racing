export type Position = [number, number, number];

export interface RoadPose {
  position: Position;
  rotation: number;
}

export interface TrackCollider {
  position: Position;
  halfExtents: Position;
  rotation?: number;
  pitch?: number;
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
  roadGraph?: RoadGraph;
}

export type DistrictId =
  'coast' | 'center' | 'port' | 'outskirts' | 'mountains';

export interface RoadSection {
  id: string;
  from: string;
  to: string;
  centerline: Position[];
  width: number;
  surface: string;
  district: DistrictId;
}

export interface RoadGraph {
  nodes: Record<string, Position>;
  sections: RoadSection[];
}

export interface RoadWorldConfig {
  id: string;
  name: string;
  halfSize: number;
  circuit: { id: string; distance: number; district: DistrictId }[];
  // Metres from the section's first node to the driveway midpoint; +1 is right.
  services: { section: string; distance: number; side: 1 | -1 }[];
  serviceModels: readonly `/assets/tracks/${string}.glb`[];
  // Links join straight sections of the circuit or earlier links at right angles.
  links: {
    id: string;
    from: string;
    to: string;
    district: DistrictId;
    crestHeight?: number;
    points: {
      x: number;
      z: number;
      radius: number;
      height?: number;
      node?: { id: string; district: DistrictId };
    }[];
  }[];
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
