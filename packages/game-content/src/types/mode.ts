import type { CircuitConfig, RoadWorldConfig } from './track.ts';

export interface RaceModeConfig {
  id: 'circuit' | 'sprint';
  name: string;
  timeTrial: number;
  prizes: readonly number[];
}

export interface DirectedSection {
  section: string;
  reverse: boolean;
}

// The event ID is also the persistent route ID in personal records.
export type RaceEventConfig = {
  id: string;
  world: RoadWorldConfig;
  track: CircuitConfig;
} & (
  | { mode: RaceModeConfig & { id: 'circuit' } }
  | {
      mode: RaceModeConfig & { id: 'sprint' };
      sections: readonly DirectedSection[];
    }
);
