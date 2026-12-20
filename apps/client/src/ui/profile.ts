import { defaultVehicleId, settings } from '@game/content';
import {
  recordKey,
  setupKey,
  type PlayerProfile,
  type Settlement,
} from '@game/core';
import type { ProfileMessage } from '@game/protocol';
import { loadLocalProfile } from '../profiles/local.ts';
import { formatTime } from './hud/race-hud.ts';

type ProfileView =
  | {
      status: 'ready';
      profile: Pick<PlayerProfile, 'credits' | 'records'>;
      vehicleId: string;
      setup?: string;
    }
  | { status: 'loading' | 'unavailable' | 'offline' };

type SaveIssue = 'saving' | 'unavailable' | 'conflict';
type RewardView =
  | {
      status: 'saved';
      balance: number;
      delta: number;
      newRecord: boolean;
      nightBonus: number;
    }
  | { status: SaveIssue | 'offline' };

const profileStatus = {
  loading: 'Загрузка профиля…',
  unavailable: 'Локальный профиль недоступен.',
  offline: 'Игра без прогресса. Результаты не сохраняются.',
};
const rewardStatus = {
  saved: 'Сохранено',
  saving: 'Сохранение результата…',
  unavailable: 'Не удалось сохранить результат.',
  conflict: 'Результат не совпал с уже сохранённым.',
  offline: profileStatus.offline,
};
const credits = new Intl.NumberFormat('ru-RU');
const deltaCredits = new Intl.NumberFormat('ru-RU', {
  signDisplay: 'exceptZero',
});

let localProfile: PlayerProfile | null | undefined;
let localVehicleId: string = defaultVehicleId;
let localLoadVersion = 0;

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing profile element: #${id}`);
  return found;
}

function writeText(target: HTMLElement, value: string): void {
  if (target.textContent !== value) target.textContent = value;
}

function renderProfile(
  id: 'local-profile' | 'network-profile',
  view: ProfileView
): void {
  const panel = element(id);
  const status = element(`${id}-status`);
  const ready = view.status === 'ready';
  const record = ready
    ? view.profile.records[
        recordKey(view.vehicleId, settings.economy.routeId, view.setup)
      ]
    : undefined;

  writeText(
    element(`${id}-balance`),
    ready ? credits.format(view.profile.credits) : '—'
  );
  writeText(
    element(`${id}-record`),
    record === undefined ? '—' : formatTime(record)
  );
  writeText(status, ready ? '' : profileStatus[view.status]);

  status.hidden = ready;
  element(`${id}-metrics`).hidden = !ready;
  panel.dataset.status = view.status;
  panel.hidden = false;
}

function renderLocalProfile(): void {
  if (localProfile) {
    const state = localProfile.garage[localVehicleId];
    renderProfile('local-profile', {
      status: 'ready',
      profile: localProfile,
      vehicleId: localVehicleId,
      setup: state ? setupKey(state.levels) : 'stock',
    });
  } else {
    renderProfile('local-profile', {
      status: localProfile === undefined ? 'loading' : 'unavailable',
    });
  }
}

function renderReward(
  id: 'solo-reward' | 'network-reward',
  view: RewardView
): void {
  const panel = element(id);
  const saved = view.status === 'saved';

  writeText(
    element(`${id}-credits`),
    saved ? deltaCredits.format(view.delta) : '—'
  );
  writeText(
    element(`${id}-balance`),
    saved ? credits.format(view.balance) : '—'
  );
  writeText(
    element(`${id}-status`),
    saved && view.nightBonus > 0
      ? `Сохранено с ночным бонусом ${deltaCredits.format(view.nightBonus)} кр.`
      : rewardStatus[view.status]
  );
  element(`${id}-record`).hidden = !(saved && view.newRecord);
  element(`${id}-metrics`).hidden = !saved;
  panel.dataset.status = view.status;
  panel.hidden = false;
}

export function refreshLocalProfile(): void {
  const version = ++localLoadVersion;
  void loadLocalProfile().then((profile) => {
    if (version !== localLoadVersion) return;
    localProfile = profile;
    renderLocalProfile();
  });
}

export function setProfileVehicle(vehicleId: string): void {
  localVehicleId = vehicleId;
  renderLocalProfile();
}

export function showSoloReward(value: Settlement | SaveIssue): void {
  if (typeof value === 'string') {
    renderReward('solo-reward', { status: value });
  } else {
    const { outcome } = value.receipt;
    renderReward('solo-reward', {
      status: 'saved',
      ...value.receipt,
      nightBonus: outcome.kind === 'race' ? outcome.nightBonus : 0,
    });
    ++localLoadVersion;
    localProfile = value.profile;
    renderLocalProfile();
  }
  element('retry-solo-save').hidden = value !== 'unavailable';
}

export function showNetworkProfile(
  value:
    | ProfileMessage
    | ({ status: 'garage' } & Pick<PlayerProfile, 'records' | 'credits'>),
  vehicleId: string,
  temporary: boolean,
  setup = 'stock'
): void {
  if (
    value.status === 'ready' ||
    value.status === 'saved' ||
    value.status === 'garage'
  ) {
    renderProfile('network-profile', {
      status: 'ready',
      profile: value,
      vehicleId,
      setup,
    });
    if (temporary) {
      const status = element('network-profile-status');
      writeText(status, 'Браузер не сохранил ключ. Доступ до перезагрузки.');
      status.hidden = false;
    }
  } else if (value.status === 'offline') {
    renderProfile('network-profile', { status: 'offline' });
  }
}

export function showNetworkReward(value: ProfileMessage): void {
  if (value.status === 'ready') return;
  if (value.status === 'saved') {
    renderReward('network-reward', {
      status: 'saved',
      balance: value.credits,
      delta: value.delta,
      nightBonus: value.nightBonus,
      newRecord: value.newRecord,
    });
  } else {
    renderReward('network-reward', value);
  }
}

export function resetNetworkProfile(): void {
  for (const id of ['network-profile', 'network-reward']) {
    const panel = element(id);
    panel.hidden = true;
    delete panel.dataset.status;
  }
}
