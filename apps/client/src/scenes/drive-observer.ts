import type { DriveState } from '@game/core';

export interface RoomObservation {
  pose: DriveState;
  status: string;
  tick: number;
  elapsedSeconds: number;
  environment: { hour: number; wetness: number; grip: number };
}

declare global {
  interface Window {
    weatherRandom?: () => number;
    previewLight?: { hour: number; wetness: number; particles: boolean };
    observeFreeDrive?: (read: () => DriveState) => void;
    observeRaceRoom?: (
      read: () => RoomObservation,
      ping: () => Promise<number>
    ) => void;
  }
}
