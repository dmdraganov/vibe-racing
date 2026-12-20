import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import {
  content,
  isVehicleId,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  buildRoadWorld,
  createFreeDrive,
  environmentAt,
  setupKey,
  tuneVehicle,
  type PlayerProfile,
  type RaceState,
} from '@game/core';
import { drivingAudio } from '../game/audio/driving-audio.ts';
import { preferences, preferencesDialog } from '../ui/preferences.ts';
import { bindDrivingDisplay } from './driving-display.ts';
import {
  raceMessages,
  type ProfileMessage,
  type RaceRoomSnapshot,
} from '@game/protocol';
import { createChaseCamera } from '../game/camera/chase-camera.ts';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import { releaseScene } from '../game/rendering/release-scene.ts';
import { createDrivingScene } from '../game/rendering/driving-scene.ts';
import {
  createPrediction,
  createRemoteInterpolation,
} from '../network/prediction.ts';
import { listenToProfile, type RaceConnection } from '../network/race.ts';
import { connectGarage } from '../network/garage.ts';
import {
  resetNetworkProfile,
  showNetworkProfile,
  showNetworkReward,
} from '../ui/profile.ts';
import { createRaceHud, formatTime, repairPrompt } from '../ui/hud/race-hud.ts';
import { createMinimap } from '../ui/hud/minimap.ts';
import type {} from './drive-observer.ts';

const config = content.circuits['bay-circuit'];
const tickRate = settings.physics.tickRate;

export async function showOnlineRace(
  screen: HTMLElement,
  room: RaceConnection,
  vehicleId: VehicleId,
  onExit: (message?: string) => void,
  audio: AudioContext | undefined
) {
  const circuit = buildRoadWorld(content.worlds['afterlight-bay'], config);
  const vehicle = playableVehicles[vehicleId];
  let drive = await createFreeDrive(
    settings.physics,
    circuit.area,
    vehicle.physics,
    settings.nitro,
    content.surfaces[config.surface].grip
  );
  if (!room.connection.isOpen) {
    drive.dispose();
    onExit('Связь с комнатой потеряна. Войдите заново по коду.');
    return;
  }
  const find = (id: string) => screen.querySelector<HTMLElement>(`#${id}`)!;
  const canvas = screen.querySelector<HTMLCanvasElement>('#drive-canvas')!;
  const localId = room.sessionId;
  const render = (() => {
    try {
      return createDrivingScene(
        canvas,
        circuit,
        vehicleId,
        room.state.players?.get(localId)?.color
      );
    } catch (error) {
      drive.dispose();
      throw error;
    }
  })();
  const { engine, scene } = render;
  let car = render.car;
  const camera = createChaseCamera(
    scene,
    (...args) => drive.castBarrierRay(...args),
    vehicle.physics.topSpeed
  );
  const prediction = createPrediction(drive, (packet) =>
    room.send(raceMessages.input, packet)
  );
  const hud = createRaceHud(screen, circuit, vehicle.name);
  const map = createMinimap(
    screen.querySelector<HTMLCanvasElement>('#minimap')!,
    circuit
  );
  const panel = find('online-room');
  const roomMessage = find('room-message');
  const labels = find('online-nametags');
  const position = find('online-position');
  const place = position.querySelector('b')!;
  const results = screen.querySelector<HTMLDialogElement>('#online-results')!;
  const menu = screen.querySelector<HTMLDialogElement>('#pause-menu')!;
  const abandon = find('abandon-race');
  const garageButton = find('network-garage');
  const garageDialog = document.querySelector<HTMLDialogElement>('#garage')!;
  const nitro = screen.querySelector('meter')!;
  const events = new AbortController();
  const { signal } = events;
  const draw = bindDrivingDisplay(engine, scene, signal, render.playerReady);
  const sound = drivingAudio(audio, signal);
  let width = canvas.clientWidth;
  let height = canvas.clientHeight;
  const resize = new ResizeObserver(() => {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    engine.resize();
  });
  const rivals = new Map<
    string,
    {
      car: typeof car;
      vehicleId: VehicleId;
      color: number;
      speed: number;
      tick: number;
      braking: boolean;
      tag: HTMLSpanElement;
      path: ReturnType<typeof createRemoteInterpolation>;
    }
  >();
  const identity = Matrix.Identity();
  const anchor = Vector3.Zero();
  const point = Vector3.Zero();
  let accrued = 0;
  let lastRender = -Infinity;
  let lastMotion = performance.now();
  let connected = true;
  let keyboardEnabled = false;
  let focused = document.hasFocus() && !document.hidden;
  let roster = '';
  let shownRace = 0;
  let reward: Exclude<ProfileMessage, { status: 'ready' }> | undefined;
  let outcome: 'finished' | 'dnf' | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let setup = 'stock';
  let loading = false;
  let firstGarage = true;
  let persistent = false;
  let temporaryToken = false;

  function displayProfile(profile: PlayerProfile) {
    if (persistent)
      showNetworkProfile(
        {
          status: 'garage',
          records: profile.records,
          credits: profile.credits,
        },
        vehicleId,
        temporaryToken,
        setup
      );
  }

  const garage = connectGarage(
    room,
    hud.notify,
    (profile) => {
      if (firstGarage && !profile.garage[vehicleId])
        hud.notify('В сетевом гараже нет выбранной машины, выдана MX-5');
      firstGarage = false;
      displayProfile(profile);
      syncVehicle();
    },
    signal
  );

  // The public car revision and the private garage snapshot may arrive in
  // either order. Switch prediction only when both describe the same setup.
  function syncVehicle() {
    const player = local();
    const profile = garage.profile;
    if (!player || !profile || loading || !isVehicleId(player.vehicleId))
      return;
    const id: VehicleId = player.vehicleId;
    const nextSetup = player.setup;
    if (id === vehicleId && nextSetup === setup) return;
    const state = profile.garage[id];
    if (!state || setupKey(state.levels) !== nextSetup) return;
    const model = playableVehicles[id];
    const tuned = tuneVehicle(
      model,
      settings.nitro,
      state.levels,
      settings.economy
    );
    loading = true;
    void createFreeDrive(
      settings.physics,
      circuit.area,
      tuned.physics,
      tuned.nitro,
      content.surfaces[config.surface].grip,
      state.hp
    )
      .then((next) => {
        loading = false;
        if (
          !connected ||
          local()?.vehicleId !== id ||
          local()?.setup !== nextSetup
        ) {
          next.dispose();
          if (connected) syncVehicle();
          return;
        }
        if (vehicleId !== id) {
          car.dispose();
          car = render.createCar(localId, player.color, id);
        }
        vehicleId = id;
        setup = nextSetup;
        drive.dispose();
        drive = next;
        prediction.replaceDrive(next);
        prediction.reconcile(player, room.state.tick, room.state.weather);
        nitro.max = tuned.nitro.capacity;
        camera.setTopSpeed(tuned.physics.topSpeed);
        hud.setVehicle(model.name);
        if (garage.profile) displayProfile(garage.profile);
      })
      .catch(() =>
        exit('Не удалось загрузить машину. Войдите в комнату заново.')
      );
  }

  // Private receipts and the public standings can arrive in either order.
  const unsubscribeProfile = listenToProfile(room, (message, temporary) => {
    temporaryToken = temporary;
    if (message.status === 'ready') persistent = true;
    if (message.status === 'saved' && garage.profile) {
      garage.profile.credits = message.credits;
      garage.profile.records = message.records;
    }
    showNetworkProfile(message, vehicleId, temporary, setup);
    if (message.status === 'ready') return;
    if (message.status !== 'offline' && message.raceId < shownRace) return;
    reward = message;
    if (
      results.open &&
      (message.status === 'offline' || message.raceId === shownRace)
    )
      showNetworkReward(message);
  });

  function local() {
    return room.state.players?.get(localId);
  }
  function canDrive() {
    const status = local()?.status;
    return status === 'free-drive' || status === 'racing';
  }
  const keyboard = bindDrivingKeyboard(
    () => room.send(raceMessages.reset),
    signal
  );

  function syncKeyboard() {
    const enabled = focused && canDrive() && !menu.open && !results.open;
    if (enabled === keyboardEnabled) return;
    keyboardEnabled = enabled;
    keyboard.setEnabled(enabled);
    if (!enabled && canDrive()) prediction.neutral();
  }

  function showResults(state: RaceRoomSnapshot) {
    if (!state.results.length || shownRace === state.raceId) return;
    shownRace = state.raceId;
    showNetworkReward(
      reward?.status === 'offline' || reward?.raceId === shownRace
        ? reward
        : { status: 'saving', raceId: shownRace }
    );
    const rows = [...state.results].map((result) => {
      if (result.playerId === localId)
        outcome = result.place ? 'finished' : 'dnf';
      const row = document.createElement('tr');
      const values = [
        result.place ? String(result.place) : 'DNF',
        result.name,
        isVehicleId(result.vehicleId)
          ? playableVehicles[result.vehicleId].name
          : '—',
        `${result.completedLaps}/${circuit.laps}`,
        formatTime(result.elapsedSeconds),
        `+${formatTime(result.penaltySeconds)}`,
        result.place ? formatTime(result.totalSeconds) : '—',
      ];
      for (const value of values) row.insertCell().textContent = value;
      return row;
    });
    results.querySelector('tbody')!.replaceChildren(...rows);
    preferencesDialog.close();
    menu.close();
    results.showModal();
  }

  function snapshot(state: RaceRoomSnapshot) {
    const now = performance.now();
    const player = state.players.get(localId);
    if (!player) return;
    syncVehicle();
    garageButton.hidden = player.status !== 'free-drive' || !garage.profile;
    if (player.status !== 'free-drive' && garageDialog.open)
      garageDialog.close();
    prediction.reconcile(player, state.tick, state.weather);
    const names: string[] = [];
    for (const [id, other] of state.players) {
      const roles = [];
      if (id === state.hostId) roles.push('хост');
      if (id === localId) roles.push('вы');
      names.push(
        roles.length ? `${other.name} (${roles.join(', ')})` : other.name
      );
      if (id === localId || !isVehicleId(other.vehicleId)) continue;
      let rival = rivals.get(id);
      if (rival && rival.vehicleId !== other.vehicleId) {
        rival.car.dispose();
        rival.tag.remove();
        rival = undefined;
      }
      if (!rival) {
        const tag = document.createElement('span');
        tag.textContent = other.name;
        tag.hidden = true;
        labels.append(tag);
        rival = {
          tag,
          vehicleId: other.vehicleId,
          car: render.createCar(id, other.color, other.vehicleId),
          color: other.color,
          speed: other.car.speed,
          tick: state.tick,
          braking: false,
          path: createRemoteInterpolation(tickRate),
        };
        rivals.set(id, rival);
      }
      // Remote inputs are private; use sustained deceleration as a visual cue.
      if (state.tick > rival.tick) {
        rival.braking =
          (rival.speed - other.car.speed) * tickRate >
          4 * (state.tick - rival.tick);
        rival.speed = other.car.speed;
        rival.tick = state.tick;
      }
      rival.path.push(state.tick, other.revision, other.car, now);
    }
    for (const [id, rival] of rivals) {
      if (state.players.has(id)) continue;
      rival.car.dispose();
      rival.tag.remove();
      rivals.delete(id);
    }
    const nextRoster = JSON.stringify(names);
    if (nextRoster !== roster) {
      roster = nextRoster;
      find('room-players').replaceChildren(
        ...names.map((name) => {
          const li = document.createElement('li');
          li.textContent = name;
          return li;
        })
      );
    }
    if (player.status === 'results') showResults(state);
    else
      outcome =
        player.status === 'waiting'
          ? player.evacuated
            ? 'dnf'
            : 'finished'
          : undefined;
    syncKeyboard();
  }

  function displayState(): RaceState {
    const player = local();
    if (player?.status === 'countdown') {
      return {
        phase: 'countdown',
        secondsRemaining: room.state.remainingSeconds,
      };
    }
    if (player?.status === 'racing') {
      return {
        phase: 'racing',
        lap: player.lap,
        passedGates: player.passedGates,
        nextGate: circuit.gates[player.passedGates]!,
        elapsedSeconds: room.state.elapsedSeconds,
        penaltySeconds: player.penaltySeconds,
        wrongWay: player.wrongWay,
      };
    }
    return { phase: 'free-drive' };
  }

  function frame() {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    let impact = 0;
    if (keyboardEnabled) {
      accrued += dt;
      while (accrued >= 1 / tickRate) {
        prediction.step(keyboard.input);
        impact = Math.max(impact, drive.impactSpeed);
        accrued -= 1 / tickRate;
      }
    } else {
      accrued = 0;
    }
    const now = performance.now();
    const environment = environmentAt(
      room.state.tick,
      room.state.weather,
      settings.environment,
      tickRate
    );
    const { pose, snap } = prediction.sample(dt);
    const snapshot = drive.snapshot();
    if (snap || pose.speed > 0.02) lastMotion = now;
    updateRoadster(
      car,
      pose,
      keyboard.input.brake || keyboard.input.handbrake,
      keyboard.input.steering
    );
    camera.update(pose, dt, snap);
    const markers = [];
    for (const [id, { car: model, path, color, braking, speed }] of rivals) {
      const other = path.sample(now);
      const remote = room.state.players.get(id)?.car;
      if (!other || !remote) continue;
      if (other.x !== model.position.x || other.z !== model.position.z)
        lastMotion = now;
      updateRoadster(model, other, braking, remote.steering);
      markers.push({
        ...other,
        color,
        speed,
        velocityX: remote.velocityX,
        velocityZ: remote.velocityZ,
      });
    }
    map.draw(pose, markers);
    const state = displayState();
    const ready = room.state.canStart && localId === room.state.hostId;
    hud.update(
      state,
      pose,
      ready && !menu.open,
      environment.hour,
      stationPrompt()
    );
    sound?.update(
      snapshot,
      keyboard.input.throttle,
      impact,
      environment,
      state,
      outcome,
      !focused || menu.open
    );
    render.showGate(state.phase === 'racing' ? state.nextGate : undefined);
    const rank = local()?.position ?? 0;
    position.hidden = state.phase !== 'racing' || !rank;
    const rankText = `${rank}/${room.state.racerCount}`;
    if (place.textContent !== rankText) place.textContent = rankText;
    let message = '';
    if (local()?.status === 'waiting') {
      message = `${local()?.evacuated ? 'Эвакуация (DNF)' : 'Финиш'}. Ждём остальных ${Math.ceil(room.state.remainingSeconds)} с`;
    } else if (state.phase === 'racing') {
      message = `До конца заезда ${Math.ceil(room.state.remainingSeconds)} с`;
    } else if (room.state.phase === 'free-drive' && !ready) {
      message =
        localId === room.state.hostId
          ? 'Соберите хотя бы двух игроков у арки.'
          : 'Встретьтесь у арки. Хост запустит заезд.';
    } else if (
      room.state.phase === 'results' &&
      local()?.status === 'free-drive'
    ) {
      message = 'Участники смотрят результаты.';
    }
    if (roomMessage.textContent !== message) roomMessage.textContent = message;
    // Functional multi-page tests only: leave input, prediction, audio, HUD and
    // the server clock at their normal rate. No limit in the acceptance suite.
    if (
      import.meta.env.DEV &&
      window.limitRoomRendering &&
      now - lastRender < 150
    )
      return;
    // Keep input, prediction and the HUD live when the whole grid is parked.
    if (
      !environment.wetness &&
      now - lastMotion > 750 &&
      now - lastRender < 250
    )
      return;
    render.updateEnvironment(environment, dt, preferences.graphics, [
      { ...snapshot, ...pose },
      ...markers,
    ]);
    if (!draw(now)) return;
    lastRender = now;

    if (!rivals.size) return;
    const projection = scene.getTransformMatrix();
    const viewport = scene.activeCamera!.viewport.toGlobal(width, height);
    for (const { car: model, tag } of rivals.values()) {
      anchor.set(model.position.x, model.position.y + 1.65, model.position.z);
      Vector3.ProjectToRef(anchor, identity, projection, viewport, point);
      const outside =
        point.z < 0 ||
        point.z > 1 ||
        point.x < 0 ||
        point.x > width ||
        point.y < 0 ||
        point.y > height;
      if (tag.hidden !== outside) tag.hidden = outside;
      if (!outside) {
        const x = `${Math.round(point.x)}px`;
        const y = `${Math.round(point.y)}px`;
        if (tag.style.left !== x) tag.style.left = x;
        if (tag.style.top !== y) tag.style.top = y;
      }
    }
  }

  function setMenu(open: boolean) {
    if (results.open) return;
    if (open && !menu.open) {
      const status = local()?.status;
      abandon.hidden = status !== 'countdown' && status !== 'racing';
      garageButton.hidden = status !== 'free-drive' || !garage.profile;
      menu.showModal();
    } else if (!open && menu.open) {
      menu.close();
      canvas.focus();
    }
    syncKeyboard();
  }

  function exit(message?: string) {
    if (!connected) return;
    connected = false;
    unsubscribeProfile();
    resetNetworkProfile();
    room.onStateChange.remove(snapshot);
    room.onLeave.remove(lost);
    if (room.connection.isOpen) void room.leave();
    events.abort();
    garageDialog.close();
    garageButton.hidden = true;
    resize.disconnect();
    map.dispose();
    clearTimeout(copyTimer);
    preferencesDialog.close();
    results.close();
    menu.close();
    labels.replaceChildren();
    for (const element of [
      labels,
      panel,
      position,
      find('race-hud'),
      find('course-guide'),
      find('race-message'),
      find('start-race'),
      abandon,
    ])
      element.hidden = true;
    find('pause-title').textContent = 'Пауза';
    const pause = find('pause-drive');
    pause.firstChild!.textContent = 'Пауза ';
    releaseScene(scene);
    drive.dispose();
    onExit(message);
  }

  function lost() {
    exit('Связь с комнатой потеряна. Войдите заново по коду.');
  }

  function stationPrompt() {
    if (local()?.status === 'free-drive')
      return repairPrompt(circuit, drive.getState(), garage.profile?.credits);
  }

  function start() {
    if (menu.open || results.open || garageDialog.open) return;
    const prompt = stationPrompt();
    if (prompt) {
      if (prompt.enabled) garage.repair(vehicleId);
      return;
    }
    if (room.state.canStart && localId === room.state.hostId) {
      room.send(raceMessages.start);
    }
  }

  function continueDriving() {
    room.send(raceMessages.continue);
    results.close();
    canvas.focus();
  }

  function updateFocus() {
    focused = document.hasFocus() && !document.hidden;
    syncKeyboard();
  }

  window.addEventListener(
    'blur',
    () => {
      focused = false;
      syncKeyboard();
    },
    { signal }
  );
  window.addEventListener('focus', updateFocus, { signal });
  document.addEventListener('visibilitychange', updateFocus, { signal });
  window.addEventListener('pagehide', () => exit(), { signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey)
        return;
      if (event.code === 'Escape' && !results.open && !menu.open) {
        event.preventDefault();
        setMenu(true);
      } else if (event.code === 'KeyE') start();
    },
    { signal }
  );
  menu.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      setMenu(false);
    },
    { signal }
  );
  results.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      continueDriving();
    },
    { signal }
  );
  find('pause-drive').addEventListener('click', () => setMenu(true), {
    signal,
  });
  find('resume-drive').addEventListener('click', () => setMenu(false), {
    signal,
  });
  find('exit-drive').addEventListener('click', () => exit(), { signal });
  find('online-exit').addEventListener('click', () => exit(), { signal });
  find('online-continue').addEventListener('click', continueDriving, {
    signal,
  });
  find('start-race').addEventListener('click', start, { signal });
  garageButton.addEventListener('click', () => garage.open(vehicleId), {
    signal,
  });
  abandon.addEventListener(
    'click',
    () => {
      room.send(raceMessages.abandon);
      setMenu(false);
    },
    { signal }
  );
  const copy = find('copy-code');
  copy.addEventListener(
    'click',
    async () => {
      let label = 'Код скопирован';
      try {
        await navigator.clipboard.writeText(room.roomId);
      } catch {
        label = 'Скопируйте выделенный код';
        const range = document.createRange();
        range.selectNodeContents(find('room-code'));
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      if (signal.aborted) return;
      copy.title = label;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copy.title = 'Скопировать код комнаты';
      }, 2000);
    },
    { signal }
  );

  find('room-code').textContent = room.roomId;
  find('pause-title').textContent = 'Меню комнаты';
  find('pause-drive').firstChild!.textContent = 'Меню ';
  find('drive-location').textContent = circuit.area.name;
  canvas.setAttribute('aria-label', circuit.area.name);
  nitro.max = settings.nitro.capacity;
  panel.hidden = labels.hidden = false;
  resize.observe(canvas);
  room.onLeave(lost);
  room.onStateChange(snapshot);
  snapshot(room.state);
  if (import.meta.env.DEV) {
    window.observeRaceRoom?.(
      () => ({
        pose: drive.getState(),
        status: connected ? (local()?.status ?? 'connecting') : 'disconnected',
        tick: room.state.tick,
        elapsedSeconds: room.state.elapsedSeconds,
        environment: environmentAt(
          room.state.tick,
          room.state.weather,
          settings.environment,
          tickRate
        ),
      }),
      () => new Promise((resolve) => room.ping(resolve))
    );
  }
  canvas.focus();
  engine.runRenderLoop(frame);
}
