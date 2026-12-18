import { content, settings } from '@game/content';
import { buildRoadWorld, createCircuitRace, createFreeDrive } from '@game/core';
import { createChaseCamera } from '../game/camera/chase-camera.ts';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import { createDrivingScene } from '../game/rendering/driving-scene.ts';
import { createRaceHud } from '../ui/hud/race-hud.ts';
import { createMinimap } from '../ui/hud/minimap.ts';
import type {} from './drive-observer.ts';

export async function showFreeDrive(
  screen: HTMLElement,
  mode: 'practice' | 'time-trial',
  onExit: () => void
) {
  const track = content.circuits['bay-circuit'];
  const circuit = buildRoadWorld(content.worlds['afterlight-bay'], track);
  const race = createCircuitRace(
    circuit,
    settings.race,
    settings.physics.tickRate
  );
  const { area } = circuit;
  const vehicle = content.vehicles.mx5;
  const canvas = screen.querySelector<HTMLCanvasElement>('#drive-canvas')!;
  const speed = screen.querySelector<HTMLElement>('#drive-speed')!;
  const nitro = screen.querySelector('meter')!;
  const pauseMenu = screen.querySelector<HTMLDialogElement>('#pause-menu')!;
  const results = screen.querySelector<HTMLDialogElement>('#race-results')!;
  const pauseButton = screen.querySelector<HTMLButtonElement>('#pause-drive')!;
  const startButton = screen.querySelector<HTMLButtonElement>('#start-race')!;
  const abandonButton =
    screen.querySelector<HTMLButtonElement>('#abandon-race')!;
  screen.querySelector('#drive-location')!.textContent = area.name;
  canvas.setAttribute(
    'aria-label',
    mode === 'time-trial' ? track.name : area.name
  );
  const hud = createRaceHud(screen, circuit, vehicle.name);
  const sim = await createFreeDrive(
    settings.physics,
    area,
    vehicle.physics,
    settings.nitro,
    content.surfaces[track.surface].grip
  );
  const render = (() => {
    try {
      return createDrivingScene(canvas, circuit, vehicle.physics);
    } catch (error) {
      sim.dispose();
      throw error;
    }
  })();
  const { engine, scene, car } = render;
  const map = createMinimap(
    screen.querySelector<HTMLCanvasElement>('#minimap')!,
    circuit
  );
  const camera = createChaseCamera(
    scene,
    sim.castBarrierRay,
    vehicle.physics.topSpeed
  );
  const events = new AbortController();
  const { signal } = events;
  const tick = 1 / settings.physics.tickRate;
  let accrued = 0;
  let current = sim.getState();
  let previous = current;
  let paused = false;
  let snap = true;
  function syncPose(state: typeof current) {
    previous = current = state;
    accrued = 0;
    snap = true;
  }

  const keyboard = bindDrivingKeyboard(() => {
    if (race.phase === 'free-drive') {
      syncPose(sim.reset());
      return;
    }
    const pose = race.reset();
    if (pose) syncPose(sim.place(pose));
  }, signal);

  function startRace() {
    if (paused) return;
    const gridPose = race.start(current);
    if (!gridPose) return;
    keyboard.setEnabled(true);
    syncPose(sim.place(gridPose, true));
    canvas.focus();
  }

  function continueDriving() {
    syncPose(sim.place(race.leave()));
    results.close();
    setPaused(false);
    keyboard.setEnabled(true);
    canvas.focus();
  }

  function setPaused(value: boolean) {
    if (paused === value || race.phase === 'results') return;
    paused = value;
    keyboard.setEnabled(!paused);
    if (paused) {
      abandonButton.hidden =
        race.phase !== 'racing' && race.phase !== 'countdown';
      pauseMenu.showModal();
    } else {
      pauseMenu.close();
      canvas.focus();
    }
  }

  function frame() {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    if (!paused && race.phase !== 'results') {
      accrued += dt;
      while (accrued >= tick) {
        previous = current;
        if (race.phase !== 'countdown') current = sim.step(keyboard.input);
        race.step(previous, current);
        accrued -= tick;
        if (race.getState().phase === 'results') {
          accrued = 0;
          break;
        }
      }
    }
    const alpha = accrued / tick;
    const pose = {
      ...current,
      x: previous.x + (current.x - previous.x) * alpha,
      y: previous.y + (current.y - previous.y) * alpha,
      z: previous.z + (current.z - previous.z) * alpha,
      yaw: previous.yaw + (current.yaw - previous.yaw) * alpha,
    };
    updateRoadster(
      car,
      pose,
      keyboard.input.brake || keyboard.input.handbrake,
      keyboard.input.steering
    );
    camera.update(pose, dt, snap);
    map.draw(pose);
    snap = false;

    const kmh = Math.round(current.speed * 3.6).toString();
    if (speed.textContent !== kmh) speed.textContent = kmh;
    nitro.value = current.nitro;
    nitro.classList.toggle('active', current.nitroActive);
    const state = race.getState();
    hud.update(state, pose, race.canStart(current));
    render.showGate(state.phase === 'racing' ? state.nextGate : undefined);
    if (state.phase === 'results' && !results.open) {
      keyboard.setEnabled(false);
      hud.showResults(state.result);
    }
    scene.render();
  }

  const resize = new ResizeObserver(() => engine.resize());
  resize.observe(canvas);

  function exit() {
    events.abort();
    pauseMenu.close();
    results.close();
    for (const id of [
      'race-hud',
      'course-guide',
      'race-message',
      'start-race',
    ]) {
      screen.querySelector<HTMLElement>(`#${id}`)!.hidden = true;
    }
    resize.disconnect();
    map.dispose();
    engine.dispose();
    sim.dispose();
    onExit();
  }

  pauseMenu.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      setPaused(false);
    },
    { signal }
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.code === 'Escape' && !results.open) {
        event.preventDefault();
        if (!event.repeat) setPaused(!paused);
      }
      if (
        event.code === 'KeyE' &&
        !event.repeat &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        startRace();
      }
    },
    { signal }
  );
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) setPaused(true);
    },
    { signal }
  );
  pauseButton.addEventListener('click', () => setPaused(true), { signal });
  pauseMenu
    .querySelector('#resume-drive')!
    .addEventListener('click', () => setPaused(false), { signal });
  pauseMenu
    .querySelector('#exit-drive')!
    .addEventListener('click', exit, { signal });
  abandonButton.addEventListener('click', continueDriving, { signal });
  startButton.addEventListener('click', startRace, { signal });
  results.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      continueDriving();
    },
    { signal }
  );
  results
    .querySelector('#continue-drive')!
    .addEventListener('click', continueDriving, { signal });
  results.querySelector('#restart-race')!.addEventListener(
    'click',
    () => {
      continueDriving();
      startRace();
    },
    { signal }
  );
  results
    .querySelector('#exit-results')!
    .addEventListener('click', exit, { signal });
  nitro.max = settings.nitro.capacity;
  if (mode === 'time-trial') startRace();
  if (document.hidden || !document.hasFocus()) {
    setPaused(true);
  } else {
    keyboard.setEnabled(true);
    canvas.focus();
  }
  if (import.meta.env.DEV) window.observeFreeDrive?.(() => sim.getState());
  engine.runRenderLoop(frame);
}
