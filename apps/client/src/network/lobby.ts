import { Client } from '@colyseus/sdk';
import { settings } from '@game/content';
import { type JoinOptions, LobbyState, rooms } from '@game/protocol';

export function joinLobby() {
  const endpoint = import.meta.env.DEV ? `${location.origin}/game` : location.origin;
  const options = { contentVersion: settings.contentVersion } satisfies JoinOptions;
  return new Client(endpoint).joinOrCreate(rooms.lobby, options, LobbyState);
}
