import { Room, type Client } from '@colyseus/core';
import { settings } from '@game/content';
import { isCompatibleJoin } from '@game/protocol';

export class RaceRoom extends Room {
  maxClients = settings.maxPlayers;

  onAuth(_client: Client, options: unknown) {
    return isCompatibleJoin(options, settings.contentVersion);
  }
}
