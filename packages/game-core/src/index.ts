export { createWorld, preparePhysics } from './physics/world.ts';
export {
  settleGarage,
  repairDecision,
  damageStep,
  type RepairDecision,
  setupKey,
  stockVehicle,
  tuneVehicle,
  type GarageCommand,
  type GarageReceipt,
  type GarageSettlement,
  type VehicleState,
} from './garage.ts';
export {
  createProfile,
  driftOutcome,
  pursuitOutcome,
  type RaceAttempt,
  isNightHour,
  raceOutcome,
  recordKey,
  settleEvent,
  type EventOutcome,
  type EventReceipt,
  type PlayerProfile,
  type Settlement,
} from './progression.ts';
export {
  advanceWeather,
  createWeatherSchedule,
  environmentAt,
  type Environment,
  type WeatherSchedule,
} from './simulation/environment.ts';
export {
  createCircuitRace,
  type RaceResult,
  type RaceState,
} from './race/circuit-race.ts';
export { buildCircuit, type Circuit, type RaceGate } from './tracks/circuit.ts';
export {
  createOnlineCircuit,
  type OnlineResult,
} from './race/online-circuit.ts';
export { createRoadRoute, offsetRoad } from './tracks/road.ts';
export { buildRoadWorld, type RoadWorld } from './tracks/road-world.ts';
export { buildSprint } from './tracks/sprint.ts';
export {
  createFreeDrive,
  type BarrierContact,
  type DriveSnapshot,
  type DriveState,
  type FreeDrive,
} from './simulation/free-drive.ts';
export { type DrivingInput, idleDrivingInput } from './vehicles/driver.ts';
export { nearestRepair, canRepair, repairLocation } from './tracks/repair.ts';
