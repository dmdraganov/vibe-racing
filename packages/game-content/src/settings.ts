export interface PhysicsSettings {
  tickRate: number;
  gravity: number;
}

export const settings = {
  contentVersion: 1,
  maxPlayers: 4,
  physics: { tickRate: 60, gravity: -9.81 } satisfies PhysicsSettings,
} as const;
