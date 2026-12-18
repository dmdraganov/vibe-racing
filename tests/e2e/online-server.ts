import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { setImmediate } from 'node:timers/promises';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { settings } from '@game/content';
import { advanceWeather, idleDrivingInput } from '@game/core';
import { rooms } from '@game/protocol';
import { LobbyRoom } from '../../apps/server/src/rooms/lobby.room.ts';
import { RaceRoom } from '../../apps/server/src/rooms/race.room.ts';
import {
  makeCircuitReplay,
  replayTicksPerFrame,
  replayWeatherRandom,
} from './circuit-replay.ts';

class TestRaceRoom extends RaceRoom {
  protected override readonly weatherRandom = replayWeatherRandom;
  private held = false;

  protected override advanceTick() {
    if (!this.held) super.advanceTick();
  }

  hold() {
    this.held = true;
  }

  rain() {
    const { weather } = this.state;
    const { tickRate } = settings.physics;
    const offset = weather.durationTicks / 2;
    // Skip to the next midpoint without changing whether the clock is held.
    while (!weather.toRain || weather.startTick + offset <= this.state.tick) {
      advanceWeather(
        weather,
        weather.startTick + weather.durationTicks,
        settings.environment,
        tickRate,
        this.weatherRandom
      );
    }
    this.state.tick = weather.startTick + offset;
    this.broadcastPatch();
  }

  startRacing() {
    for (
      let tick = 0;
      tick < settings.race.countdownSeconds * settings.physics.tickRate;
      tick++
    ) {
      super.advanceTick();
    }
    this.broadcastPatch();
  }

  async replay() {
    const drivers = [...this.state.players].filter(
      ([, player]) => player.grid >= 0
    );
    // Both keyboards are released. Advance past any queued idle input before
    // replaying. This also lets the input rate limiter refill on room time.
    for (let tick = 0; tick < settings.physics.tickRate / 2; tick++) {
      super.advanceTick();
    }
    const replays = await Promise.all(
      drivers.map(([, { grid }]) =>
        makeCircuitReplay(grid, false, this.state.tick)
      )
    );
    const limit =
      Math.max(...replays.map(({ frames }) => frames.length)) *
      replayTicksPerFrame;
    for (
      let tick = 0;
      tick < limit && this.state.phase === 'racing';
      tick += 2
    ) {
      for (const [index, [id, player]] of drivers.entries()) {
        const frame =
          replays[index]!.frames[Math.floor(tick / replayTicksPerFrame)] ??
          idleDrivingInput;
        this.receiveInput(id, {
          seq: player.appliedSeq + 1,
          revision: player.revision,
          frames: [frame, frame],
        });
      }
      super.advanceTick();
      super.advanceTick();
      if (tick % 120 === 0) await setImmediate();
    }
    this.broadcastPatch();
    return {
      phase: this.state.phase,
      players: this.state.players.toJSON(),
      results: this.state.results.toJSON(),
    };
  }
}

const server = defineServer({
  greet: false,
  transport: new WebSocketTransport(),
  rooms: {
    [rooms.lobby]: defineRoom(LobbyRoom),
    [rooms.race]: defineRoom(TestRaceRoom),
  },
  express(app) {
    app.post('/__e2e/:code/:operation', async (request, response) => {
      const room = matchMaker.getLocalRoomById(request.params.code);
      if (!(room instanceof TestRaceRoom)) {
        response.sendStatus(404);
        return;
      }
      switch (request.params.operation) {
        case 'rain':
          room.rain();
          break;
        case 'hold':
          room.hold();
          break;
        case 'start':
          room.startRacing();
          break;
        case 'replay':
          response.json(await room.replay());
          return;
        default:
          response.sendStatus(404);
          return;
      }
      response.sendStatus(204);
    });
  },
});

await server.listen(Number(process.env.PORT ?? 2568), '127.0.0.1');
