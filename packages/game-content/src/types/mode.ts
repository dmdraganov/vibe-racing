export interface RaceModeConfig {
  id: string;
  type: 'circuit' | 'sprint';
  name: string;
  laps: number;
  maxPlayers: number;
  countdown: number;
  collisions: boolean;
  respawn: boolean;
}
