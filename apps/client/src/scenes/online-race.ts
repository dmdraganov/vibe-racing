import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import {
  isVehicleId,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  environmentAt,
  repairDecision,
  tuneVehicle,
  type PlayerProfile,
  type RaceState,
} from '@game/core';
import { preferences, preferencesDialog } from '../ui/preferences.ts';
import { byId, required, writeText } from '../ui/dom.ts';
import {
  bindDrivingActions,
  drivingSession,
  drivingWorld,
  prepareDrive,
} from './driving-session.ts';
import {
  raceMessages,
  type ProfileMessage,
  type RaceRoomSnapshot,
} from '@game/protocol';
import { bindDrivingKeyboard } from '../game/input/keyboard.ts';
import { updateRoadster } from '../game/rendering/roadster.ts';
import {
  createPrediction,
  createRemoteInterpolation,
} from '../network/prediction.ts';
import { listenToProfile, type RaceConnection } from '../network/race.ts';
import { bindVehicleSync } from '../network/vehicle-sync.ts';
import { bindRoomGarage } from './room-garage.ts';
import {
  resetNetworkProfile,
  showNetworkProfile,
  showNetworkReward,
} from '../ui/profile.ts';
import { repairPrompt } from '../ui/hud/race-hud.ts';
import { showRoomResults } from '../ui/room-results.ts';
import type {} from './drive-observer.ts';

const tickRate = settings.physics.tickRate;

export async function showOnlineRace(
  screen: HTMLElement,
  room: RaceConnection,
  vehicleId: VehicleId,
  onExit: (message?: string) => void,
  audio: AudioContext | undefined,
  onReady: () => void,
  onChangingCar: () => void
) {
  const circuit = drivingWorld();
  const vehicle = playableVehicles[vehicleId];
  let drive = await prepareDrive(circuit, {
    physics: vehicle.physics,
    nitro: settings.nitro,
  });
  if (!room.connection.isOpen) {
    drive.dispose();
    onExit('Связь с комнатой потеряна. Войдите заново по коду.');
    return;
  }
  const find = (id: string) => byId(id, screen);
  const localId = room.sessionId;
  const session = drivingSession(
    screen,
    circuit,
    vehicleId,
    drive,
    audio,
    exit,
    room.state.players?.get(localId)?.color
  );
  const {
    canvas,
    render,
    engine,
    camera,
    hud,
    map,
    menu,
    nitro,
    signal,
    draw,
    sound,
  } = session;
  const { scene } = render;
  let car = render.car;
  const prediction = createPrediction(drive, (packet) =>
    room.send(raceMessages.input, packet)
  );
  const panel = find('online-room');
  const roomMessage = find('room-message');
  const labels = find('online-nametags');
  const position = find('online-position');
  const place = required(position, 'b');
  const results = required(screen, '#online-results', 'dialog');
  const abandon = find('abandon-race');
  const garageButton = find('network-garage');
  const garageDialog = required(document, '#garage', 'dialog');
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
  let presented = false;
  let confirmedRevision = -1;
  let focused = document.hasFocus() && !document.hidden;
  let roster = '';
  let shownRace = 0;
  let reward: Exclude<ProfileMessage, { status: 'ready' }> | undefined;
  let outcome: 'finished' | 'dnf' | undefined;
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let setup = 'stock';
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

  const garage = bindRoomGarage(
    room,
    hud.notify,
    (profile) => {
      if (firstGarage && !profile.garage[vehicleId])
        hud.notify('В сетевом гараже нет выбранной машины, выдана MX-5');
      firstGarage = false;
      displayProfile(profile);
      vehicleSync.garage(profile);
    },
    signal
  );

  const vehicleSync = bindVehicleSync(
    localId,
    vehicleId,
    prediction,
    signal,
    async (id, state) => {
      const tuned = tuneVehicle(
        playableVehicles[id],
        settings.nitro,
        state.levels,
        settings.economy
      );
      return { drive: await prepareDrive(circuit, tuned, state.hp), tuned };
    },
    (next, { id, setup: nextSetup }, tuned) => {
      if (vehicleId !== id) {
        car = render.replaceCar(id, local()!.color);
      }
      vehicleId = id;
      setup = nextSetup;
      session.replaceDrive(next);
      drive = next;
      nitro.max = tuned.nitro.capacity;
      camera.setTopSpeed(tuned.physics.topSpeed);
      hud.setVehicle(playableVehicles[id].name);
      if (garage.profile) displayProfile(garage.profile);
    },
    () => exit('Не удалось загрузить машину. Войдите в комнату заново.')
  );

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
    const enabled =
      presented &&
      vehicleSync.ready &&
      focused &&
      canDrive() &&
      !menu.open &&
      !results.open;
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
    const result = [...state.results].find(
      ({ playerId }) => playerId === localId
    );
    if (result) outcome = result.place ? 'finished' : 'dnf';
    preferencesDialog.close();
    menu.close();
    showRoomResults(results, state.results, circuit.laps);
  }

  function snapshot(state: RaceRoomSnapshot) {
    const now = performance.now();
    const player = state.players.get(localId);
    vehicleSync.snapshot(state);
    if (!player) {
      syncKeyboard();
      return;
    }
    if (
      presented &&
      (player.vehicleId !== vehicleId || player.setup !== setup)
    ) {
      presented = false;
      onChangingCar();
    }
    abandon.hidden =
      player.status !== 'countdown' && player.status !== 'racing';
    garageButton.hidden = player.status !== 'free-drive' || !garage.profile;
    if (player.status !== 'free-drive' && garageDialog.open)
      garageDialog.close();
    const names: string[] = [];
    for (const [id, other] of state.players) {
      const roles = [];
      if (id === state.hostId) roles.push('хост');
      if (id === localId) roles.push('вы');
      if (id !== localId && !other.vehicleReady) roles.push('загрузка');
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
    if (presented && player.status === 'results') showResults(state);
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
    if (keyboardEnabled && vehicleSync.ready) {
      accrued += dt;
      while (accrued >= 1 / tickRate) {
        prediction.step(keyboard.input);
        impact = Math.max(impact, drive.impactSpeed);
        if (drive.contact)
          render.sparks.emit(
            drive.contact,
            drive.getState().y,
            preferences.graphics
          );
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
    for (const [id, rival] of rivals) {
      const { car: model, path, color, braking, speed } = rival;
      const other = path.sample(now);
      const remote = room.state.players.get(id)?.car;
      if (!other || !remote) continue;
      if (other.x !== model.position.x || other.z !== model.position.z)
        lastMotion = now;
      updateRoadster(model, other, braking, remote.steering);
      const { velocityX, velocityZ } = remote;
      markers.push({ ...other, color, speed, velocityX, velocityZ });
      const contact =
        speed > 3 &&
        drive.contactAt(
          { ...other, velocityX, velocityZ },
          playableVehicles[rival.vehicleId].physics
        );
      if (contact)
        render.sparks.emit(
          contact,
          other.y,
          preferences.graphics,
          dt * tickRate
        );
    }
    map.draw(pose, markers);
    const state = displayState();
    const ready = room.state.canStart && localId === room.state.hostId;
    hud.update(
      state,
      pose,
      ready && vehicleSync.ready && !menu.open,
      environment.hour,
      stationPrompt()
    );
    if (presented)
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
    writeText(place, rankText);
    let message = '';
    if (room.state.gridSize) {
      message = `Ожидание игроков: ${room.state.gridReady}/${room.state.gridSize}`;
    } else if (local()?.status === 'waiting') {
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
    writeText(roomMessage, message);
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
    render.updateEnvironment(environment, dt, preferences, [
      { ...snapshot, ...pose },
      ...markers,
    ]);
    render.sparks.update(dt);
    if (!draw(now, presented, vehicleSync.ready)) return;
    lastRender = now;
    const player = local();
    if (
      player &&
      vehicleSync.ready &&
      !player.vehicleReady &&
      confirmedRevision !== player.revision
    ) {
      confirmedRevision = player.revision;
      room.send(raceMessages.ready, player.revision);
    }
    if (!presented && player && vehicleSync.ready) {
      presented = true;
      onReady();
      if (player.status === 'results') showResults(room.state);
      else if (!menu.open && !garageDialog.open) canvas.focus();
      syncKeyboard();
    }

    if (!rivals.size) return;
    const projection = scene.getTransformMatrix();
    const { width, height } = session.viewport;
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
    if (!presented || results.open) return;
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
    session.dispose();
    garageDialog.close();
    garageButton.hidden = true;
    clearTimeout(copyTimer);
    results.close();
    labels.replaceChildren();
    for (const element of [labels, panel, position]) element.hidden = true;
    find('pause-title').textContent = 'Пауза';
    const pause = find('pause-drive');
    pause.firstChild!.textContent = 'Пауза ';
    onExit(message);
  }

  function lost() {
    exit('Связь с комнатой потеряна. Войдите заново по коду.');
  }

  function stationDecision() {
    if (vehicleSync.ready && local()?.status === 'free-drive')
      return repairDecision(
        circuit,
        drive.getState(),
        garage.profile?.credits,
        settings.economy
      );
  }

  function stationPrompt() {
    const decision = stationDecision();
    return decision && repairPrompt(decision, garage.profile?.credits);
  }

  function start() {
    if (
      !presented ||
      !vehicleSync.ready ||
      menu.open ||
      results.open ||
      garageDialog.open
    )
      return;
    const decision = stationDecision();
    if (!decision) return;
    if (decision.allowed) return garage.repair(vehicleId);
    if (decision.reason !== 'outside') return;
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
  bindDrivingActions(screen, menu, results, signal, {
    menu: setMenu,
    interact: start,
    resume: continueDriving,
    exit,
    abandon() {
      room.send(raceMessages.abandon);
      setMenu(false);
    },
  });
  find('online-exit').addEventListener('click', () => exit(), { signal });
  find('online-continue').addEventListener('click', continueDriving, {
    signal,
  });
  garageButton.addEventListener('click', () => garage.open(vehicleId), {
    signal,
  });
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
  panel.hidden = labels.hidden = false;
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
  engine.runRenderLoop(frame);
}
