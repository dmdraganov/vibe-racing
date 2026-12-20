import { randomUUID } from 'node:crypto';
import { ErrorCode, Room, ServerError, type Client } from '@colyseus/core';
import {
  content,
  isVehicleId,
  playableVehicles,
  settings,
  type RoadPose,
  type VehicleId,
} from '@game/content';
import {
  advanceWeather,
  buildRoadWorld,
  canRepair,
  createProfile,
  createFreeDrive,
  createOnlineCircuit,
  createWeatherSchedule,
  environmentAt,
  idleDrivingInput,
  isNightHour,
  nearestRepair,
  raceOutcome,
  setupKey,
  settleEvent,
  tuneVehicle,
  type EventOutcome,
  type FreeDrive,
  type PlayerProfile,
} from '@game/core';
import {
  isInputPacket,
  raceMessages,
  raceNetwork,
  readGarageRequest,
  readRaceJoin,
  RacePlayerState,
  RaceResultState,
  RaceRoomState,
  type InputFrame,
  type GarageRequest,
  type InputPacket,
  type ProfileMessage,
  type RaceJoinOptions,
  type RacePlayer,
  type RaceRoomSnapshot,
} from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';
import { SessionGarage } from './garage.ts';
import { pendingProfileWrite } from './profile-writes.ts';
import { RaceSettlements, type RaceSaveProgress } from './race-settlements.ts';

const config = content.circuits['bay-circuit'];
const circuit = buildRoadWorld(content.worlds['afterlight-bay'], config);
const tickRate = settings.physics.tickRate;
const tickMs = 1000 / tickRate;
const inputTimeoutTicks = Math.ceil(raceNetwork.inputTimeoutMs / tickMs);

interface DriverSession {
  id: string;
  player: RacePlayer;
  account: ProfileLogin;
  changing: boolean;
  actionTokens: number;
  lastAction: number;
  evacuation?: RoadPose;
  profileRequested: boolean;
  drive: FreeDrive;
  participant: boolean;
  queued: InputPacket[];
  held: InputFrame;
  receivedSeq: number;
  lastInputTick: number;
  inputTokens: number;
  tokenTime: number;
  lastReset: number;
}

interface ProfileLogin {
  garage: SessionGarage;
  token: string | null;
  revision: number;
}

interface RaceAuth extends Pick<
  RaceJoinOptions<VehicleId>,
  'name' | 'vehicleId'
> {
  account: ProfileLogin;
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
  private readonly settlements = new RaceSettlements((profileId, progress) =>
    this.publishProfileProgress(profileId, progress)
  );
  private profileEvent: RaceProfileEvent | null = null;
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
      if (value == null) this.sendProfile(client);
    });
    this.onMessage(raceMessages.garage, (client, value: unknown) => {
      const request = readGarageRequest(value, isVehicleId);
      if (request) void this.action(client, request);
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

  async onAuth(_client: Client, value: unknown): Promise<RaceAuth> {
    const options = readRaceJoin(value, settings.contentVersion, isVehicleId);
    if (typeof options === 'string')
      throw new ServerError(ErrorCode.AUTH_FAILED, options);
    const { name, vehicleId, profileToken } = options;
    if (!profiles) {
      const profile = this.temporaryProfile();
      return {
        name,
        vehicleId: profile.garage[vehicleId]
          ? vehicleId
          : settings.economy.initialVehicle,
        account: {
          garage: new SessionGarage(profile),
          token: null,
          revision: 0,
        },
      };
    }
    const revision = this.settlements.version;
    let login = await profiles.login(profileToken);
    if (typeof login !== 'string') {
      const pending = pendingProfileWrite(login.profile.profileId);
      if (pending) {
        await pending;
        login = await profiles.login(login.token);
      }
    }
    if (login === 'invalid-token')
      throw new ServerError(ErrorCode.AUTH_FAILED, 'invalid-token');
    if (login === 'unavailable')
      throw new ServerError(ErrorCode.AUTH_FAILED, 'profile-unavailable');
    return {
      name,
      vehicleId: login.profile.garage[vehicleId]
        ? vehicleId
        : settings.economy.initialVehicle,
      account: {
        garage: new SessionGarage(login.profile),
        token: login.token,
        revision,
      },
    };
  }

  protected temporaryProfile() {
    return createProfile(randomUUID(), settings.economy);
  }

  async onJoin(
    client: Client,
    _value: unknown,
    { name, vehicleId, account }: RaceAuth
  ) {
    const profile = account.garage.profile;
    const drive = await prepareDrive(profile, vehicleId);
    if (!this.clients.get(client.sessionId)) {
      drive.dispose();
      return;
    }
    if (
      [...this.drivers.values()].some(
        (session) =>
          session.account.garage.profile.profileId === profile.profileId
      )
    ) {
      drive.dispose();
      throw new ServerError(ErrorCode.AUTH_FAILED, 'profile-in-use');
    }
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
      profileRequested: false,
      drive,
      participant: false,
      queued: [],
      held: idleDrivingInput,
      receivedSeq: 0,
      lastInputTick: 0,
      inputTokens: 10,
      tokenTime: this.state.tick,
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
    session.drive.dispose();
    this.drivers.delete(id);
    this.state.players.delete(id);
    if (this.state.hostId === id)
      this.state.hostId = this.drivers.keys().next().value ?? '';
    this.afterWithdrawal(oldPhase);
  }

  onDispose() {
    for (const { drive } of this.drivers.values()) drive.dispose();
    this.drivers.clear();
  }

  private applyProfileProgress(
    account: ProfileLogin,
    progress: RaceSaveProgress
  ) {
    const { message, revision } = progress;
    if (message.status === 'saved' && revision > account.revision) {
      account.garage.profile.credits = message.credits;
      account.garage.profile.records = message.records;
      account.revision = revision;
    }
  }

  private sendProfile(client: Client) {
    const session = this.drivers.get(client.sessionId);
    if (!session) return;
    session.profileRequested = true;
    const account = session.account;
    const { token, garage } = account;
    if (!token) {
      client.send(raceMessages.profile, {
        status: 'offline',
      } satisfies ProfileMessage);
      client.send(raceMessages.garageState, garage.message());
      return;
    }
    const progress = this.settlements.latestFor(garage.profile.profileId);
    if (progress) this.applyProfileProgress(account, progress);
    const { credits, records } = garage.profile;
    client.send(raceMessages.profile, {
      status: 'ready',
      token,
      credits,
      records,
    } satisfies ProfileMessage);
    client.send(raceMessages.garageState, garage.message());
    if (progress) {
      const { message } = progress;
      // Login may be newer than the receipt (for example after another room).
      client.send(
        raceMessages.profile,
        message.status === 'saved' ? { ...message, credits, records } : message
      );
    }
  }

  private publishProfileProgress(
    profileId: string,
    progress: RaceSaveProgress
  ) {
    for (const [id, { account, profileRequested }] of this.drivers) {
      if (account.garage.profile.profileId !== profileId) continue;
      this.applyProfileProgress(account, progress);
      if (profileRequested)
        this.clients.get(id)?.send(raceMessages.profile, progress.message);
    }
  }

  private eligible() {
    return [...this.drivers].flatMap(([id, { player, drive, changing }]) => {
      if (changing) return [];
      const position = drive.getState();
      return this.race.inStartZone(position)
        ? [{ id, name: player.name, vehicleId: player.vehicleId, position }]
        : [];
    });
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
      (kind === 'select' && !garage.profile.garage[vehicleId]) ||
      (kind === 'repair' &&
        (vehicleId !== session.player.vehicleId ||
          !canRepair(circuit, pose) ||
          Math.abs(pose.speed) > settings.economy.repairSpeedKmh / 3.6 ||
          pose.hp >= 100))
    ) {
      client.send(raceMessages.garageState, garage.message(eventId, 'invalid'));
      return;
    }
    session.actionTokens--;
    session.changing = true;
    try {
      const message =
        request.kind === 'select'
          ? garage.message(eventId)
          : await garage.apply(
              request.kind === 'repair' ? { ...request, hp: pose.hp } : request
            );
      if (!this.drivers.has(session.id)) return;
      if (message.status === 'repaired') {
        session.drive.setHp(message.garage[vehicleId]!.hp);
        this.clearInput(session);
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
          this.clearInput(session);
        }
      }
      client.send(raceMessages.garageState, message);
    } finally {
      session.changing = false;
      if (this.drivers.has(session.id)) this.publish();
    }
  }

  private requestStart(id: string) {
    if (id !== this.state.hostId || this.race.phase !== 'free-drive') return;
    const entrants = this.eligible();
    if (!entrants.some((entrant) => entrant.id === id)) return;
    const grid = this.race.start(entrants);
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
    this.publish();
  }

  private requestReset(id: string) {
    const session = this.drivers.get(id);
    if (
      !session ||
      session.changing ||
      this.state.tick - session.lastReset < tickRate / 5
    )
      return;
    if (!session.participant) {
      session.drive.reset();
      this.clearInput(session);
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
        event.eventId,
        result.vehicleId,
        result,
        event.nightAtStart,
        result.place,
        settings.economy,
        participant.setup
      );
      if (profiles) outcomes.set(participant.profileId, outcome);
      else {
        const garage = this.drivers.get(result.id)?.account.garage;
        if (!garage) continue;
        const saved = settleEvent(garage.profile, outcome, undefined);
        if (saved === 'conflict') continue;
        garage.profile = saved.profile;
        this.clients
          .get(result.id)
          ?.send(raceMessages.garageState, garage.message());
      }
    }
    this.settlements.save(this.state.raceId, outcomes);
  }

  private clearInput(session: DriverSession) {
    session.queued.length = 0;
    session.held = idleDrivingInput;
    session.player.appliedSeq = session.receivedSeq;
    session.player.appliedSteps = 0;
    session.player.revision++;
  }

  private place(session: DriverSession, pose: RoadPose, refill = false) {
    session.drive.place(pose, refill);
    this.clearInput(session);
  }

  protected receiveInput(id: string, value: unknown) {
    const session = this.drivers.get(id);
    if (!session || session.changing || !isInputPacket(value)) return;
    if (
      value.seq <= session.receivedSeq ||
      value.revision !== session.player.revision ||
      (session.participant && this.race.stateOf(id)?.phase !== 'racing')
    )
      return;
    const now = this.state.tick;
    session.inputTokens = Math.min(
      10,
      session.inputTokens + ((now - session.tokenTime) * 45) / tickRate
    );
    session.tokenTime = now;
    if (value.frames.length) {
      if (session.inputTokens < 1) return;
      session.inputTokens--;
    }
    session.receivedSeq = value.seq;
    session.lastInputTick = this.state.tick;
    if (!value.frames.length) {
      session.queued.length = 0;
      session.held = idleDrivingInput;
      session.player.appliedSeq = value.seq;
      session.player.appliedSteps = 0;
    } else {
      session.queued.push(value);
      if (session.queued.length > 4) session.queued.shift();
    }
  }

  private driveStep(session: DriverSession, grip: number) {
    const { player } = session;
    if (this.state.tick - session.lastInputTick > inputTimeoutTicks) {
      session.queued.length = 0;
      session.held = idleDrivingInput;
    }
    const packet = session.queued[0];
    if (packet) {
      const index = packet.seq === player.appliedSeq ? player.appliedSteps : 0;
      session.held = packet.frames[index]!;
      player.appliedSeq = packet.seq;
      player.appliedSteps = index + 1;
      if (player.appliedSteps === raceNetwork.stepsPerInput)
        session.queued.shift();
    }
    const hp = session.drive.getState().hp;
    const after = session.drive.step(session.held, grip);
    if (after.hp < hp) {
      const garage = session.account.garage;
      void garage
        .apply({
          kind: 'damage',
          damage: hp - after.hp,
          eventId: randomUUID(),
          vehicleId: player.vehicleId,
        })
        .then((message) => {
          this.clients.get(session.id)?.send(raceMessages.garageState, message);
        });
      if (after.hp === 0) {
        const station = nearestRepair(circuit, after);
        if (session.participant) {
          session.evacuation = station;
          player.evacuated = true;
        }
        session.drive.setHp(100);
        this.place(session, station);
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
      if (!session.participant && !session.changing)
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
        if (session.participant) this.clearInput(session);
      }
    }
    if (this.race.phase === 'results') this.saveResults();
    this.publish();
  }

  private publish() {
    const state = this.state;
    state.phase = this.race.phase;
    state.elapsedSeconds = this.race.elapsedSeconds;
    state.remainingSeconds = this.race.remainingSeconds;
    state.racerCount = this.race.size;
    const eligible = this.race.phase === 'free-drive' ? this.eligible() : [];
    state.canStart =
      eligible.length >= 2 && eligible.some(({ id }) => id === state.hostId);
    const positions = this.race.positions();
    for (const [id, { player, drive, participant }] of this.drivers) {
      const progress = participant ? this.race.stateOf(id) : undefined;
      const { damageCooldowns, ...snapshot } = drive.snapshot();
      Object.assign(player.car, snapshot);
      player.car.cooldowns =
        damageCooldowns
          ?.map(({ barrier, ticks }) => `${barrier}:${ticks}`)
          .join(',') ?? '';
      player.grid = participant ? (this.race.gridOf(id) ?? -1) : -1;
      player.status =
        progress?.phase === 'results' && this.race.phase === 'racing'
          ? 'waiting'
          : (progress?.phase ?? 'free-drive');
      player.position = participant ? (positions.get(id) ?? 0) : 0;
      if (progress?.phase === 'racing') {
        player.lap = progress.lap;
        player.passedGates = progress.passedGates;
        player.penaltySeconds = progress.penaltySeconds;
        player.wrongWay = progress.wrongWay;
      } else {
        player.lap = 0;
        player.passedGates = 0;
        player.penaltySeconds =
          progress?.phase === 'results' ? progress.result.penaltySeconds : 0;
        player.wrongWay = false;
      }
    }
    if (state.phase !== 'results') state.results.clear();
    else if (!state.results.length) {
      for (const result of this.race.results) {
        state.results.push(
          new RaceResultState({
            playerId: result.id,
            name: result.name,
            vehicleId: result.vehicleId,
            place: result.place ?? 0,
            completedLaps: result.completedLaps,
            elapsedSeconds: result.elapsedSeconds,
            penaltySeconds: result.penaltySeconds,
            totalSeconds: result.totalSeconds ?? 0,
          })
        );
      }
    }
  }
}
