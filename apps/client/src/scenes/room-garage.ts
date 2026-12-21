import type { VehicleId } from '@game/content';
import type { PlayerProfile } from '@game/core';
import { eventId } from '../event-id.ts';
import { connectGarage } from '../network/garage.ts';
import type { RaceConnection } from '../network/race.ts';
import { openGarage } from '../ui/garage.ts';

const errors = {
  invalid: 'Действие недоступно. Проверьте состояние машины и повторите.',
  insufficient: 'Не хватает кредитов.',
  conflict: 'Данные операции не совпадают.',
  unavailable: 'Не удалось сохранить изменения в гараже.',
  timeout: 'Нет ответа сервера. Проверьте гараж.',
  disconnected: 'Связь с комнатой потеряна.',
};

export function bindRoomGarage(
  room: RaceConnection,
  notify: (message: string) => void,
  refresh: (profile: PlayerProfile) => void,
  signal: AbortSignal
) {
  let profile: PlayerProfile | undefined;
  const send = connectGarage(
    room,
    (next, { status, delta }, requested) => {
      profile = next;
      refresh(next);
      if (status === 'repaired' || status === 'evacuated')
        notify(
          `${status === 'repaired' ? 'Ремонт' : 'Эвакуация'}: ${delta} кр. (100 HP)`
        );
      else if (!requested && status !== 'ready') notify(errors[status]);
    },
    signal
  );

  async function act(kind: 'select' | 'repair', vehicleId: VehicleId) {
    const result = await send({ kind, vehicleId, eventId: eventId('action') });
    if (!signal.aborted && typeof result === 'string') notify(errors[result]);
  }
  return {
    get profile() {
      return profile;
    },
    repair(vehicleId: VehicleId) {
      void act('repair', vehicleId);
    },
    open(vehicleId: VehicleId) {
      if (!profile) return;
      openGarage(
        profile,
        vehicleId,
        async (command) => {
          const result = await send(command);
          return typeof result === 'string' ? errors[result] : result;
        },
        (id) => {
          if (id !== vehicleId) void act('select', id);
        },
        'Онлайн'
      );
    },
  };
}
