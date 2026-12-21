import { playableVehicles, settings } from '@game/content';
import {
  settleGarage,
  type GarageCommand,
  type GarageReceipt,
  type PlayerProfile,
} from '@game/core';

// Only the network request omits HP. Explicit domain commands still compare
// their original HP, including on retries.
export type GarageWrite =
  | GarageCommand
  | {
      kind: 'repair-request';
      eventId: string;
      vehicleId: string;
      hp: number;
      allowed: boolean;
    };

export function settleGarageWrite(
  profile: PlayerProfile,
  request: GarageWrite,
  previous: GarageReceipt | undefined
) {
  let command: GarageCommand;
  if (request.kind === 'repair-request') {
    if (!previous && !request.allowed) return 'invalid' as const;
    const { vehicleId, eventId, hp } = request;
    command = {
      kind: 'repair',
      vehicleId,
      eventId,
      hp: previous?.command.kind === 'repair' ? previous.command.hp : hp,
    };
  } else command = request;
  return settleGarage(
    profile,
    command,
    previous,
    playableVehicles,
    settings.economy
  );
}
