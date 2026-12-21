import {
  defaultRace,
  defaultVehicleId,
  playableVehicles,
  settings,
  type RoadPose,
  type VehicleId,
} from '@game/content';
import {
  createCircuitRace,
  damageStep,
  isNightHour,
  raceOutcome,
  repairDecision,
  setupKey,
  stockVehicle,
  tuneVehicle,
  type EventOutcome,
  type RaceResult,
} from '@game/core';
import { eventId } from '../event-id.ts';
import { required } from '../ui/dom.ts';
import { preferences } from '../ui/preferences.ts';
import {
  bindDrivingActions,
  drivingSession,
  drivingWorld,
  prepareDrive,
} from './driving-session.ts';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import { loadLocalProfile, saveLocalGarage } from '../profiles/local.ts';
import { soloSaves as saves } from './solo-saves.ts';
import { soloEnvironment } from './solo-environment.ts';
import { repairPrompt } from '../ui/hud/race-hud.ts';
import { refreshLocalProfile, showSoloReward } from '../ui/profile.ts';
import type { DriveScenario } from '../dev-drive-scenario.ts';
import type {} from './drive-observer.ts';

export async function showFreeDrive(
  screen: HTMLElement,
  mode: 'practice' | 'time-trial',
  selected: VehicleId,
  onExit: (message?: string) => void,
  audio: AudioContext | undefined,
  onReady: () => void,
  onSaveIssue: (message: string) => void,
  scenario?: DriveScenario
) {
  const unsaved = await saves.finish();
  const profile = await loadLocalProfile();
  const vehicleId = profile?.ownedVehicles.includes(selected)
    ? selected
    : defaultVehicleId;
  const { hp, levels } = profile?.garage[vehicleId] ?? stockVehicle();
  let credits = profile?.credits;
  const circuit = drivingWorld();
  const race = createCircuitRace(
    circuit,
    settings.race,
    settings.physics.tickRate
  );
  const vehicle = playableVehicles[vehicleId];
  const tuned = tuneVehicle(vehicle, settings.nitro, levels, settings.economy);
  const results = required(screen, '#race-results', 'dialog');
  const abandonButton = required(screen, '#abandon-race', 'button');
  const sim = await prepareDrive(circuit, tuned, hp);
  const session = drivingSession(
    screen,
    circuit,
    vehicleId,
    sim,
    audio,
    (message) => {
      session.dispose();
      onExit(message);
    }
  );
  const {
    canvas,
    nitro,
    menu: pauseMenu,
    hud,
    render,
    engine,
    map,
    camera,
    signal,
    draw,
    sound,
  } = session;
  const { car } = render;
  camera.setTopSpeed(tuned.physics.topSpeed);
  if (mode === 'time-trial')
    canvas.setAttribute('aria-label', defaultRace.track.name);
  const { tickRate } = settings.physics;
  const tick = 1 / tickRate;
  const clock = soloEnvironment(
    scenario,
    import.meta.env.DEV ? window.weatherRandom : undefined
  );
  let environment = clock.current();
  let accrued = 0;
  let current = sim.getState();
  let previous = current;
  let paused = false;
  let presented = false;
  let repairing = false;
  let evacuation: RoadPose | undefined;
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
    attempt = { eventId: eventId('solo') };
    syncPose(sim.place(gridPose, true));
    if (presented) {
      keyboard.setEnabled(true);
      canvas.focus();
    }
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
        {
          event: defaultRace,
          eventId: attempt.eventId,
          vehicleId,
          nightAtStart: attempt.nightAtStart,
          setup: setupKey(levels),
        },
        result,
        { format: 'time-trial' },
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
    const saved = await saves.outcome(pending.outcome);
    pending.status = saved === 'unavailable' ? 'unavailable' : 'done';
    if (typeof saved !== 'string') credits = saved.profile.credits;
    if (!signal.aborted && reward === pending) {
      showSoloReward(saved);
    } else if (typeof saved !== 'string') refreshLocalProfile();
    else if (!signal.aborted)
      hud.notify('Результат не сохранён. Проверьте профиль.');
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
    const saved = await saves.afterPending(() =>
      saveLocalGarage({
        kind: 'repair',
        vehicleId,
        hp,
        eventId: eventId('solo'),
      })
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
    sim.setHp(saved.profile.garage[vehicleId]!.hp);
    current = sim.getState();
    hud.notify(`Ремонт завершён: ${saved.receipt.delta} кр. (100 HP)`);
  }

  function stationPrompt() {
    if (race.phase === 'free-drive')
      return repairPrompt(
        repairDecision(circuit, current, credits, settings.economy),
        credits
      );
  }

  function interact() {
    if (paused || repairing || race.phase !== 'free-drive') return;
    const decision = repairDecision(
      circuit,
      current,
      credits,
      settings.economy
    );
    if (decision.allowed) void repair();
    else if (decision.reason === 'outside') startRace();
  }

  function saveDamage(damage: number) {
    const command = {
      kind: 'damage' as const,
      vehicleId,
      damage,
      eventId: eventId('solo'),
    };
    const raceAttempt = attempt;
    void saves.damage(command).then((saved) => {
      if (signal.aborted) return;
      if (typeof saved === 'string') {
        hud.notify('Не удалось сохранить повреждения');
        return;
      }
      credits = saved.profile.credits;
      const { receipt } = saved;
      if (receipt.evacuated) {
        const message = `Эвакуация: ${receipt.delta} кр.`;
        if (raceAttempt === attempt && evacuation && results.open) {
          required(results, '#results-title').textContent = `${message} (DNF)`;
        } else hud.notify(message);
      }
    });
  }

  function setPaused(value: boolean) {
    if (!presented || paused === value || race.phase === 'results') return;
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
    if (presented && !paused && !repairing && race.phase !== 'results') {
      accrued += dt;
      while (accrued >= tick) {
        environment = clock.step();
        previous = current;
        const countingDown = race.phase === 'countdown';
        if (!countingDown) {
          current = sim.step(keyboard.input, environment.grip);
          impact = Math.max(impact, sim.impactSpeed);
          if (sim.contact)
            render.sparks.emit(sim.contact, current.y, preferences.graphics);
        }
        // The race must see zero HP before evacuation restores the car.
        race.step(previous, current);
        const next = race.getState();
        if (countingDown && next.phase === 'racing' && attempt) {
          attempt.nightAtStart = isNightHour(environment.hour);
        }
        accrued -= tick;
        const hit = damageStep(circuit, previous, current);
        if (hit.damage) saveDamage(hit.damage);
        if (hit.evacuation) {
          if (next.phase === 'results') evacuation = hit.evacuation.pose;
          else hud.notify('Эвакуация');
          sim.setHp(hit.evacuation.hp);
          syncPose(sim.place(hit.evacuation.pose));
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
      preferences,
      [pose],
      preview?.particles
    );
    render.sparks.update(
      paused || state.phase === 'results' ? 0 : dt,
      preview?.particles
    );
    if (presented)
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
        required(results, '#results-title').textContent = 'Эвакуация (DNF)';
      }
    }
    if (presented && import.meta.env.DEV && window.skipReplayRender) return;
    if (!draw(performance.now(), presented) || presented) return;
    if (mode === 'time-trial' && race.phase === 'free-drive') {
      // Prepare the grid only after the actual car rendered. Reveal the
      // next frame at the grid before advancing any countdown ticks.
      startRace();
      return;
    }
    presented = true;
    onReady();
    if (document.hidden || !document.hasFocus()) setPaused(true);
    else {
      keyboard.setEnabled(true);
      canvas.focus();
    }
  }

  function exit() {
    race.markDnf();
    const state = race.getState();
    if (state.phase === 'results') recordResult(state.result);
    session.dispose();
    results.close();
    onExit();
    void saves.finish().then((saved) => {
      refreshLocalProfile();
      if (saved === 'unavailable') {
        onSaveIssue(
          'Не удалось сохранить прогресс. Повторим при следующем запуске одиночной игры в этой вкладке.'
        );
      } else if (saved) {
        onSaveIssue('Данные профиля изменились. Проверьте результат.');
      }
    });
  }

  bindDrivingActions(screen, pauseMenu, results, signal, {
    menu: setPaused,
    interact: () => {
      if (presented) interact();
    },
    abandon: abandonRace,
    resume: continueDriving,
    exit,
  });
  window.addEventListener('blur', () => setPaused(true), { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) setPaused(true);
    },
    { signal }
  );
  required(results, '#continue-drive').addEventListener(
    'click',
    () => continueDriving(),
    { signal }
  );
  required(results, '#restart-race').addEventListener(
    'click',
    () => {
      continueDriving(true);
      startRace();
    },
    { signal }
  );
  required(results, '#exit-results').addEventListener('click', exit, {
    signal,
  });
  required(results, '#retry-solo-save').addEventListener(
    'click',
    () => void saveReward(),
    { signal }
  );
  nitro.max = tuned.nitro.capacity;
  if (unsaved) hud.notify('Не удалось сохранить предыдущий прогресс');
  else if (!profile) hud.notify('Профиль недоступен, выбрана базовая машина');
  else if (vehicleId !== selected)
    hud.notify(`Машина не куплена: ${vehicle.name}`);
  if (import.meta.env.DEV)
    window.observeFreeDrive?.(
      () => sim.getState(),
      () => environment
    );
  engine.runRenderLoop(frame);
}
