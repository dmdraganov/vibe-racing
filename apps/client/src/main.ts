import { connect } from './game.ts';
import { openAudio } from './game/audio/driving-audio.ts';
import { bindPreferences } from './ui/preferences.ts';
import { bindGarage } from './ui/garage.ts';
import { refreshLocalProfile, setProfileVehicle } from './ui/profile.ts';
import { validPlayerName } from '@game/protocol';
import { parseDriveScenario } from './dev-drive-scenario.ts';
import './style.css';
import './menus.css';

const status = document.querySelector<HTMLOutputElement>('#lobby-status')!;
const menu = document.querySelector<HTMLElement>('#main-menu')!;
const play = menu.querySelector<HTMLButtonElement>('#play')!;
const timeTrial = menu.querySelector<HTMLButtonElement>('#time-trial')!;
const errorMessage = menu.querySelector<HTMLElement>('#drive-error')!;
const drive = document.querySelector<HTMLElement>('#free-drive')!;
const online = menu.querySelector<HTMLFormElement>('#online-form')!;
const playerName = online.querySelector<HTMLInputElement>('#online-name')!;
const joinCode = online.querySelector<HTMLInputElement>('#join-code')!;
const onlineStatus = online.querySelector<HTMLOutputElement>('#online-status')!;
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
const canvas = menu.querySelector('canvas')!;
let preview:
  | ReturnType<typeof import('./game/rendering/preview.ts').createPreview>
  | undefined;
const selectedVehicle = bindGarage((id) => {
  setProfileVehicle(id);
  preview?.show(id);
});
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

function setBusy(value: boolean) {
  for (const button of buttons) button.disabled = value;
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
  const title = button.querySelector('span')!;
  const label = title.textContent;
  const audio = openAudio();
  errorMessage.hidden = true;
  setBusy(true);
  title.textContent = 'Загрузка…';

  function showMenu() {
    void audio?.close();
    drive.hidden = true;
    menu.hidden = false;
    void updatePreview();
    setBusy(false);
    title.textContent = label;
    button.focus();
  }

  try {
    const { showFreeDrive } = await import('./scenes/free-drive.ts');
    menu.hidden = true;
    void updatePreview();
    drive.hidden = false;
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
    errorMessage.hidden = false;
    showMenu();
  }
}

play.addEventListener('click', () => void enterDrive('practice', play));
timeTrial.addEventListener(
  'click',
  () => void enterDrive('time-trial', timeTrial)
);

online.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter as HTMLButtonElement | null;
  if (!button || button.disabled) return;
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
  setBusy(true);
  errorMessage.hidden = true;
  showOnlineMessage('Подключение к комнате…');
  const audio = openAudio();
  const { connectToRace, raceConnectionError } =
    await import('./network/race.ts');
  let room: Awaited<ReturnType<typeof connectToRace>> | undefined;
  function back(message?: string) {
    void audio?.close();
    drive.hidden = true;
    menu.hidden = false;
    void updatePreview();
    setBusy(false);
    showOnlineMessage(message);
    button?.focus();
  }
  try {
    const vehicleId = selectedVehicle();
    room = await connectToRace(name, vehicleId, code);
    const { showOnlineRace } = await import('./scenes/online-race.ts');
    try {
      localStorage.setItem('afterlight.playerName', name);
    } catch {
      // Storage is optional.
    }
    joinCode.value = room.roomId;
    menu.hidden = true;
    void updatePreview();
    drive.hidden = false;
    await showOnlineRace(drive, room, vehicleId, back, audio);
  } catch (error) {
    if (room?.connection.isOpen) void room.leave();
    back(
      room
        ? 'Не удалось открыть онлайн-заезд. Проверьте поддержку WebGL.'
        : raceConnectionError(error)
    );
  }
});

if (scenario) void enterDrive('practice', play);
