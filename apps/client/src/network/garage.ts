import { isVehicleId } from '@game/content';
import type { PlayerProfile } from '@game/core';
import {
  raceMessages,
  readGarageMessage,
  type GarageMessage,
  type GarageRequest,
} from '@game/protocol';
import type { RaceConnection } from './race.ts';

type GarageFailure =
  | Exclude<GarageMessage['status'], 'ready' | 'repaired' | 'evacuated'>
  | 'timeout'
  | 'disconnected';
type Reply = PlayerProfile | GarageFailure;

export function connectGarage(
  room: RaceConnection,
  receive: (
    profile: PlayerProfile,
    message: GarageMessage,
    requested: boolean
  ) => void,
  signal: AbortSignal
) {
  const pending = new Map<string, (value: Reply) => void>();
  const unsubscribe = room.onMessage(
    raceMessages.garageState,
    (value: unknown) => {
      const message = readGarageMessage(value, isVehicleId);
      if (!message) return;
      const { credits, records, garage, ownedVehicles, eventId, status } =
        message;
      const profile = {
        profileId: room.sessionId,
        credits,
        records,
        garage,
        ownedVehicles,
      };
      const resolve = pending.get(eventId);
      resolve?.(
        status === 'ready' || status === 'repaired' || status === 'evacuated'
          ? profile
          : status
      );
      receive(profile, message, !!resolve);
    }
  );
  signal.addEventListener(
    'abort',
    () => {
      unsubscribe();
      for (const finish of pending.values()) finish('disconnected');
    },
    { once: true }
  );

  return function send(request: GarageRequest): Promise<Reply> {
    if (signal.aborted) return Promise.resolve('disconnected');
    if (pending.has(request.eventId)) return Promise.resolve('conflict');
    return new Promise((resolve) => {
      const finish = (result: Reply) => {
        clearTimeout(timer);
        pending.delete(request.eventId);
        resolve(result);
      };
      const timer = setTimeout(() => finish('timeout'), 12000);
      pending.set(request.eventId, finish);
      try {
        room.send(raceMessages.garage, request);
      } catch {
        finish('disconnected');
      }
    });
  };
}
