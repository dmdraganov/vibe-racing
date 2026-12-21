import { randomUUID } from 'node:crypto';
import { Room, type Client } from '@colyseus/core';
import {
  content,
  defaultRace,
  isVehicleId,
  playableVehicles,
  settings,
  type RoadPose,
  type VehicleId,
} from '@game/content';
import {
  advanceWeather,
  buildRoadWorld,
  damageStep,
  createProfile,
  createFreeDrive,
  createOnlineCircuit,
  createWeatherSchedule,
  environmentAt,
  isNightHour,
  repairDecision,
  raceOutcome,
  setupKey,
  settleEvent,
  tuneVehicle,
  type EventOutcome,
  type FreeDrive,
  type PlayerProfile,
} from '@game/core';
import {
  raceMessages,
  isVehicleReadyRevision,
  raceNetwork,
  readGarageRequest,
  RacePlayerState,
  RaceRoomState,
  type GarageRequest,
  type RacePlayer,
  type RaceRoomSnapshot,
} from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';
import { reportFailure } from '../diagnostics.ts';
import { DriverInput } from './driver-input.ts';
import {
  authenticate,
  ProfileSession,
  type RaceAuth,
} from './race-profiles.ts';
import { PendingGrid, publishRace, startGrid } from './race-snapshot.ts';
import { RaceSettlements } from './race-settlements.ts';

const config = defaultRace.track;
const circuit = buildRoadWorld(defaultRace.world, config);
const tickRate = settings.physics.tickRate;
const tickMs = 1000 / tickRate;

interface DriverSession {
  id: string;
  player: RacePlayer;
  account: ProfileSession;
  changing: boolean;
  actionTokens: number;
  lastAction: number;
  evacuation?: RoadPose;
  drive: FreeDrive;
  participant: boolean;
  input: DriverInput;
  lastReset: number;
}

interface RaceProfileEvent {
  eventId: string;
  participants: ReadonlyMap<string, { profileId: string; setup: string }>;
  nightAtStart: boolean;
}

async function prepareDrive(profile: PlayerProfile, id: VehicleId) {
  const { levels, hp } = profile.garage[id]!;
  const { physics, nitro } = tuneVehicle(
    playableVehicles[id],
    settings.nitro,
    levels,
    settings.economy
  );
  return createFreeDrive(
    settings.physics,
    circuit.area,
    physics,
    nitro,
    content.surfaces[config.surface].grip,
    hp
  );
}

export class RaceRoom extends Room<{ state: RaceRoomSnapshot }> {
  maxClients = settings.maxPlayers;
  maxMessagesPerSecond = 180;
  patchRate = 1000 / raceNetwork.snapshotHz;
  state = new RaceRoomState();
  private readonly drivers = new Map<string, DriverSession>();
  private readonly race = createOnlineCircuit(circuit, settings.race, tickRate);
  private readonly settlements = new RaceSettlements((profileId, progress) => {
    for (const { account } of this.drivers.values()) {
      if (account.garage.profile.profileId === profileId)
        account.progress(progress);
    }
  });
  private profileEvent: RaceProfileEvent | null = null;
  private pendingGrid?: PendingGrid;
  private accruedMs = 0;
  protected readonly weatherRandom = Math.random;

  async onCreate() {
    Object.assign(
      this.state.weather,
      createWeatherSchedule(settings.environment, tickRate, this.weatherRandom)
    );
    await this.setPrivate(true);
    this.onMessage(raceMessages.input, (client, value: unknown) =>
      this.receiveInput(client.sessionId, value)
    );
    this.onMessage(raceMessages.ready, (client, value: unknown) => {
      const session = this.drivers.get(client.sessionId);
      if (
        !session ||
        session.player.vehicleReady ||
        !isVehicleReadyRevision(value) ||
        session.player.revision !== value
      )
        return;
      session.player.vehicleReady = true;
      this.publish();
    });
    this.onMessage(raceMessages.start, (client, value: unknown) => {
      if (value == null) this.requestStart(client.sessionId);
    });
    this.onMessage(raceMessages.reset, (client, value: unknown) => {
      if (value == null) this.requestReset(client.sessionId);
    });
    this.onMessage(raceMessages.abandon, (client, value: unknown) => {
      const session = this.drivers.get(client.sessionId);
      if (
        value == null &&
        session?.participant &&
        (this.race.phase === 'countdown' || this.race.phase === 'racing') &&
        this.race.stateOf(client.sessionId)?.phase !== 'results'
      ) {
        this.release(client.sessionId, session);
      }
    });
    this.onMessage(raceMessages.continue, (client, value: unknown) => {
      const session = this.drivers.get(client.sessionId);
      if (
        value == null &&
        session?.participant &&
        this.race.phase === 'results'
      ) {
        this.release(client.sessionId, session);
      }
    });
    this.onMessage(raceMessages.requestProfile, (client, value: unknown) => {
      const account = this.drivers.get(client.sessionId)?.account;
      if (value == null && account)
        account.send(
          client,
          this.settlements.latestFor(account.garage.profile.profileId)
        );
    });
    this.onMessage(raceMessages.garage, (client, value: unknown) => {
      const request = readGarageRequest(value, isVehicleId);
      if (request)
        void this.action(client, request).catch(() => {
          reportFailure('garage-action');
          const session = this.drivers.get(client.sessionId);
          if (session)
            client.send(
              raceMessages.garageState,
              session.account.garage.message(request.eventId, 'unavailable')
            );
        });
    });
    this.startClock();
  }

  protected startClock() {
    this.setSimulationInterval((deltaMs) => {
      this.accruedMs += Math.min(deltaMs, 250);
      while (this.accruedMs >= tickMs) {
        this.advanceTick();
        this.accruedMs -= tickMs;
      }
    }, tickMs);
  }

  onAuth(_client: Client, value: unknown) {
    return authenticate(value, () => this.temporaryProfile());
  }

  protected temporaryProfile() {
    return createProfile(randomUUID(), settings.economy);
  }

  async onJoin(client: Client, _value: unknown, auth: RaceAuth) {
    const account = new ProfileSession(auth.profile, auth.token);
    let drive: FreeDrive | undefined;
    try {
      await account.open(auth.returning);
      const profile = account.garage.profile;
      const vehicleId = profile.garage[auth.vehicleId]
        ? auth.vehicleId
        : settings.economy.initialVehicle;
      drive = await prepareDrive(profile, vehicleId);
      if (!this.clients.get(client.sessionId)) return;
      this.addDriver(client, auth.name, vehicleId, account, drive);
    } finally {
      if (!this.drivers.has(client.sessionId)) {
        account.close();
        drive?.dispose();
      }
    }
  }

  private addDriver(
    client: Client,
    name: string,
    vehicleId: VehicleId,
    account: ProfileSession,
    drive: FreeDrive
  ) {
    const profile = account.garage.profile;
    const colors = new Set(
      [...this.drivers.values()].map(({ player }) => player.color)
    );
    const color = circuit.spawnPoints.findIndex(
      (_, index) => !colors.has(index)
    );
    const player = new RacePlayerState();
    player.name = name;
    player.vehicleId = vehicleId;
    player.setup = setupKey(profile.garage[vehicleId]!.levels);
    player.color = color;
    const session: DriverSession = {
      id: client.sessionId,
      player,
      account,
      changing: false,
      actionTokens: 4,
      lastAction: performance.now(),
      drive,
      participant: false,
      input: new DriverInput(player),
      lastReset: -Infinity,
    };
    this.place(session, circuit.spawnPoints[color]!, true);
    this.drivers.set(client.sessionId, session);
    this.state.players.set(client.sessionId, player);
    if (!this.state.hostId) this.state.hostId = client.sessionId;
    this.publish();
  }

  onLeave(client: Client) {
    const id = client.sessionId;
    const session = this.drivers.get(id);
    if (!session) return;
    const oldPhase = this.race.phase;
    if (session.participant) this.race.withdraw(id);
    session.account.close();
    session.drive.dispose();
    this.drivers.delete(id);
    this.state.players.delete(id);
    if (this.state.hostId === id)
      this.state.hostId = this.drivers.keys().next().value ?? '';
    this.afterWithdrawal(oldPhase);
  }

  onDispose() {
    for (const { drive, account } of this.drivers.values()) {
      account.close();
      drive.dispose();
    }
    this.drivers.clear();
  }

  private async action(client: Client, request: GarageRequest) {
    const session = this.drivers.get(client.sessionId);
    if (!session) return;
    const { garage } = session.account;
    const { vehicleId, eventId, kind } = request;
    const pose = session.drive.getState();
    const now = performance.now();
    // Allow a quick purchase followed by selection, but bound database traffic.
    session.actionTokens = Math.min(
      4,
      session.actionTokens + (now - session.lastAction) / 250
    );
    session.lastAction = now;
    if (
      !isVehicleId(vehicleId) ||
      session.participant ||
      session.changing ||
      garage.busy ||
      session.actionTokens < 1 ||
      (kind === 'select' && !garage.profile.garage[vehicleId])
    ) {
      client.send(raceMessages.garageState, garage.message(eventId, 'invalid'));
      return;
    }
    session.actionTokens--;
    session.changing = true;
    this.publish();
    try {
      const message =
        request.kind === 'select'
          ? garage.message(eventId)
          : await garage.apply(
              request.kind === 'repair'
                ? {
                    kind: 'repair-request',
                    eventId,
                    vehicleId,
                    hp: pose.hp,
                    allowed:
                      vehicleId === session.player.vehicleId &&
                      repairDecision(
                        circuit,
                        pose,
                        garage.profile.credits,
                        settings.economy
                      ).allowed,
                  }
                : request,
              () =>
                this.clients
                  .get(session.id)
                  ?.send(
                    raceMessages.garageState,
                    garage.message(eventId, 'unavailable')
                  )
            );
      if (!this.drivers.has(session.id)) return;
      if (
        message.status === 'repaired' &&
        vehicleId === session.player.vehicleId &&
        pose.hp !== message.garage[vehicleId]!.hp
      ) {
        session.drive.setHp(message.garage[vehicleId]!.hp);
        session.input.clear();
      }
      if (
        message.status === 'ready' &&
        (kind === 'select' ||
          (kind === 'upgrade' && session.player.vehicleId === vehicleId))
      ) {
        const setup = setupKey(message.garage[vehicleId]!.levels);
        if (
          session.player.vehicleId !== vehicleId ||
          session.player.setup !== setup
        ) {
          const next = await prepareDrive(garage.profile, vehicleId);
          if (!this.drivers.has(session.id)) {
            next.dispose();
            return;
          }
          if (session.player.vehicleId === vehicleId)
            next.restore(session.drive.snapshot());
          else next.place(circuit.spawnPoints[session.player.color]!, true);
          session.drive.dispose();
          session.drive = next;
          session.player.vehicleId = vehicleId;
          session.player.setup = setup;
          session.player.vehicleReady = false;
          session.input.clear();
        }
      }
      // Preparing a new drive can overlap a settlement from another room.
      client.send(
        raceMessages.garageState,
        garage.message(eventId, message.status, message.delta)
      );
    } finally {
      session.changing = false;
      if (this.drivers.has(session.id)) this.publish();
    }
  }

  private requestStart(id: string) {
    if (
      this.pendingGrid ||
      id !== this.state.hostId ||
      this.race.phase !== 'free-drive'
    )
      return;
    const entrants = startGrid(this.race, this.drivers, id);
    if (!entrants.length) return;
    this.pendingGrid = new PendingGrid(
      id,
      entrants,
      performance.now() + settings.gridWaitSeconds * 1000
    );
    this.publish();
  }

  private checkGrid() {
    if (!this.pendingGrid) return;
    const result = this.pendingGrid.check(
      this.race,
      this.drivers,
      this.state.hostId,
      performance.now()
    );
    if (result.status === 'waiting') {
      this.state.gridReady = result.ready;
      this.state.gridSize = result.size;
      return;
    }
    this.pendingGrid = undefined;
    this.state.gridSize = this.state.gridReady = 0;
    if (result.status === 'cancelled') return;
    const grid = this.race.start(result.entrants);
    if (!grid) return;
    this.state.raceId++;
    const participants = new Map<
      string,
      { profileId: string; setup: string }
    >();
    for (const [playerId, pose] of grid) {
      const session = this.drivers.get(playerId)!;
      session.participant = true;
      participants.set(playerId, {
        profileId: session.account.garage.profile.profileId,
        setup: session.player.setup,
      });
      this.place(session, pose, true);
    }
    if (participants.size) {
      this.profileEvent = {
        eventId: randomUUID(),
        participants,
        nightAtStart: false,
      };
    }
  }

  private requestReset(id: string) {
    const session = this.drivers.get(id);
    if (
      !session ||
      !session.player.vehicleReady ||
      session.changing ||
      this.state.tick - session.lastReset < tickRate / 5
    )
      return;
    if (!session.participant) {
      session.drive.reset();
      session.input.clear();
    } else {
      const pose = this.race.reset(id);
      if (!pose) return;
      this.place(session, pose);
    }
    session.lastReset = this.state.tick;
    this.publish();
  }

  private release(id: string, session: DriverSession) {
    const oldPhase = this.race.phase;
    session.participant = false;
    this.race.withdraw(id);
    this.place(session, session.evacuation ?? circuit.area.spawn);
    delete session.evacuation;
    session.player.evacuated = false;
    this.afterWithdrawal(oldPhase);
  }

  private afterWithdrawal(oldPhase: typeof this.race.phase) {
    if (oldPhase === 'countdown' && this.race.phase === 'free-drive') {
      this.profileEvent = null;
      for (const session of this.drivers.values()) {
        if (!session.participant) continue;
        session.participant = false;
        this.place(session, circuit.area.spawn);
      }
    }
    if (this.race.phase === 'results') {
      this.saveResults();
      if (![...this.drivers.values()].some((s) => s.participant)) {
        this.race.clearResults();
      }
    }
    this.publish();
  }

  private saveResults() {
    const event = this.profileEvent;
    if (!event) return;
    this.profileEvent = null;
    const outcomes = new Map<string, EventOutcome>();
    for (const result of this.race.results) {
      const participant = event.participants.get(result.id);
      if (!participant) continue;
      const outcome = raceOutcome(
        {
          event: defaultRace,
          eventId: event.eventId,
          vehicleId: result.vehicleId,
          nightAtStart: event.nightAtStart,
          setup: participant.setup,
        },
        result,
        { format: 'competition', place: result.place },
        settings.economy
      );
      if (profiles) outcomes.set(participant.profileId, outcome);
      else {
        const garage = this.drivers.get(result.id)?.account.garage;
        if (!garage) continue;
        const saved = settleEvent(
          garage.profile,
          outcome,
          undefined,
          settings.economy
        );
        if (saved === 'conflict') continue;
        garage.profile = saved.profile;
        this.clients
          .get(result.id)
          ?.send(raceMessages.garageState, garage.message());
      }
    }
    this.settlements.save(this.state.raceId, outcomes);
  }

  private place(session: DriverSession, pose: RoadPose, refill = false) {
    session.drive.place(pose, refill);
    session.input.clear();
  }

  protected receiveInput(id: string, value: unknown) {
    const session = this.drivers.get(id);
    if (
      !session ||
      !session.player.vehicleReady ||
      session.changing ||
      (session.participant && this.race.stateOf(id)?.phase !== 'racing')
    )
      return;
    session.input.receive(value, this.state.tick);
  }

  private driveStep(session: DriverSession, grip: number) {
    const { player } = session;
    const before = session.drive.getState();
    const after = session.drive.step(session.input.next(this.state.tick), grip);
    const { damage, evacuation } = damageStep(circuit, before, after);
    if (damage) {
      const garage = session.account.garage;
      const eventId = randomUUID();
      void garage
        .apply(
          {
            kind: 'damage',
            damage,
            eventId,
            vehicleId: player.vehicleId,
          },
          () =>
            this.clients
              .get(session.id)
              ?.send(
                raceMessages.garageState,
                garage.message(eventId, 'unavailable')
              )
        )
        .then((message) => {
          this.clients.get(session.id)?.send(raceMessages.garageState, message);
        })
        .catch(() => reportFailure('damage'));
      if (evacuation) {
        if (session.participant) {
          session.evacuation = evacuation.pose;
          player.evacuated = true;
        }
        session.drive.setHp(evacuation.hp);
        this.place(session, evacuation.pose);
      }
    }
    // The race must see the pre-evacuation state even after the car has moved.
    return after;
  }

  protected advanceTick() {
    const tick = ++this.state.tick;
    const { weather } = this.state;
    advanceWeather(
      weather,
      tick,
      settings.environment,
      tickRate,
      this.weatherRandom
    );
    const { grip, hour } = environmentAt(
      tick,
      weather,
      settings.environment,
      tickRate
    );
    for (const session of this.drivers.values()) {
      if (
        !session.participant &&
        !session.changing &&
        session.player.vehicleReady
      )
        this.driveStep(session, grip);
    }
    this.race.step((id) => {
      const session = this.drivers.get(id)!;
      const before = session.drive.getState();
      const after = this.driveStep(session, grip);
      return [before, after];
    });
    for (const [id, session] of this.drivers) {
      if (
        session.player.status === 'racing' &&
        this.race.stateOf(id)?.phase === 'results'
      ) {
        const { x, y, z, yaw } = session.drive.getState();
        this.place(session, { position: [x, y, z], rotation: yaw });
      }
    }
    if (this.state.phase === 'countdown' && this.race.phase === 'racing') {
      if (this.profileEvent) this.profileEvent.nightAtStart = isNightHour(hour);
      for (const session of this.drivers.values()) {
        if (session.participant) session.input.clear();
      }
    }
    if (this.race.phase === 'results') this.saveResults();
    this.publish();
  }

  private publish() {
    this.checkGrid();
    publishRace(this.state, this.race, this.drivers);
  }
}
