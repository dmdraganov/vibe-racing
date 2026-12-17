import { schema, t } from '@colyseus/schema';

export const LobbyState = schema({ players: t.uint8().default(0) }, 'LobbyState');
