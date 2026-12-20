import { settings } from '@game/content';
import {
  repairLocation,
  type DriveState,
  type RaceResult,
  type RaceState,
  type RoadWorld,
} from '@game/core';

const dialLimit = 320;
const sweep = 270;
const repairSpeedKmh = settings.economy.repairSpeedKmh;

export function repairPrompt(
  world: RoadWorld,
  car: DriveState,
  credits: number | undefined
) {
  const location = repairLocation(world, car);
  if (!location) return;
  if (car.hp >= 100)
    return { enabled: false, text: 'Машина исправна' };
  if (location === 'bay')
    return {
      enabled: false,
      text: 'Для ремонта вернитесь в жёлтую рамку перед боксом',
    };
  if (location === 'apron')
    return { enabled: false, text: 'Остановитесь в жёлтой рамке' };
  const cost = Math.ceil((100 - car.hp) * settings.economy.repairPerHp);
  const price = `Ремонт за ${cost} кр.`;
  if (Math.abs(car.speed) > repairSpeedKmh / 3.6)
    return {
      enabled: false,
      text: `${price} Снизьте скорость до ${repairSpeedKmh} км/ч`,
    };
  if (credits === undefined)
    return { enabled: false, text: `${price} Нет данных профиля` };
  if (credits < cost)
    return {
      enabled: false,
      text: `${price} Не хватает ${cost - credits} кр.`,
    };
  return { enabled: true, text: price };
}

function buildDial(group: Element) {
  const svg = 'http://www.w3.org/2000/svg';
  group.replaceChildren();
  for (let value = 0; value <= dialLimit; value += 10) {
    const angle = sweep * (value / dialLimit - 0.5);
    const major = value % 40 === 0;
    const tick = document.createElementNS(svg, 'path');
    tick.setAttribute('d', major ? 'M120 23v10' : 'M120 23v5');
    tick.setAttribute('transform', `rotate(${angle} 120 120)`);
    tick.setAttribute('stroke-width', major ? '3' : '1.5');
    tick.setAttribute('stroke', value >= 260 ? '#ff866c' : '#fff3e6');
    group.append(tick);
    if (!major) continue;
    const label = document.createElementNS(svg, 'text');
    const radians = (angle * Math.PI) / 180;
    label.setAttribute('x', String(120 + 75 * Math.sin(radians)));
    label.setAttribute('y', String(124 - 75 * Math.cos(radians)));
    label.textContent = String(value);
    group.append(label);
  }
}

export function formatTime(seconds: number) {
  const ms = Math.round(seconds * 1000);
  const minutes = Math.floor(ms / 60_000)
    .toString()
    .padStart(2, '0');
  const remainder = Math.floor((ms % 60_000) / 1000)
    .toString()
    .padStart(2, '0');
  return `${minutes}:${remainder}.${String(ms % 1000).padStart(3, '0')}`;
}

export function createRaceHud(
  screen: HTMLElement,
  circuit: RoadWorld,
  vehicle: string
) {
  const find = (id: string) => screen.querySelector<HTMLElement>(`#${id}`)!;
  const hud = find('race-hud');
  find('drive-car').textContent = vehicle;
  const clock = find('world-clock');
  const time = find('race-time');
  const lap = find('race-lap');
  const gates = find('race-gates');
  const penalty = find('race-penalty');
  const guide = find('course-guide');
  const arrow = find('course-arrow');
  const distance = find('course-distance');
  const message = find('race-message');
  const start = screen.querySelector<HTMLButtonElement>('#start-race')!;
  const key = start.querySelector('kbd')!;
  const action = find('drive-action');
  const health = find('drive-hp');
  let notice = '';
  let noticeUntil = 0;
  const speed = find('drive-speed');
  const controls = find('drive-controls');
  const needle = screen.querySelector('#speed-needle')!;
  const arc = screen.querySelector('#speed-arc')!;
  const boost = screen.querySelector('#boost-arc')!;
  buildDial(screen.querySelector('#dial-ticks')!);
  let lastSpeed: number | undefined;
  let lastNitro = -1;
  const nitro = screen.querySelector<HTMLMeterElement>('#nitro')!;
  const percent = find('nitro-percent');
  const results = screen.querySelector<HTMLDialogElement>('#race-results')!;

  function write(element: HTMLElement, content: string) {
    if (element.textContent !== content) element.textContent = content;
  }

  return {
    setVehicle(name: string) {
      vehicle = name;
      write(find('drive-car'), name);
    },
    notify(text: string) {
      notice = text;
      noticeUntil = performance.now() + 3000;
    },
    update(
      state: RaceState,
      car: DriveState,
      ready: boolean,
      hour: number,
      repair: ReturnType<typeof repairPrompt>
    ) {
      const kmh = Math.round(car.speed * 3.6);
      if (lastSpeed !== kmh) {
        lastSpeed = kmh;
        write(speed, String(kmh));
        const ratio = Math.min(1, Math.abs(kmh) / dialLimit);
        needle.setAttribute(
          'transform',
          `rotate(${sweep * (ratio - 0.5)} 120 120)`
        );
        arc.setAttribute('stroke-dashoffset', String(100 * (1 - ratio)));
      }
      controls.hidden =
        state.phase !== 'free-drive' ||
        Math.abs(car.speed) > repairSpeedKmh / 3.6;
      if (nitro.value !== car.nitro) nitro.value = car.nitro;
      nitro.classList.toggle('active', car.nitroActive);
      const charge = Math.round((100 * nitro.value) / nitro.max);
      if (lastNitro !== charge) {
        lastNitro = charge;
        write(percent, `${charge}%`);
        boost.setAttribute('stroke-dashoffset', String(100 - charge));
      }
      write(clock, formatTime(hour * 60).slice(0, 5));
      hud.hidden = state.phase === 'free-drive' || state.phase === 'results';
      penalty.parentElement!.hidden =
        state.phase !== 'racing' || !state.penaltySeconds;
      guide.hidden = state.phase !== 'racing';
      write(health, String(car.hp));
      health.classList.toggle('damaged', car.hp < 100);
      start.hidden = state.phase !== 'free-drive' || (!repair && !ready);
      start.disabled = key.hidden = repair?.enabled === false;
      write(action, repair?.text ?? 'Начать заезд');
      let announcement = '';
      if (state.phase === 'countdown') {
        write(time, formatTime(0));
        write(lap, `1/${circuit.laps}`);
        write(gates, `0/${circuit.gates.length}`);
        write(penalty, '+0.000 с');
        announcement = String(Math.ceil(state.secondsRemaining));
      } else if (state.phase === 'racing') {
        write(time, formatTime(state.elapsedSeconds));
        write(lap, `${state.lap}/${circuit.laps}`);
        write(gates, `${state.passedGates}/${circuit.gates.length}`);
        write(penalty, `+${state.penaltySeconds.toFixed(3)} с`);
        const [x, , z] = state.nextGate.position;
        const dx = x - car.x;
        const dz = z - car.z;
        arrow.style.transform = `rotate(${Math.atan2(dx, dz) - car.yaw}rad)`;
        write(distance, `${Math.round(Math.hypot(dx, dz))} м`);
        if (state.wrongWay) announcement = 'Неверное направление';
        else if (state.elapsedSeconds < 0.8) announcement = 'Старт!';
      }
      const showNotice = !announcement && performance.now() < noticeUntil;
      message.classList.toggle('notice', showNotice);
      if (showNotice) announcement = notice;
      write(message, announcement);
      message.hidden = !announcement;
      message.classList.toggle(
        'wrong-way',
        announcement === 'Неверное направление'
      );
    },
    showResults(result: RaceResult) {
      const { completedLaps, elapsedSeconds, penaltySeconds, totalSeconds } =
        result;
      write(
        find('results-title'),
        result.status === 'finished' ? 'Финиш' : 'DNF (время вышло)'
      );
      write(find('results-car'), vehicle);
      write(find('results-laps'), `${completedLaps}/${circuit.laps}`);
      write(find('results-time'), formatTime(elapsedSeconds));
      write(find('results-penalty'), `+${formatTime(penaltySeconds)}`);
      write(
        find('results-total'),
        totalSeconds === null ? '—' : formatTime(totalSeconds)
      );
      results.showModal();
    },
  };
}
