import { connect } from './game.ts';
import { openAudio } from './game/audio/driving-audio.ts';
import { bindPreferences } from './ui/preferences.ts';
import { bindLocalGarage } from './scenes/local-garage.ts';
import { refreshLocalProfile, setProfileVehicle } from './ui/profile.ts';
import { validPlayerName } from '@game/protocol';
import { parseDriveScenario } from './dev-drive-scenario.ts';
import { required } from './ui/dom.ts';
import type { RaceConnection } from './network/race.ts';
import './style.css';
import './menus.css';

const status = required(document, '#lobby-status', 'output');
const menu = required(document, '#main-menu');
const play = required(menu, '#play', 'button');
const timeTrial = required(menu, '#time-trial', 'button');
const errorMessage = required(menu, '#drive-error');
const launchError = errorMessage.textContent;
const drive = required(document, '#free-drive');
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
const canvas = required(menu, 'canvas', 'canvas');
let preview:
  | ReturnType<typeof import('./game/rendering/preview.ts').createPreview>
  | undefined;
let launching = false;
const selectedVehicle = bindLocalGarage(
  (id) => {
    setProfileVehicle(id);
    preview?.show(id);
  },
  () => !launching
);
async function updatePreview() {
  if (menu.hidden) {
    preview?.dispose();
    preview = undefined;
    return;
  }
  try {
    const { createPreview } = await import('./game/rendering/preview.ts');
    if (menu.hidden || preview) return;
    canvas.hidden = false;
    preview = createPreview(canvas);
    preview.show(selectedVehicle());
  } catch (error) {
    // Keep navigation and settings available without WebGL.
    console.warn('Предпросмотр автомобиля недоступен', error);
    canvas.hidden = true;
  }
}
if (!scenario) void updatePreview();
setProfileVehicle(selectedVehicle());
refreshLocalProfile();

try {
  playerName.value = localStorage.getItem('afterlight.playerName') ?? '';
} catch {
  // The form still works when browser storage is disabled.
}

function beginLaunch(button: HTMLButtonElement) {
  launching = true;
  const audio = openAudio();
  errorMessage.hidden = true;
  for (const control of buttons) control.disabled = true;
  function showDrive() {
    menu.hidden = true;
    void updatePreview();
    drive.hidden = false;
  }
  function back() {
    void audio?.close();
    drive.hidden = true;
    menu.hidden = false;
    void updatePreview();
    for (const control of buttons) control.disabled = false;
    launching = false;
    button.focus();
  }
  return { audio, showDrive, back };
}

function showOnlineMessage(message = '') {
  onlineStatus.value = message;
  onlineStatus.hidden = !message;
}

if (scenario) {
  status.value = 'Одиночный тест времени и погоды';
} else {
  connect(status).catch((error) => {
    console.error(error);
    status.value = 'Лобби недоступно. Обновите страницу.';
  });
}

async function enterDrive(
  mode: 'practice' | 'time-trial',
  button: HTMLButtonElement
) {
  const title = required(button, 'span');
  const label = title.textContent;
  const { audio, showDrive, back } = beginLaunch(button);
  title.textContent = 'Загрузка…';

  function showMenu(message?: string) {
    back();
    title.textContent = label;
    if (message) {
      errorMessage.textContent = message;
      errorMessage.hidden = false;
    }
  }

  try {
    const { showFreeDrive } = await import('./scenes/free-drive.ts');
    showDrive();
    await showFreeDrive(
      drive,
      mode,
      selectedVehicle(),
      showMenu,
      audio,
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
  if (!validPlayerName(name)) {
    showOnlineMessage('Введите имя длиной от 1 до 16 символов.');
    playerName.focus();
    return;
  }
  if (code !== undefined && !/^[\w-]{1,32}$/.test(code)) {
    showOnlineMessage('Введите код комнаты.');
    joinCode.focus();
    return;
  }
  const { audio, showDrive, back } = beginLaunch(button);
  showOnlineMessage('Подключение к комнате…');
  let room: RaceConnection | undefined;
  function leave(message?: string) {
    back();
    showOnlineMessage(message);
  }
  try {
    const { connectToRace, raceConnectionError } =
      await import('./network/race.ts');
    const vehicleId = selectedVehicle();
    try {
      room = await connectToRace(name, vehicleId, code);
    } catch (error) {
      leave(raceConnectionError(error));
      return;
    }
    const { showOnlineRace } = await import('./scenes/online-race.ts');
    try {
      localStorage.setItem('afterlight.playerName', name);
    } catch {
      // Storage is optional.
    }
    joinCode.value = room.roomId;
    showDrive();
    await showOnlineRace(drive, room, vehicleId, leave, audio);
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
