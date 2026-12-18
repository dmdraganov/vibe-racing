import type { Circuit, DriveState, RaceResult, RaceState } from '@game/core';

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
  circuit: Circuit,
  vehicle: string
) {
  const find = (id: string) => screen.querySelector<HTMLElement>(`#${id}`)!;
  const hud = find('race-hud');
  const clock = find('world-clock');
  const time = find('race-time');
  const lap = find('race-lap');
  const gates = find('race-gates');
  const penalty = find('race-penalty');
  const guide = find('course-guide');
  const arrow = find('course-arrow');
  const distance = find('course-distance');
  const message = find('race-message');
  const start = find('start-race');
  const results = screen.querySelector<HTMLDialogElement>('#race-results')!;

  function write(element: HTMLElement, content: string) {
    if (element.textContent !== content) element.textContent = content;
  }

  return {
    update(state: RaceState, car: DriveState, ready: boolean, hour: number) {
      write(clock, formatTime(hour * 60).slice(0, 5));
      hud.hidden = state.phase === 'free-drive' || state.phase === 'results';
      guide.hidden = state.phase !== 'racing';
      start.hidden = !ready;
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
        result.status === 'finished' ? 'Финиш' : 'DNF · Время вышло'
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
