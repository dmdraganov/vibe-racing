import { ErrorCode } from '@colyseus/sdk';
import { settings, type VehicleId } from '@game/content';
import { RaceRoomState, rooms, type RaceJoinOptions } from '@game/protocol';
import { createGameClient } from './lobby.ts';

export async function connectToRace(
  name: string,
  vehicleId: VehicleId,
  code?: string
) {
  const client = createGameClient();
  const options = {
    name,
    vehicleId,
    contentVersion: settings.contentVersion,
  } satisfies RaceJoinOptions;
  const room = code
    ? await client.joinById(code, options, RaceRoomState)
    : await client.create(rooms.race, options, RaceRoomState);
  room.reconnection.enabled = false;
  return room;
}

export type RaceConnection = Awaited<ReturnType<typeof connectToRace>>;

export function raceConnectionError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('content-version'))
    return 'Версии игры у клиента и сервера различаются. Обновите страницу.';
  if (message.includes('player-name'))
    return 'Введите имя длиной от 1 до 16 символов.';
  if (message.includes('vehicle-id'))
    return 'Машина недоступна. Выберите другую машину.';
  if (/room.*(?:is locked|is full)|no seats/i.test(message))
    return 'Комната заполнена.';
  if (
    typeof error === 'object' &&
    error &&
    'code' in error &&
    (error.code === ErrorCode.MATCHMAKE_INVALID_ROOM_ID ||
      error.code === ErrorCode.AUTH_FAILED)
  ) {
    return 'Игровая комната с таким кодом не найдена.';
  }
  return 'Не удалось подключиться к игровому серверу. Попробуйте ещё раз.';
}
