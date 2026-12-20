import {
  defaultVehicleId,
  playableVehicles,
  type VehicleId,
} from '@game/content';
import type { createPreview } from '../game/rendering/preview.ts';

const descriptions: Record<VehicleId, string> = {
  mx5: 'Лёгкий родстер быстро меняет направление. Удобен для знакомства с трассой.',
  m3: 'Универсальное купе для городских связок и быстрых прямых.',
  '350z':
    'Задняя ось легко уходит в занос. Попробуйте удержать его в поворотах порта.',
  supra: 'Мощный разгон на прямой. Перед крутым поворотом тормозите заранее.',
  gtr: 'Полный привод и высокое сцепление помогают держать траекторию в дождь.',
};

export function bindGarage(onSelect: (id: VehicleId) => void) {
  const open = document.querySelector<HTMLButtonElement>('#choose-car')!;
  const label = document.querySelector<HTMLElement>('#selected-car')!;
  const dialog = document.querySelector<HTMLDialogElement>('#garage')!;
  const options = dialog.querySelector('#garage-options')!;
  const canvas = dialog.querySelector('canvas')!;
  const message = dialog.querySelector('#preview-message')!;
  const buttons = new Map<VehicleId, HTMLButtonElement>();
  let selected: VehicleId = defaultVehicleId;
  let current: VehicleId = selected;
  let preview: ReturnType<typeof createPreview> | undefined;
  label.textContent = playableVehicles[selected].name;

  function show(id: VehicleId) {
    current = id;
    for (const [key, button] of buttons)
      button.setAttribute('aria-pressed', String(key === id));
    const { physics, horsepower, drivetrain } = playableVehicles[id];
    dialog.querySelector('#garage-description')!.textContent = descriptions[id];
    const specs = [
      ['Масса', `${physics.mass} кг`],
      ['Мощность', `${horsepower} л. с.`],
      ['Привод', drivetrain === 'AWD' ? 'Полный' : 'Задний'],
      [
        'Сцепление',
        physics.grip.toLocaleString('ru', { minimumFractionDigits: 2 }),
      ],
    ] as const;
    dialog.querySelector('#garage-specs')!.replaceChildren(
      ...specs.map(([name, value]) => {
        const group = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = name;
        detail.textContent = value;
        group.append(term, detail);
        return group;
      })
    );
    preview?.show(id);
  }

  for (const { id, name, class: tier } of Object.values(playableVehicles)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    const badge = document.createElement('b');
    badge.textContent = tier;
    badge.setAttribute('aria-label', `Класс ${tier}`);
    button.append(badge);
    button.addEventListener('click', () => show(id));
    buttons.set(id, button);
    options.append(button);
  }

  open.addEventListener('click', async () => {
    dialog.returnValue = '';
    show(selected);
    dialog.showModal();
    buttons.get(selected)?.focus();
    message.textContent = 'Загрузка модели…';
    try {
      const { createPreview } = await import('../game/rendering/preview.ts');
      if (!dialog.open || preview) return;
      preview = createPreview(canvas);
      preview.show(current);
      message.textContent = '';
    } catch (error) {
      console.error(error);
      message.textContent = 'Предпросмотр недоступен';
    }
  });
  dialog.addEventListener('close', () => {
    preview?.dispose();
    preview = undefined;
    if (dialog.returnValue === 'select') {
      selected = current;
      label.textContent = playableVehicles[selected].name;
      onSelect(selected);
    }
  });
  return () => selected;
}
