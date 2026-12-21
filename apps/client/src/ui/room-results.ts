import { isVehicleId, playableVehicles } from '@game/content';
import type { RaceRoomSnapshot } from '@game/protocol';
import { required } from './dom.ts';
import { formatTime } from './hud/race-hud.ts';

export function showRoomResults(
  dialog: HTMLDialogElement,
  results: RaceRoomSnapshot['results'],
  laps: number
) {
  const rows = [...results].map((result) => {
    const row = document.createElement('tr');
    const values = [
      result.place ? String(result.place) : 'DNF',
      result.name,
      isVehicleId(result.vehicleId)
        ? playableVehicles[result.vehicleId].name
        : '—',
      `${result.completedLaps}/${laps}`,
      formatTime(result.elapsedSeconds),
      `+${formatTime(result.penaltySeconds)}`,
      result.place ? formatTime(result.totalSeconds) : '—',
    ];
    for (const value of values) row.insertCell().textContent = value;
    return row;
  });
  required(dialog, 'tbody').replaceChildren(...rows);
  dialog.showModal();
}
