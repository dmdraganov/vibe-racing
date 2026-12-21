import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { setImmediate } from 'node:timers/promises';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { isVehicleId, playableVehicles, settings } from '@game/content';
import { advanceWeather, idleDrivingInput, stockVehicle } from '@game/core';
import { rooms } from '@game/protocol';
import { LobbyRoom } from '../../apps/server/src/rooms/lobby.room.ts';
import { RaceRoom } from '../../apps/server/src/rooms/race.room.ts';
import {
  makeCircuitReplay,
  replayTicksPerFrame,
  replayWeatherRandom,
  stationReplay,
} from './circuit-replay.ts';

class TestRaceRoom extends RaceRoom {
  protected override readonly weatherRandom = replayWeatherRandom;
  private held = false;
  private unlockFleet = false;

  override async onCreate(options?: { unlockFleet?: boolean }) {
    this.unlockFleet = options?.unlockFleet === true;
    await super.onCreate();
  }

  // The mixed-class replay and visual benchmark need an unlocked test fleet.
  // Persistent profile tests always run against real ownership in PostgreSQL.
  protected override temporaryProfile() {
    const profile = super.temporaryProfile();
    if (!this.unlockFleet) return profile;
    for (const id of Object.keys(playableVehicles)) {
      if (profile.garage[id]) continue;
      profile.ownedVehicles.push(id);
      profile.garage[id] = stockVehicle();
    }
    return profile;
  }

  protected override advanceTick() {
    if (!this.held) super.advanceTick();
  }

  hold() {
    this.held = true;
  }

  nightStorm() {
    const {
      environment,
      physics: { tickRate },
    } = settings;
    this.state.tick =
      (22 - environment.initialHour) * environment.secondsPerHour * tickRate;
    Object.assign(this.state.weather, {
      from: environment.weather.findIndex(({ id }) => id === 'storm'),
      to: environment.weather.findIndex(({ id }) => id === 'heavy-rain'),
      startTick: this.state.tick + environment.minHoldSeconds * tickRate,
    });
    this.broadcastPatch();
  }

  rain() {
    const { weather } = this.state;
    const { tickRate } = settings.physics;
    const offset = weather.durationTicks / 2;
    // Skip to the next midpoint without changing whether the clock is held.
    while (
      settings.environment.weather[weather.to]?.id !== 'sun-rain' ||
      weather.startTick + offset <= this.state.tick
    ) {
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

  storm() {
    const { weather } = this.state;
    const { tickRate } = settings.physics;
    // The last neighbour leads through cloud and heavy rain to the storm.
    do {
      advanceWeather(
        weather,
        weather.startTick + weather.durationTicks,
        settings.environment,
        tickRate,
        () => 0.99
      );
    } while (settings.environment.weather[weather.to]?.id !== 'storm');
    this.state.tick = weather.startTick + weather.durationTicks / 2;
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

  hitBarrier() {
    const id = this.state.hostId;
    const player = this.state.players.get(id)!;
    const hp = player.car.hp;
    for (let i = 0; i < 30; i++) super.advanceTick();
    for (let i = 0; i < 540 && player.car.hp === hp && !player.evacuated; i++) {
      if (i % replayTicksPerFrame === 0) {
        const frame = {
          ...idleDrivingInput,
          throttle: true,
          nitro: true,
          steering: i >= 360 ? 1 : 0,
        };
        this.receiveInput(id, {
          seq: player.appliedSeq + 1,
          revision: player.revision,
          frames: [frame, frame],
        });
      }
      super.advanceTick();
    }
    this.broadcastPatch();
    return { hp: player.car.hp, evacuated: player.evacuated };
  }

  stationHit() {
    const id = this.state.hostId;
    const player = this.state.players.get(id)!;
    for (let i = 0; i < 30; i++) super.advanceTick();
    const { reverse, right, straight, brake } = stationReplay;
    const braking = reverse + right + straight;
    for (let i = 0; i < braking + brake; i++) {
      const frame = {
        ...idleDrivingInput,
        throttle: i >= reverse,
        brake: i < reverse || i >= braking,
        steering: i >= reverse && i < reverse + right ? 1 : 0,
      };
      this.receiveInput(id, {
        seq: player.appliedSeq + 1,
        revision: player.revision,
        frames: [frame, frame],
      });
      for (let tick = 0; tick < replayTicksPerFrame; tick++)
        super.advanceTick();
    }
    this.broadcastPatch();
    return { hp: player.car.hp, speed: player.car.speed };
  }

  async replay(operation: 'replay' | 'replay-timeout' | 'replay-first') {
    const drivers = [...this.state.players].filter(
      ([, player]) => player.grid >= 0
    );
    if (operation !== 'replay' && drivers.length > 1) drivers.pop();
    // Both keyboards are released. Advance past any queued idle input before
    // replaying. This also lets the input rate limiter refill on room time.
    for (let tick = 0; tick < settings.physics.tickRate / 2; tick++) {
      super.advanceTick();
    }
    const replays = await Promise.all(
      drivers.map(([, { grid, vehicleId }]) => {
        if (!isVehicleId(vehicleId)) throw new Error('Unknown replay vehicle');
        return makeCircuitReplay(grid, false, this.state.tick, vehicleId);
      })
    );
    const limit = Math.max(...replays.map(({ frames }) => frames.length));
    // The room holds the last input after the two packet steps. Each replay
    // frame lasts six ticks, well within the input timeout.
    for (
      let frameIndex = 0;
      frameIndex < limit && this.state.phase === 'racing';
      frameIndex++
    ) {
      for (const [index, [id, player]] of drivers.entries()) {
        const frame = replays[index]!.frames[frameIndex] ?? idleDrivingInput;
        this.receiveInput(id, {
          seq: player.appliedSeq + 1,
          revision: player.revision,
          frames: [frame, frame],
        });
      }
      for (let step = 0; step < replayTicksPerFrame; step++) {
        super.advanceTick();
        if (this.state.phase !== 'racing') break;
      }
      if (((frameIndex + 1) * replayTicksPerFrame) % 120 === 0)
        await setImmediate();
    }
    if (operation === 'replay-timeout') {
      // The idle player stays connected. Let the server expire the finish wait.
      const { finishWaitSeconds } = settings.race;
      for (
        let i = 0;
        i < finishWaitSeconds * settings.physics.tickRate &&
        this.state.phase === 'racing';
        i++
      )
        super.advanceTick();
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
        case 'night-storm':
          room.nightStorm();
          break;
        case 'rain':
          room.rain();
          break;
        case 'storm':
          room.storm();
          break;
        case 'hold':
          room.hold();
          break;
        case 'start':
          room.startRacing();
          break;
        case 'hit':
          response.json(room.hitBarrier());
          return;
        case 'station-hit':
          response.json(room.stationHit());
          return;
        case 'replay':
        case 'replay-timeout':
        case 'replay-first':
          response.json(await room.replay(request.params.operation));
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
