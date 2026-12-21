import {
  content,
  defaultVehicleId,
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
  nearestRepair,
  raceOutcome,
  setupKey,
  stockVehicle,
  tuneVehicle,
  type EventOutcome,
  type RaceResult,
} from '@game/core';
import { drivingAudio } from '../game/audio/driving-audio.ts';
import { preferences, preferencesDialog } from '../ui/preferences.ts';
import { bindDrivingDisplay } from './driving-display.ts';
import { createChaseCamera } from '../game/camera/chase-camera.ts';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import { releaseScene } from '../game/rendering/release-scene.ts';
import { createDrivingScene } from '../game/rendering/driving-scene.ts';
import {
  loadLocalProfile,
  saveLocalGarage,
  saveLocalOutcome,
} from '../profiles/local.ts';
import { createSoloSaves } from './solo-saves.ts';
import { createRaceHud, repairPrompt } from '../ui/hud/race-hud.ts';
import { createMinimap } from '../ui/hud/minimap.ts';
import { refreshLocalProfile, showSoloReward } from '../ui/profile.ts';
import type { DriveScenario } from '../dev-drive-scenario.ts';
import type {} from './drive-observer.ts';

// getRandomValues is also available on LAN served over HTTP.
function soloEventId() {
  return `solo-${crypto.getRandomValues(new Uint32Array(4)).join('-')}`;
}

export async function showFreeDrive(
  screen: HTMLElement,
  mode: 'practice' | 'time-trial',
  selected: VehicleId,
  onExit: () => void,
  audio: AudioContext | undefined,
  scenario?: DriveScenario
) {
  const profile = await loadLocalProfile();
  const vehicleId = profile?.ownedVehicles.includes(selected)
    ? selected
    : defaultVehicleId;
  const { hp, levels } = profile?.garage[vehicleId] ?? stockVehicle();
  let credits = profile?.credits;
  const saves = createSoloSaves(async (command) => {
    const saved = await saveLocalGarage(command);
    if (typeof saved !== 'string') credits = saved.profile.credits;
    return saved;
  });
  const track = content.circuits['bay-circuit'];
  const circuit = buildRoadWorld(content.worlds['afterlight-bay'], track);
  const race = createCircuitRace(
    circuit,
    settings.race,
    settings.physics.tickRate
  );
  const { area } = circuit;
  const vehicle = playableVehicles[vehicleId];
  const tuned = tuneVehicle(vehicle, settings.nitro, levels, settings.economy);
  const canvas = screen.querySelector<HTMLCanvasElement>('#drive-canvas')!;
  const nitro = screen.querySelector<HTMLMeterElement>('#nitro')!;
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
    tuned.physics,
    tuned.nitro,
    content.surfaces[track.surface].grip,
    hp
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
    tuned.physics.topSpeed
  );
  const events = new AbortController();
  const { signal } = events;
  const draw = bindDrivingDisplay(engine, scene, signal, render.playerReady);
  const sound = drivingAudio(audio, signal);
  const { tickRate } = settings.physics;
  const tick = 1 / tickRate;
  const random = import.meta.env.DEV ? window.weatherRandom : undefined;
  const environmentSettings = scenario
    ? { ...settings.environment, initialHour: scenario.hour }
    : settings.environment;
  const fixed = scenario?.mode === 'fixed';
  const weather = createWeatherSchedule(
    environmentSettings,
    tickRate,
    random,
    scenario?.weatherIndex
  );
  if (fixed) weather.to = weather.from;
  let worldTick = 0;
  function readEnvironment() {
    // Storm flashes and thunder still follow the simulation tick.
    const sample = environmentAt(
      worldTick,
      weather,
      environmentSettings,
      tickRate
    );
    if (fixed) sample.hour = environmentSettings.initialHour;
    return sample;
  }
  let environment = readEnvironment();
  let accrued = 0;
  let current = sim.getState();
  let previous = current;
  let paused = false;
  let repairing = false;
  let evacuation: ReturnType<typeof nearestRepair> | undefined;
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
    if (repairing) return;
    if (race.phase === 'free-drive') {
      syncPose(sim.reset());
      return;
    }
    const pose = race.reset();
    if (pose) syncPose(sim.place(pose));
  }, signal);

  function startRace() {
    if (paused || repairing) return;
    const gridPose = race.start(current);
    if (!gridPose) return;
    attempt = { eventId: soloEventId() };
    keyboard.setEnabled(true);
    syncPose(sim.place(gridPose, true));
    canvas.focus();
  }

  function continueDriving(restart = false) {
    attempt = undefined;
    reward = undefined;
    const spawn = race.leave();
    syncPose(sim.place(restart ? spawn : (evacuation ?? spawn)));
    evacuation = undefined;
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
        settings.economy,
        setupKey(levels)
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
    const saved = await saves.afterDamage(() =>
      saveLocalOutcome(pending.outcome)
    );
    pending.status = saved === 'unavailable' ? 'unavailable' : 'done';
    if (typeof saved !== 'string') credits = saved.profile.credits;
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

  async function repair() {
    repairing = true;
    const hp = current.hp;
    hud.notify('Ремонт…');
    const saved = await saves.afterDamage(() =>
      saveLocalGarage({ kind: 'repair', vehicleId, hp, eventId: soloEventId() })
    );
    repairing = false;
    if (signal.aborted) return;
    if (typeof saved === 'string') {
      const errors = {
        insufficient: 'Недостаточно кредитов для ремонта',
        unavailable: 'Ремонт не сохранён. Повторите попытку.',
        conflict: 'Профиль изменился. Вернитесь в меню.',
        invalid: 'Ремонт недоступен. Вернитесь в меню.',
      };
      hud.notify(errors[saved]);
      return;
    }
    credits = saved.profile.credits;
    sim.setHp(100);
    current = sim.getState();
    hud.notify(`Ремонт завершён: ${saved.receipt.delta} кр. (100 HP)`);
  }

  function stationPrompt() {
    if (race.phase === 'free-drive')
      return repairPrompt(circuit, current, credits);
  }

  function interact() {
    if (paused || repairing || race.phase !== 'free-drive') return;
    const prompt = stationPrompt();
    if (!prompt) startRace();
    else if (prompt.enabled) void repair();
  }

  function saveDamage(damage: number) {
    const command = {
      kind: 'damage' as const,
      vehicleId,
      damage,
      eventId: soloEventId(),
    };
    const raceAttempt = attempt;
    void saves.damage(command).then((receipt) => {
      if (signal.aborted) return;
      if (typeof receipt === 'string') {
        hud.notify('Не удалось сохранить повреждения');
      } else if (receipt?.evacuated) {
        const message = `Эвакуация: ${receipt.delta} кр.`;
        if (raceAttempt === attempt && evacuation && results.open) {
          results.querySelector('#results-title')!.textContent =
            `${message} (DNF)`;
        } else hud.notify(message);
      }
    });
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
    if (!paused && !repairing && race.phase !== 'results') {
      accrued += dt;
      while (accrued >= tick) {
        worldTick++;
        if (!fixed) {
          advanceWeather(
            weather,
            worldTick,
            environmentSettings,
            tickRate,
            random
          );
        }
        environment = readEnvironment();
        previous = current;
        const countingDown = race.phase === 'countdown';
        if (!countingDown) {
          current = sim.step(keyboard.input, environment.grip);
          impact = Math.max(impact, sim.impactSpeed);
          if (current.hp < previous.hp) saveDamage(previous.hp - current.hp);
        }
        // The race must see zero HP before evacuation restores the car.
        race.step(previous, current);
        const next = race.getState();
        if (countingDown && next.phase === 'racing' && attempt) {
          attempt.nightAtStart = isNightHour(environment.hour);
        }
        accrued -= tick;
        if (current.hp === 0) {
          const station = nearestRepair(circuit, current);
          if (next.phase === 'results') evacuation = station;
          else hud.notify('Эвакуация');
          sim.setHp(100);
          syncPose(sim.place(station));
        }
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
    hud.update(
      state,
      pose,
      race.canStart(current),
      environment.hour,
      stationPrompt()
    );
    const preview = import.meta.env.DEV ? window.previewLight : undefined;
    render.updateEnvironment(
      preview
        ? { clouds: 0, downpour: 0, storm: 0, lightning: 0, ...preview }
        : environment,
      paused || state.phase === 'results' ? 0 : dt,
      preferences.graphics,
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
      if (evacuation) {
        results.querySelector('#results-title')!.textContent = 'Эвакуация (DNF)';
      }
    }
    if (import.meta.env.DEV && window.skipReplayRender) return;
    draw(performance.now());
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
    releaseScene(scene);
    sim.dispose();
    void saves.finish().then((saved) => {
      refreshLocalProfile();
      onExit();
      if (typeof saved === 'string') {
        const alert = document.querySelector<HTMLElement>('#drive-error')!;
        const original = alert.textContent;
        alert.textContent = 'Не удалось сохранить повреждения машины.';
        alert.hidden = false;
        document.addEventListener(
          'click',
          () => {
            alert.hidden = true;
            alert.textContent = original;
          },
          { once: true }
        );
      }
    });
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
        interact();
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
  startButton.addEventListener('click', interact, { signal });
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
    .addEventListener('click', () => continueDriving(), { signal });
  results.querySelector('#restart-race')!.addEventListener(
    'click',
    () => {
      continueDriving(true);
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
  nitro.max = tuned.nitro.capacity;
  if (!profile) hud.notify('Профиль недоступен, выбрана базовая машина');
  else if (vehicleId !== selected)
    hud.notify(`Машина не куплена: ${vehicle.name}`);
  if (mode === 'time-trial') startRace();
  if (document.hidden || !document.hasFocus()) {
    setPaused(true);
  } else {
    keyboard.setEnabled(true);
    canvas.focus();
  }
  if (import.meta.env.DEV)
    window.observeFreeDrive?.(
      () => sim.getState(),
      () => environment
    );
  engine.runRenderLoop(frame);
}
