import { schema, t, type SchemaType } from '@colyseus/schema';

export type RacePhase = 'free-drive' | 'countdown' | 'racing' | 'results';
export type RacePlayerStatus = RacePhase | 'waiting';

export const CarState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    yaw: t.float64().default(0),
    speed: t.float32().default(0),
    hp: t.uint8().default(100),
    cooldowns: t.string().default(''),
    velocityX: t.float32().default(0),
    velocityZ: t.float32().default(0),
    yawRate: t.float32().default(0),
    steering: t.float64().default(0),
    nitro: t.float64().default(0),
    nitroActive: t.boolean().default(false),
    rechargeDelay: t.float64().default(0),
  },
  'RaceCarState'
);

export const RacePlayerState = schema(
  {
    name: t.string().default(''),
    vehicleId: t.string().default(''),
    setup: t.string().default('stock'),
    vehicleReady: t.boolean().default(false),
    evacuated: t.boolean().default(false),
    color: t.uint8().default(0),
    car: t.ref(CarState).default(() => new CarState()),
    revision: t.uint32().default(0),
    appliedSeq: t.uint32().default(0),
    appliedSteps: t.uint8().default(0),
    status: t.string<RacePlayerStatus>().default('free-drive'),
    grid: t.int8().default(-1),
    lap: t.uint8().default(0),
    passedGates: t.uint8().default(0),
    position: t.uint8().default(0),
    wrongWay: t.boolean().default(false),
    penaltySeconds: t.float64().default(0),
  },
  'RacePlayerState'
);

export const RaceResultState = schema(
  {
    playerId: t.string(),
    name: t.string(),
    vehicleId: t.string(),
    place: t.uint8(), // Zero denotes DNF.
    completedLaps: t.uint8(),
    elapsedSeconds: t.float64(),
    penaltySeconds: t.float64(),
    totalSeconds: t.float64(), // Only used when place is nonzero.
  },
  'RaceResultState'
);

const WeatherState = schema(
  {
    startTick: t.uint32().default(0),
    durationTicks: t.uint32().default(1),
    from: t.uint8().default(0),
    to: t.uint8().default(1),
  },
  'WeatherState'
);

export const RaceRoomState = schema(
  {
    hostId: t.string().default(''),
    phase: t.string<RacePhase>().default('free-drive'),
    tick: t.uint32().default(0),
    weather: t.ref(WeatherState).default(() => new WeatherState()),
    raceId: t.uint32().default(0),
    elapsedSeconds: t.float64().default(0),
    remainingSeconds: t.float64().default(0),
    racerCount: t.uint8().default(0),
    canStart: t.boolean().default(false),
    gridSize: t.uint8().default(0),
    gridReady: t.uint8().default(0),
    players: t.map(RacePlayerState),
    results: t.array(RaceResultState),
  },
  'RaceRoomState'
);

export type RacePlayer = SchemaType<typeof RacePlayerState>;
export type RaceRoomSnapshot = SchemaType<typeof RaceRoomState>;
