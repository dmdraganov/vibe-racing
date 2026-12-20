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
  createFreeDrive,
  createOnlineCircuit,
  createWeatherSchedule,
  environmentAt,
  idleDrivingInput,
  isNightHour,
  raceOutcome,
  type EventOutcome,
  type FreeDrive,
  type PlayerProfile,
} from '@game/core';
import {
  isInputPacket,
  raceMessages,
  raceNetwork,
  readRaceJoin,
  RacePlayerState,
  RaceResultState,
  RaceRoomState,
  type InputFrame,
  type InputPacket,
  type ProfileMessage,
  type RaceJoinOptions,
  type RacePlayer,
  type RaceRoomSnapshot,
} from '@game/protocol';
import { profiles } from '../modules/players/profiles.ts';
import { RaceSettlements, type RaceSaveProgress } from './race-settlements.ts';

const config = content.circuits['bay-circuit'];
const circuit = buildRoadWorld(content.worlds['afterlight-bay'], config);
const tickRate = settings.physics.tickRate;
const tickMs = 1000 / tickRate;
const inputTimeoutTicks = Math.ceil(raceNetwork.inputTimeoutMs / tickMs);

interface DriverSession {
  player: RacePlayer;
  account: ProfileLogin | null;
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

interface ProfileLogin extends Pick<
  PlayerProfile,
  'profileId' | 'credits' | 'records'
> {
  token: string;
  revision: number;
}

interface RaceAuth extends Pick<
  RaceJoinOptions<VehicleId>,
  'name' | 'vehicleId'
> {
  account: ProfileLogin | null;
}

interface RaceProfileEvent {
  eventId: string;
  participants: ReadonlyMap<string, string>;
  nightAtStart: boolean;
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
    if (!profiles) return { name, vehicleId, account: null };
    const revision = this.settlements.version;
    const login = await profiles.login(profileToken);
    if (login === 'invalid-token')
      throw new ServerError(ErrorCode.AUTH_FAILED, 'invalid-token');
    if (login === 'unavailable')
      throw new ServerError(ErrorCode.AUTH_FAILED, 'profile-unavailable');
    const { profileId, credits, records } = login.profile;
    return {
      name,
      vehicleId,
      account: { profileId, token: login.token, credits, records, revision },
    };
  }

  async onJoin(
    client: Client,
    _value: unknown,
    { name, vehicleId, account }: RaceAuth
  ) {
    const drive = await createFreeDrive(
      settings.physics,
      circuit.area,
      playableVehicles[vehicleId].physics,
      settings.nitro,
      content.surfaces[config.surface].grip
    );
    if (!this.clients.get(client.sessionId)) {
      drive.dispose();
      return;
    }
    if (
      account &&
      [...this.drivers.values()].some(
        (session) => session.account?.profileId === account.profileId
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
    player.color = color;
    const session: DriverSession = {
      player,
      account,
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
      account.credits = message.credits;
      account.records = message.records;
      account.revision = revision;
    }
  }

  private sendProfile(client: Client) {
    const session = this.drivers.get(client.sessionId);
    if (!session) return;
    session.profileRequested = true;
    const account = session.account;
    if (!account) {
      client.send(raceMessages.profile, {
        status: 'offline',
      } satisfies ProfileMessage);
      return;
    }
    const progress = this.settlements.latestFor(account.profileId);
    if (progress) this.applyProfileProgress(account, progress);
    const { token, credits, records } = account;
    client.send(raceMessages.profile, {
      status: 'ready',
      token,
      credits,
      records,
    } satisfies ProfileMessage);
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
      if (account?.profileId !== profileId) continue;
      this.applyProfileProgress(account, progress);
      if (profileRequested)
        this.clients.get(id)?.send(raceMessages.profile, progress.message);
    }
  }

  private eligible() {
    return [...this.drivers].flatMap(([id, { player, drive }]) => {
      const position = drive.getState();
      return this.race.inStartZone(position)
        ? [{ id, name: player.name, vehicleId: player.vehicleId, position }]
        : [];
    });
  }

  private requestStart(id: string) {
    if (id !== this.state.hostId || this.race.phase !== 'free-drive') return;
    const entrants = this.eligible();
    if (!entrants.some((entrant) => entrant.id === id)) return;
    const grid = this.race.start(entrants);
    if (!grid) return;
    this.state.raceId++;
    const participants = new Map<string, string>();
    for (const [playerId, pose] of grid) {
      const session = this.drivers.get(playerId)!;
      session.participant = true;
      if (session.account)
        participants.set(playerId, session.account.profileId);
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
    if (!session || this.state.tick - session.lastReset < tickRate / 5) return;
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
    this.place(session, circuit.area.spawn);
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
      const profileId = event.participants.get(result.id);
      if (!profileId) continue;
      outcomes.set(
        profileId,
        raceOutcome(
          event.eventId,
          result.vehicleId,
          result,
          event.nightAtStart,
          result.place,
          settings.economy
        )
      );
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
    if (!session || !isInputPacket(value)) return;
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
    return session.drive.step(session.held, grip);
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
      if (!session.participant) this.driveStep(session, grip);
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
      Object.assign(player.car, drive.snapshot());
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
