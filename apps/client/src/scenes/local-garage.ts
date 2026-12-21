import {
  defaultVehicleId,
  playableVehicles,
  type VehicleId,
} from '@game/content';
import { loadLocalProfile, saveLocalGarage } from '../profiles/local.ts';
import { required } from '../ui/dom.ts';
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
  menuVisit: () => number | undefined,
  onOpen: () => void,
  onClose: () => void
) {
  const open = required(document, '#choose-car', 'button');
  const label = required(document, '#selected-car');
  const status = required(document, '#garage-opening');
  let selected: VehicleId = defaultVehicleId;
  label.textContent = playableVehicles[selected].name;
  open.addEventListener('click', async () => {
    const visit = menuVisit();
    if (open.getAttribute('aria-busy') === 'true' || visit === undefined)
      return;
    open.setAttribute('aria-busy', 'true');
    status.hidden = false;
    status.textContent = 'Открываем гараж…';
    try {
      const [{ openGarage }, profile] = await Promise.all([
        import('../ui/garage.ts'),
        soloSaves.finish().then(() => loadLocalProfile()),
      ]);
      if (menuVisit() !== visit) return;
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
        'Одиночная игра',
        onClose
      );
      onOpen();
      status.hidden = true;
    } catch {
      status.textContent = 'Не удалось открыть гараж. Повторите попытку.';
    } finally {
      open.removeAttribute('aria-busy');
      if (menuVisit() !== visit) status.hidden = true;
    }
  });
  return () => selected;
}
