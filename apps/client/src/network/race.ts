import { Client, ErrorCode } from '@colyseus/sdk';
import { settings, type VehicleId } from '@game/content';
import {
  RaceRoomState,
  raceMessages,
  readProfileMessage,
  rooms,
  type ProfileMessage,
  type RaceJoinOptions,
} from '@game/protocol';

export { validPlayerName } from '@game/protocol';

const tokenKey = 'afterlight.profileToken';
let temporaryToken: string | undefined;

function storedToken() {
  if (temporaryToken) return temporaryToken;
  try {
    return localStorage.getItem(tokenKey) ?? undefined;
  } catch {
    return undefined;
  }
}

export async function connectToRace(
  name: string,
  vehicleId: VehicleId,
  code?: string
) {
  const client = new Client(
    import.meta.env.DEV ? `${location.origin}/game` : location.origin
  );
  const profileToken = storedToken();
  const options = {
    name,
    vehicleId,
    contentVersion: settings.contentVersion,
    ...(profileToken && { profileToken }),
  } satisfies RaceJoinOptions;
  const room = code
    ? await client.joinById(code, options, RaceRoomState)
    : await client.create(rooms.race, options, RaceRoomState);
  room.reconnection.enabled = false;
  return room;
}

export type RaceConnection = Awaited<ReturnType<typeof connectToRace>>;

export function listenToProfile(
  room: RaceConnection,
  receive: (message: ProfileMessage, temporary: boolean) => void
) {
  const unsubscribe = room.onMessage(raceMessages.profile, (value: unknown) => {
    const message = readProfileMessage(value);
    if (!message) return;
    if (message.status === 'ready') {
      try {
        localStorage.setItem(tokenKey, message.token);
        temporaryToken = undefined;
      } catch {
        temporaryToken = message.token;
      }
    }
    receive(message, temporaryToken !== undefined);
  });
  room.send(raceMessages.requestProfile);
  return unsubscribe;
}

export function raceConnectionError(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('content-version'))
    return 'Версии игры у клиента и сервера различаются. Обновите страницу.';
  if (message.includes('player-name'))
    return 'Введите имя длиной от 1 до 16 символов.';
  if (message.includes('vehicle-id'))
    return 'Машина недоступна. Выберите другую машину.';
  if (/profile-token|invalid-token/.test(message))
    return 'Сервер не распознал сетевой профиль. Проверьте адрес сервера.';
  if (message.includes('profile-unavailable'))
    return 'Сетевые профили временно недоступны. Попробуйте позже.';
  if (message.includes('profile-in-use'))
    return 'Этот профиль уже в комнате. Закройте другую вкладку с заездом.';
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
