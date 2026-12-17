import type { DriveState } from '@game/core';

export interface RoomObservation {
  pose: DriveState;
  status: string;
  tick: number;
  elapsedSeconds: number;
}

declare global {
  interface Window {
    observeFreeDrive?: (read: () => DriveState) => void;
    observeRaceRoom?: (
      read: () => RoomObservation,
      ping: () => Promise<number>
    ) => void;
  }
}
