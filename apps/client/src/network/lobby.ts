import { Client } from '@colyseus/sdk';
import { settings } from '@game/content';
import { type JoinOptions, LobbyState, rooms } from '@game/protocol';

export function createGameClient() {
  return new Client(
    import.meta.env.DEV ? `${location.origin}/game` : location.origin
  );
}

export function joinLobby() {
  const options = {
    contentVersion: settings.contentVersion,
  } satisfies JoinOptions;
  return createGameClient().joinOrCreate(rooms.lobby, options, LobbyState);
}
