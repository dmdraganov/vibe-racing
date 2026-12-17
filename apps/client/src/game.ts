import { settings } from '@game/content';
import { joinLobby } from './network/lobby.ts';

export async function connect(status: HTMLOutputElement) {
  const room = await joinLobby();
  room.onStateChange(({ players }) => {
    status.value = `Игроков в лобби: ${players} из ${settings.maxPlayers}`;
  });
  room.onLeave(() => {
    status.value = 'Связь потеряна. Обновите страницу.';
  });
  window.addEventListener('pagehide', () => void room.leave(), { once: true });
}
