import type { DriveState, Environment } from '@game/core';

export interface RoomObservation {
  pose: DriveState;
  status: string;
  tick: number;
  elapsedSeconds: number;
  environment: Environment;
}

declare global {
  interface Window {
    weatherRandom?: () => number;
    skipReplayRender?: boolean;
    limitRoomRendering?: boolean;
    previewLight?: {
      hour: number;
      wetness: number;
      particles: boolean;
    } & Partial<
      Pick<Environment, 'clouds' | 'downpour' | 'storm' | 'lightning'>
    >;
    observeFreeDrive?: (
      read: () => DriveState,
      readEnvironment: () => Environment
    ) => void;
    observeRaceRoom?: (
      read: () => RoomObservation,
      ping: () => Promise<number>
    ) => void;
  }
}
