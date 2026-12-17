import { resolve } from 'node:path';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { rooms } from '@game/protocol';
import express from 'express';
import { LobbyRoom } from './rooms/lobby.room.ts';
import { RaceRoom } from './rooms/race.room.ts';

export const server = defineServer({
  greet: false,
  transport: new WebSocketTransport(),
  rooms: {
    [rooms.lobby]: defineRoom(LobbyRoom),
    [rooms.race]: defineRoom(RaceRoom),
  },
  express(app) {
    app.use(express.static(resolve(import.meta.dirname, '../../client/dist')));
  },
});
