import {
  defaultVehicleId,
  playableVehicles,
  type VehicleId,
} from '@game/content';
import { loadLocalProfile, saveLocalGarage } from '../profiles/local.ts';
import { required } from '../ui/dom.ts';
import { openGarage } from '../ui/garage.ts';
import { refreshLocalProfile } from '../ui/profile.ts';
import { soloSaves } from './solo-saves.ts';

const errors = {
  conflict: 'Профиль изменился. Откройте гараж заново.',
  invalid: 'Операция недоступна. Проверьте машину и уровень улучшения.',
  insufficient: 'Недостаточно кредитов.',
  unavailable: 'Не удалось сохранить изменения. Попробуйте ещё раз.',
};

export function bindLocalGarage(
  onSelect: (id: VehicleId) => void,
  canOpen: () => boolean
) {
  const open = required(document, '#choose-car', 'button');
  const label = required(document, '#selected-car');
  let selected: VehicleId = defaultVehicleId;
  label.textContent = playableVehicles[selected].name;
  open.addEventListener('click', async () => {
    open.disabled = true;
    await soloSaves.finish();
    const profile = await loadLocalProfile();
    // A different launch may have started while storage was being read.
    if (!canOpen()) return;
    open.disabled = false;
    openGarage(
      profile,
      selected,
      async (command) => {
        const result = await soloSaves.afterPending(() =>
          saveLocalGarage(command)
        );
        if (typeof result === 'string') return errors[result];
        refreshLocalProfile();
        return result.profile;
      },
      (id) => {
        selected = id;
        label.textContent = playableVehicles[id].name;
        onSelect(id);
      },
      'Одиночная игра'
    );
  });
  return () => selected;
}
