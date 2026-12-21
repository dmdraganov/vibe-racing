import {
  defaultVehicleId,
  playableVehicles,
  settings,
  upgradeOrder,
  type Levels,
  type Upgrade,
  type VehicleId,
} from '@game/content';
import {
  stockVehicle,
  tuneVehicle,
  type GarageCommand,
  type PlayerProfile,
} from '@game/core';
import type { createPreview } from '../game/rendering/preview.ts';
import { eventId as createEventId } from '../event-id.ts';
import { required } from './dom.ts';

const descriptions: Record<VehicleId, string> = {
  mx5: 'Лёгкий родстер быстро меняет направление. Удобен для знакомства с трассой.',
  'm3-g80': 'Мощный спортивный седан для городских связок и быстрых прямых.',
  '370z':
    'Задняя ось легко уходит в занос. Попробуйте удержать его в поворотах порта.',
  '911-gt3-rs-992':
    'Трековый спорткар с сильными тормозами и высоким сцеплением.',
  gtr: 'Полный привод и высокое сцепление помогают держать траекторию в дождь.',
};

const upgrades: Record<Upgrade, string> = {
  engine: 'Двигатель',
  turbo: 'Турбо',
  gear: 'Трансмиссия',
  brake: 'Тормоза',
  suspension: 'Подвеска',
  tire: 'Шины',
  nitro: 'Нитро',
};
const money = (value: number) => `${value.toLocaleString('ru')} кр.`;
type Purchase = Extract<GarageCommand, { kind: 'buy' | 'upgrade' }>;
type Submit = (command: Purchase) => Promise<PlayerProfile | string>;

function stats(id: VehicleId, levels: Levels) {
  const { physics, nitro } = tuneVehicle(
    playableVehicles[id],
    settings.nitro,
    levels,
    settings.economy
  );
  return {
    'Разгон, м/с²': physics.acceleration,
    'Предел, км/ч': physics.topSpeed * 3.6,
    'Торможение, м/с²': physics.braking,
    'Руление, рад/с': physics.steeringRate,
    'Боковое затухание, 1/с': physics.lateralDamping,
    Сцепление: physics.grip,
    'Нитро, ед.': nitro.capacity,
  };
}

function comparison(
  id: VehicleId,
  levels: Levels,
  category: Upgrade,
  available: boolean
) {
  const before = stats(id, levels);
  const after = stats(id, {
    ...levels,
    [category]: levels[category] + (available ? 1 : 0),
  });
  return Object.entries(before).map(([name, value]) => {
    const next = after[name as keyof typeof after];
    const text = value.toLocaleString('ru');
    return [
      name,
      next === value ? text : `${text} → ${next.toLocaleString('ru')}`,
    ] as const;
  });
}

export function openGarage(
  profile: PlayerProfile | null,
  selected: VehicleId,
  submit: Submit,
  onSelect: (id: VehicleId) => void,
  mode: string
) {
  const dialog = required(document, '#garage', 'dialog');
  if (dialog.open) return;
  const events = new AbortController();
  const { signal } = events;
  const fieldset = required(dialog, 'fieldset', 'fieldset');
  const tabs = dialog.querySelectorAll<HTMLButtonElement>(
    '#garage-tabs button'
  );
  const tuning = required(dialog, '#garage-upgrades');
  const purchase = required(dialog, '#garage-purchase', 'button');
  const select = required(dialog, '[value="select"]', 'button');
  const status = required(dialog, '#garage-status');
  const options = required(dialog, '#garage-options');
  const canvas = required(dialog, 'canvas', 'canvas');
  const message = required(dialog, '#preview-message');
  const balance = required(dialog, '#garage-balance');
  const name = required(dialog, '#garage-vehicle');
  const description = required(dialog, '#garage-description');
  const specsList = required(dialog, '#garage-specs');
  const quote = required(dialog, '#garage-quote');
  const buttons = new Map<VehicleId, HTMLButtonElement>();
  const categories = new Map<Upgrade, HTMLButtonElement>();
  const owned = (id: VehicleId) =>
    profile?.ownedVehicles.includes(id) ?? id === defaultVehicleId;
  let current = owned(selected) ? selected : defaultVehicleId;
  let tab = 'owned';
  let category: Upgrade = 'engine';
  let preview: ReturnType<typeof createPreview> | undefined;
  required(dialog, '#garage-title').textContent = `Гараж (${mode})`;
  options.replaceChildren();
  tuning.replaceChildren();

  function render(note = '') {
    const shop = tab === 'shop';
    const tuningCar = tab === 'tuning';
    const mine = owned(current);
    const vehicle = playableVehicles[current];
    const { horsepower, drivetrain } = vehicle;
    const { hp, levels } = profile?.garage[current] ?? stockVehicle();
    const { physics } = tuneVehicle(
      vehicle,
      settings.nitro,
      levels,
      settings.economy
    );
    const price = tuningCar
      ? settings.economy.upgrades[category].prices[levels[category]]
      : mine
        ? undefined
        : vehicle.price;
    for (const button of tabs)
      button.setAttribute('aria-pressed', String(tab === button.value));
    for (const [key, button] of buttons) {
      button.hidden = !shop && !owned(key);
      button.setAttribute('aria-pressed', String(key === current));
    }
    tuning.hidden = !tuningCar;
    for (const [key, button] of categories) {
      button.textContent = `${upgrades[key]} ${levels[key]}/${settings.economy.upgrades[key].prices.length}`;
      button.setAttribute('aria-pressed', String(key === category));
    }
    balance.textContent = profile
      ? `Баланс: ${money(profile.credits)}`
      : 'Без профиля';
    name.textContent = `${vehicle.name} (${mine ? `в гараже, ${hp} HP` : 'в продаже'})`;
    description.textContent = tuningCar ? '' : descriptions[current];
    const fleet = Object.values(playableVehicles);
    const specs = tuningCar
      ? comparison(current, levels, category, price !== undefined)
      : ([
          [
            'Масса',
            `${physics.mass} кг`,
            physics.mass / Math.max(...fleet.map((car) => car.physics.mass)),
          ],
          [
            'Мощность',
            `${horsepower} л. с.`,
            horsepower / Math.max(...fleet.map((car) => car.horsepower)),
          ],
          ['Привод', drivetrain === 'AWD' ? 'Полный' : 'Задний'],
          [
            'Сцепление',
            physics.grip.toLocaleString('ru', { minimumFractionDigits: 2 }),
            physics.grip / Math.max(...fleet.map((car) => car.physics.grip)),
          ],
        ] as const);
    specsList.replaceChildren(
      ...specs.map(([name, value, fraction]) => {
        const group = document.createElement('div');
        const term = document.createElement('dt');
        const detail = document.createElement('dd');
        term.textContent = name;
        detail.textContent = value;
        if (value.includes('→')) detail.className = 'garage-gain';
        group.append(term, detail);
        if (fraction !== undefined) {
          group.style.setProperty('--fill', `${Math.min(fraction, 1) * 100}%`);
          group.className = 'spec-bar';
        }
        return group;
      })
    );
    select.hidden = !mine || tuningCar;
    purchase.hidden = price === undefined;
    purchase.disabled =
      !profile || price === undefined || price > profile.credits;
    purchase.textContent = tuningCar
      ? `Улучшить до ур. ${levels[category] + 1}`
      : 'Купить';
    quote.textContent =
      price === undefined
        ? tuningCar
          ? 'Максимальный уровень'
          : ''
        : `Цена: ${money(price)}` +
          (!profile
            ? ''
            : price > profile.credits
              ? ` Не хватает ${money(price - profile.credits)}`
              : ` Останется ${money(profile.credits - price)}`);
    status.textContent = profile
      ? note
      : 'Локальный профиль недоступен. Покупки отключены.';
  }

  function show(id: VehicleId) {
    if (current !== id) preview?.show(id);
    current = id;
    render();
  }
  for (const button of tabs) {
    button.addEventListener(
      'click',
      () => {
        tab = button.value;
        show(
          owned(current) || tab === 'shop'
            ? current
            : owned(selected)
              ? selected
              : defaultVehicleId
        );
      },
      { signal }
    );
  }
  for (const key of upgradeOrder) {
    const button = document.createElement('button');
    button.type = 'button';
    button.addEventListener(
      'click',
      () => {
        category = key;
        render();
      },
      { signal }
    );
    categories.set(key, button);
    tuning.append(button);
  }
  for (const { id, name, class: tier } of Object.values(playableVehicles)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    const badge = document.createElement('b');
    badge.textContent = tier;
    badge.setAttribute('aria-label', `Класс ${tier}`);
    button.append(badge);
    button.addEventListener('click', () => show(id), { signal });
    buttons.set(id, button);
    options.append(button);
  }

  purchase.addEventListener(
    'click',
    async () => {
      if (!profile || fieldset.disabled || purchase.disabled || purchase.hidden)
        return;
      const eventId = createEventId('garage');
      const state = profile.garage[current];
      if (tab !== 'shop' && !state) return;
      const command: Purchase =
        tab === 'tuning' && state
          ? {
              kind: 'upgrade',
              vehicleId: current,
              eventId,
              category,
              level: state.levels[category] + 1,
            }
          : { kind: 'buy', vehicleId: current, eventId };
      fieldset.disabled = true;
      status.textContent = 'Сохранение…';
      try {
        const result = await submit(command);
        if (signal.aborted) return;
        if (typeof result === 'string') status.textContent = result;
        else {
          profile = result;
          render(
            command.kind === 'buy'
              ? 'Машина куплена.'
              : `${upgrades[category]}: установлен уровень ${command.level}.`
          );
        }
      } catch {
        if (!signal.aborted)
          status.textContent =
            'Не удалось сохранить изменения. Попробуйте ещё раз.';
      } finally {
        if (!signal.aborted) fieldset.disabled = false;
      }
    },
    { signal }
  );
  dialog.addEventListener(
    'cancel',
    (event) => {
      if (fieldset.disabled) event.preventDefault();
    },
    { signal }
  );
  async function loadPreview() {
    message.textContent = 'Загрузка модели…';
    try {
      const { createPreview } = await import('../game/rendering/preview.ts');
      if (!dialog.open || signal.aborted) return;
      preview = createPreview(canvas, 'garage');
      preview.show(current);
      message.textContent = '';
    } catch (error) {
      if (signal.aborted) return;
      console.error(error);
      message.textContent = 'Предпросмотр недоступен';
    }
  }
  dialog.addEventListener(
    'close',
    () => {
      events.abort();
      preview?.dispose();
      if (dialog.returnValue === 'select' && owned(current)) onSelect(current);
    },
    { once: true }
  );
  fieldset.disabled = false;
  dialog.returnValue = '';
  render();
  dialog.showModal();
  buttons.get(current)?.focus({ preventScroll: true });
  dialog.scrollTop = 0;
  void loadPreview();
}
