import { basename, resolve } from 'node:path';
import { defineRoom, defineServer } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { rooms } from '@game/protocol';
import compression from 'compression';
import express from 'express';
import { RaceRoom } from './rooms/race.room.ts';

export const server = defineServer({
  greet: false,
  transport: new WebSocketTransport(),
  rooms: {
    [rooms.race]: defineRoom(RaceRoom),
  },
  express(app) {
    const client = express.Router();
    client.use(
      compression({
        filter: (request, response) =>
          (request.path === '/' ||
            request.path === '/index.html' ||
            request.path.startsWith('/assets/')) &&
          compression.filter(request, response),
      })
    );
    client.use(
      express.static(resolve(import.meta.dirname, '../../client/dist'), {
        setHeaders(response, path) {
          if (/-[\w-]{8}\.(?:css|js)$/.test(basename(path))) {
            response.setHeader(
              'Cache-Control',
              'public, max-age=31536000, immutable'
            );
          } else {
            response.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.use(client);
  },
});
