export { isCompatibleJoin, type JoinOptions } from './messages/join.ts';
export {
  isProfileToken,
  readProfileMessage,
  type ProfileMessage,
} from './messages/profile.ts';
export { LobbyState } from './schemas/lobby.ts';
export { decodeCooldowns, encodeCooldowns } from './messages/cooldowns.ts';
export {
  readGarageRequest,
  readGarageMessage,
  type GarageMessage,
  type GarageRequest,
} from './messages/garage.ts';
export {
  isInputPacket,
  raceMessages,
  raceNetwork,
  readRaceJoin,
  validPlayerName,
  type InputFrame,
  type InputPacket,
  type RaceJoinOptions,
} from './messages/race.ts';
export {
  RacePlayerState,
  RaceResultState,
  RaceRoomState,
  type RacePlayer,
  type RacePlayerStatus,
  type RacePhase,
  type RaceRoomSnapshot,
} from './schemas/race.ts';

export const rooms = { lobby: 'lobby', race: 'race' } as const;
