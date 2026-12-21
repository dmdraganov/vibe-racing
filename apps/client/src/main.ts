import { openAudio } from './game/audio/driving-audio.ts';
import { bindPreferences } from './ui/preferences.ts';
import { bindLocalGarage } from './scenes/local-garage.ts';
import { refreshLocalProfile, setProfileVehicle } from './ui/profile.ts';
import { parseDriveScenario } from './dev-drive-scenario.ts';
import { required } from './ui/dom.ts';
import { bindCarPreview } from './ui/car-preview.ts';
import type { RaceConnection } from './network/race.ts';
import './style.css';
import './menus.css';

const menu = required(document, '#main-menu');
const play = required(menu, '#play', 'button');
const timeTrial = required(menu, '#time-trial', 'button');
const errorMessage = required(menu, '#drive-error');
const launchError = errorMessage.textContent;
const drive = required(document, '#free-drive');
const transition = required(document, '#drive-transition');
const transitionMode = required(transition, '#transition-mode');
const transitionStatus = required(transition, '#transition-status');
const online = required(menu, '#online-form', 'form');
const playerName = required(online, '#online-name', 'input');
const joinCode = required(online, '#join-code', 'input');
const onlineStatus = required(online, '#online-status', 'output');
const buttons = menu.querySelectorAll<HTMLButtonElement>('button');
const params = import.meta.env.DEV
  ? new URLSearchParams(location.search)
  : undefined;
const requestedScenario = params?.has('drive-time')
  ? parseDriveScenario(
      params.get('drive-time'),
      params.get('drive-weather'),
      params.get('drive-mode') === 'dynamic'
    )
  : undefined;
const scenario =
  typeof requestedScenario === 'object' ? requestedScenario : undefined;
if (typeof requestedScenario === 'string') console.warn(requestedScenario);
bindPreferences();
const preview = bindCarPreview(required(menu, '#menu-car'), 'studio');
let launching = false;
let launchId = 0;
const selectedVehicle = bindLocalGarage(
  setProfileVehicle,
  () => (launching ? undefined : launchId),
  () => preview.stop(),
  () => {
    if (!launching) preview.show(selectedVehicle());
  }
);
if (!scenario) preview.show(selectedVehicle());
setProfileVehicle(selectedVehicle());
refreshLocalProfile();

try {
  playerName.value = localStorage.getItem('afterlight.playerName') ?? '';
} catch {
  // The form still works when browser storage is disabled.
}

const loadSolo = () => import('./scenes/free-drive.ts');
const loadOnline = () => import('./scenes/online-race.ts');
let soloWarmed = false;
function warmSolo() {
  const connection = Reflect.get(navigator, 'connection');
  if (
    launching ||
    soloWarmed ||
    (connection &&
      (connection.saveData || /2g/.test(connection.effectiveType))) ||
    (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency < 4)
  )
    return;
  soloWarmed = true;
  const probe = document.createElement('link');
  probe.rel = 'prefetch';
  probe.href = '/assets/textures/bay.env';
  document.head.append(probe);
  void import('./scenes/driving-session.ts')
    .then(({ warmDriving }) => warmDriving())
    .catch(() => {
      soloWarmed = false;
    });
}
for (const button of [play, timeTrial]) {
  button.addEventListener('pointerenter', warmSolo);
  button.addEventListener('focus', warmSolo);
}

async function beginLaunch(
  button: HTMLButtonElement,
  mode: string,
  status: string
) {
  const id = ++launchId;
  launching = true;
  const audio = openAudio();
  errorMessage.hidden = true;
  for (const control of buttons) control.disabled = true;
  menu.inert = true;
  transitionMode.textContent = mode;
  transitionStatus.textContent = status;
  transition.hidden = false;
  // Give the browser a paint before tearing down WebGL and building the race.
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  preview.stop();

  function stageDrive() {
    drive.dataset.loading = '';
    drive.inert = true;
    drive.hidden = false;
  }
  function showDrive() {
    transition.hidden = true;
    menu.hidden = true;
    delete drive.dataset.loading;
    drive.inert = false;
  }
  function back() {
    transition.hidden = true;
    void audio?.close();
    drive.hidden = true;
    delete drive.dataset.loading;
    drive.inert = false;
    menu.hidden = false;
    menu.inert = false;
    preview.show(selectedVehicle());
    for (const control of buttons) control.disabled = false;
    launching = false;
    button.focus();
  }
  function report(message: string) {
    if (launching || launchId !== id) return;
    errorMessage.textContent = message;
    errorMessage.hidden = false;
  }
  return { audio, stageDrive, showDrive, back, report };
}

function showOnlineMessage(message = '') {
  onlineStatus.value = message;
  onlineStatus.hidden = !message;
}

async function enterDrive(
  mode: 'practice' | 'time-trial',
  button: HTMLButtonElement
) {
  const { audio, stageDrive, showDrive, back, report } = await beginLaunch(
    button,
    mode === 'practice' ? 'Свободная езда' : 'Заезд на время',
    mode === 'practice'
      ? 'Afterlight Bay · Подготовка трассы'
      : 'Bay Circuit · Подготовка трассы'
  );

  function showMenu(message?: string) {
    back();
    if (message) report(message);
  }

  try {
    const { showFreeDrive } = await loadSolo();
    stageDrive();
    await showFreeDrive(
      drive,
      mode,
      selectedVehicle(),
      showMenu,
      audio,
      showDrive,
      report,
      scenario
    );
  } catch (error) {
    console.error(error);
    showMenu(launchError);
  }
}

play.addEventListener('click', () => void enterDrive('practice', play));
timeTrial.addEventListener(
  'click',
  () => void enterDrive('time-trial', timeTrial)
);

online.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  const name = playerName.value.trim();
  const code = button.id === 'join-room' ? joinCode.value.trim() : undefined;
  if (code !== undefined && !/^[\w-]{1,32}$/.test(code)) {
    showOnlineMessage('Введите код комнаты.');
    joinCode.focus();
    return;
  }
  const { audio, stageDrive, showDrive, back } = await beginLaunch(
    button,
    'Онлайн-заезд',
    'Подключение к комнате…'
  );
  showOnlineMessage('Подключение к комнате…');
  let room: RaceConnection | undefined;
  function leave(message?: string) {
    back();
    showOnlineMessage(message);
  }
  try {
    const { connectToRace, raceConnectionError, validPlayerName } =
      await import('./network/race.ts');
    if (!validPlayerName(name)) {
      leave('Введите имя длиной от 1 до 16 символов.');
      playerName.focus();
      return;
    }
    const sceneModule = loadOnline().catch((error: unknown) => ({ error }));
    const vehicleId = selectedVehicle();
    try {
      room = await connectToRace(name, vehicleId, code);
    } catch (error) {
      leave(raceConnectionError(error));
      return;
    }
    transitionStatus.textContent = 'Bay Circuit · Подготовка трассы';
    const scene = await sceneModule;
    if ('error' in scene) throw scene.error;
    try {
      localStorage.setItem('afterlight.playerName', name);
    } catch {
      // Storage is optional.
    }
    joinCode.value = room.roomId;
    stageDrive();
    await scene.showOnlineRace(
      drive,
      room,
      vehicleId,
      leave,
      audio,
      showDrive,
      () => {
        transitionStatus.textContent = 'Подготовка автомобиля…';
        transition.hidden = false;
        stageDrive();
      }
    );
  } catch {
    leave(
      room
        ? 'Не удалось открыть онлайн-заезд. Проверьте поддержку WebGL.'
        : 'Не удалось загрузить сетевой модуль. Повторите попытку.'
    );
    if (room?.connection.isOpen) void room.leave();
  }
});

if (scenario) void enterDrive('practice', play);
