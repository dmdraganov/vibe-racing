import { Room, type Client } from '@colyseus/core';
import { settings } from '@game/content';
import { isCompatibleJoin, LobbyState } from '@game/protocol';

export class LobbyRoom extends Room {
  maxClients = settings.maxPlayers;
  state = new LobbyState();

  onAuth(_client: Client, options: unknown) {
    return (
      isCompatibleJoin(options, settings.contentVersion) && !('name' in options)
    );
  }

  onJoin() {
    this.state.players = this.clients.length;
  }

  onLeave() {
    this.state.players = this.clients.length;
  }
}
