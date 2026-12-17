export { isCompatibleJoin, type JoinOptions } from './messages/join.ts';
export { LobbyState } from './schemas/lobby.ts';

export const rooms = { lobby: 'lobby', race: 'race' } as const;
