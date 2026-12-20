import {
  content,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  buildRoadWorld,
  createCircuitRace,
  createFreeDrive,
  createWeatherSchedule,
  advanceWeather,
  environmentAt,
  isNightHour,
  raceOutcome,
  type EventOutcome,
  type RaceResult,
} from '@game/core';
import { drivingAudio } from '../game/audio/driving-audio.ts';
import {
  applyQuality,
  preferences,
  preferencesDialog,
} from '../ui/preferences.ts';
import { createChaseCamera } from '../game/camera/chase-camera.ts';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import { createDrivingScene } from '../game/rendering/driving-scene.ts';
import { saveLocalOutcome } from '../profiles/local.ts';
import { createRaceHud } from '../ui/hud/race-hud.ts';
import { createMinimap } from '../ui/hud/minimap.ts';
import { refreshLocalProfile, showSoloReward } from '../ui/profile.ts';
import type {} from './drive-observer.ts';

export async function showFreeDrive(
  screen: HTMLElement,
  mode: 'practice' | 'time-trial',
  vehicleId: VehicleId,
  onExit: () => void,
  audio: AudioContext | undefined
) {
  const track = content.circuits['bay-circuit'];
  const circuit = buildRoadWorld(content.worlds['afterlight-bay'], track);
  const race = createCircuitRace(
    circuit,
    settings.race,
    settings.physics.tickRate
  );
  const { area } = circuit;
  const vehicle = playableVehicles[vehicleId];
  const canvas = screen.querySelector<HTMLCanvasElement>('#drive-canvas')!;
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
      return createDrivingScene(canvas, circuit, vehicleId);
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
  applyQuality(engine, signal);
  const sound = drivingAudio(audio, signal);
  const { tickRate } = settings.physics;
  const tick = 1 / tickRate;
  const random = import.meta.env.DEV ? window.weatherRandom : undefined;
  const weather = createWeatherSchedule(settings.environment, tickRate, random);
  let worldTick = 0;
  let environment = environmentAt(
    worldTick,
    weather,
    settings.environment,
    tickRate
  );
  let accrued = 0;
  let current = sim.getState();
  let previous = current;
  let paused = false;
  let snap = true;
  let attempt: { eventId: string; nightAtStart?: boolean } | undefined;
  let reward:
    | {
        outcome: EventOutcome;
        status: 'ready' | 'saving' | 'unavailable' | 'done';
      }
    | undefined;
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
    // getRandomValues is also available on LAN served over HTTP.
    const id = crypto.getRandomValues(new Uint32Array(4)).join('-');
    attempt = { eventId: `solo-${id}` };
    keyboard.setEnabled(true);
    syncPose(sim.place(gridPose, true));
    canvas.focus();
  }

  function continueDriving() {
    attempt = undefined;
    reward = undefined;
    syncPose(sim.place(race.leave()));
    results.close();
    setPaused(false);
    keyboard.setEnabled(true);
    canvas.focus();
  }

  function recordResult(result: RaceResult) {
    if (attempt?.nightAtStart === undefined || reward) return;
    reward = {
      outcome: raceOutcome(
        attempt.eventId,
        vehicleId,
        result,
        attempt.nightAtStart,
        null,
        settings.economy
      ),
      status: 'ready',
    };
    void saveReward();
  }

  async function saveReward() {
    const pending = reward;
    if (!pending || pending.status === 'saving' || pending.status === 'done') {
      return;
    }
    pending.status = 'saving';
    showSoloReward('saving');
    const saved = await saveLocalOutcome(pending.outcome);
    pending.status = saved === 'unavailable' ? 'unavailable' : 'done';
    if (!signal.aborted && reward === pending) {
      showSoloReward(saved);
    } else if (typeof saved !== 'string') refreshLocalProfile();
  }

  function abandonRace() {
    race.markDnf();
    const state = race.getState();
    if (state.phase === 'results') recordResult(state.result);
    continueDriving();
  }

  function setPaused(value: boolean) {
    if (paused === value || race.phase === 'results') return;
    paused = value;
    keyboard.setEnabled(!paused);
    if (paused) {
      sound?.silence();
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
    let impact = 0;
    if (!paused && race.phase !== 'results') {
      accrued += dt;
      while (accrued >= tick) {
        worldTick++;
        advanceWeather(
          weather,
          worldTick,
          settings.environment,
          tickRate,
          random
        );
        environment = environmentAt(
          worldTick,
          weather,
          settings.environment,
          tickRate
        );
        previous = current;
        const countingDown = race.phase === 'countdown';
        if (!countingDown) {
          current = sim.step(keyboard.input, environment.grip);
          impact = Math.max(impact, sim.impactSpeed);
        }
        race.step(previous, current);
        const next = race.getState();
        if (countingDown && next.phase === 'racing' && attempt) {
          attempt.nightAtStart = isNightHour(environment.hour);
        }
        accrued -= tick;
        if (next.phase === 'results') {
          recordResult(next.result);
          accrued = 0;
          break;
        }
      }
    }
    const alpha = accrued / tick;
    const snapshot = sim.snapshot();
    const pose = {
      ...snapshot,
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

    const state = race.getState();
    hud.update(state, pose, race.canStart(current), environment.hour);
    const preview = import.meta.env.DEV ? window.previewLight : undefined;
    render.updateEnvironment(
      preview
        ? { clouds: 0, downpour: 0, storm: 0, lightning: 0, ...preview }
        : environment,
      paused || state.phase === 'results' ? 0 : dt,
      preferences.quality,
      [pose],
      preview?.particles
    );
    sound?.update(
      snapshot,
      keyboard.input.throttle,
      impact,
      environment,
      state,
      state.phase === 'results' ? state.result.status : undefined,
      paused
    );
    render.showGate(state.phase === 'racing' ? state.nextGate : undefined);
    if (state.phase === 'results' && !results.open) {
      keyboard.setEnabled(false);
      hud.showResults(state.result);
    }
    if (import.meta.env.DEV && window.skipReplayRender) return;
    scene.render();
  }

  const resize = new ResizeObserver(() => engine.resize());
  resize.observe(canvas);

  function exit() {
    race.markDnf();
    const state = race.getState();
    if (state.phase === 'results') recordResult(state.result);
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
      if (preferencesDialog.open) return;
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
  abandonButton.addEventListener('click', abandonRace, { signal });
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
  results
    .querySelector('#retry-solo-save')!
    .addEventListener('click', () => void saveReward(), { signal });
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
