import { isVehicleId, type VehicleId } from '@game/content';
import type { GarageCommand, PlayerProfile } from '@game/core';
import {
  raceMessages,
  readGarageMessage,
  type GarageRequest,
} from '@game/protocol';
import { openOnlineGarage } from '../ui/garage.ts';
import type { RaceConnection } from './race.ts';

const errors = {
  invalid: 'Действие недоступно. Проверьте состояние машины и повторите.',
  insufficient: 'Не хватает кредитов.',
  conflict: 'Данные операции не совпадают.',
  unavailable: 'Не удалось сохранить изменения в гараже.',
};

function actionId() {
  return `action-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
}

export function connectGarage(
  room: RaceConnection,
  notify: (message: string) => void,
  refresh: (profile: PlayerProfile) => void,
  signal: AbortSignal
) {
  const pending = new Map<string, (value: PlayerProfile | string) => void>();
  let profile: PlayerProfile | undefined;
  const unsubscribe = room.onMessage(
    raceMessages.garageState,
    (value: unknown) => {
      const message = readGarageMessage(value, isVehicleId);
      if (!message) return;
      const {
        credits,
        records,
        garage,
        ownedVehicles,
        eventId,
        status,
        delta,
      } = message;
      profile = {
        profileId: room.sessionId,
        credits,
        records,
        garage,
        ownedVehicles,
      };
      refresh(profile);
      const resolve = pending.get(eventId);
      if (
        status === 'repaired' ||
        status === 'evacuated' ||
        status === 'ready'
      ) {
        if (status !== 'ready')
          notify(
            `${status === 'repaired' ? 'Ремонт' : 'Эвакуация'}: ${delta} кр. (100 HP)`
          );
        resolve?.(profile);
      } else if (resolve) resolve(errors[status]);
      else notify(errors[status]);
    }
  );
  signal.addEventListener(
    'abort',
    () => {
      unsubscribe();
      for (const finish of pending.values())
        finish('Связь с комнатой потеряна.');
    },
    { once: true }
  );

  function send(request: GarageRequest): Promise<PlayerProfile | string> {
    if (signal.aborted) return Promise.resolve('Связь с комнатой потеряна.');
    return new Promise((resolve) => {
      const finish = (result: PlayerProfile | string) => {
        clearTimeout(timer);
        pending.delete(request.eventId);
        resolve(result);
      };
      const timer = setTimeout(
        () => finish('Нет ответа сервера. Проверьте гараж.'),
        12000
      );
      pending.set(request.eventId, finish);
      room.send(raceMessages.garage, request);
    });
  }

  function act(kind: 'select' | 'repair', vehicleId: VehicleId) {
    void send({ kind, vehicleId, eventId: actionId() }).then((result) => {
      if (typeof result === 'string') notify(result);
    });
  }

  return {
    get profile() {
      return profile;
    },
    repair(vehicleId: VehicleId) {
      act('repair', vehicleId);
    },
    open(vehicleId: VehicleId) {
      if (!profile) return;
      openOnlineGarage(
        profile,
        vehicleId,
        (command: GarageCommand) => {
          if (command.kind !== 'buy' && command.kind !== 'upgrade')
            return Promise.resolve(errors.invalid);
          return send(command);
        },
        (id) => {
          if (id !== vehicleId) act('select', id);
        }
      );
    },
  };
}
