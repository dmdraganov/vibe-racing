import {
  content,
  defaultRace,
  playableVehicles,
  settings,
  type VehicleId,
} from '@game/content';
import {
  buildRoadWorld,
  createFreeDrive,
  preparePhysics,
  type FreeDrive,
  type RoadWorld,
  type tuneVehicle,
} from '@game/core';
import { drivingAudio } from '../game/audio/driving-audio.ts';
import { createChaseCamera } from '../game/camera/chase-camera.ts';
import { createDrivingScene } from '../game/rendering/driving-scene.ts';
import { releaseScene } from '../game/rendering/release-scene.ts';
import { required } from '../ui/dom.ts';
import { createRaceHud } from '../ui/hud/race-hud.ts';
import { createMinimap } from '../ui/hud/minimap.ts';
import { preferencesDialog } from '../ui/preferences.ts';
import { bindDrivingDisplay } from './driving-display.ts';

const track = defaultRace.track;
let world: RoadWorld | undefined;
export function drivingWorld() {
  return (world ??= buildRoadWorld(defaultRace.world, track));
}

export async function warmDriving() {
  await preparePhysics();
  drivingWorld();
}

export function prepareDrive(
  world: RoadWorld,
  { physics, nitro }: ReturnType<typeof tuneVehicle>,
  hp = 100
) {
  return createFreeDrive(
    settings.physics,
    world.area,
    physics,
    nitro,
    content.surfaces[track.surface].grip,
    hp
  );
}

export function drivingSession(
  screen: HTMLElement,
  world: RoadWorld,
  vehicleId: VehicleId,
  drive: FreeDrive,
  audio: AudioContext | undefined,
  onStartupError: (message: string) => void,
  color?: number
) {
  const events = new AbortController();
  const { signal } = events;
  signal.addEventListener('abort', () => drive.dispose(), { once: true });
  try {
    const canvas = required(screen, '#drive-canvas', 'canvas');
    const menu = required(screen, '#pause-menu', 'dialog');
    const nitro = required(screen, '#nitro', 'meter');
    required(screen, '#drive-location').textContent = world.area.name;
    canvas.setAttribute('aria-label', world.area.name);
    nitro.max = settings.nitro.capacity;
    const model = playableVehicles[vehicleId];
    const hud = createRaceHud(screen, world, model.name);
    const render = createDrivingScene(
      canvas,
      world,
      vehicleId,
      () =>
        onStartupError(
          'Не удалось загрузить модель автомобиля. Повторите попытку.'
        ),
      color
    );
    const { engine, scene } = render;
    signal.addEventListener('abort', () => releaseScene(scene), { once: true });
    const camera = createChaseCamera(
      scene,
      (...args) => drive.castBarrierRay(...args),
      model.physics.topSpeed
    );
    const draw = bindDrivingDisplay(
      engine,
      scene,
      signal,
      render.firstFrameReady,
      () =>
        onStartupError(
          'Не удалось подготовить игровой кадр. Повторите попытку.'
        )
    );
    const sound = drivingAudio(audio, signal);
    const map = createMinimap(required(screen, '#minimap', 'canvas'), world);
    const viewport = { width: canvas.clientWidth, height: canvas.clientHeight };
    const resize = new ResizeObserver(() => {
      viewport.width = canvas.clientWidth;
      viewport.height = canvas.clientHeight;
      engine.resize();
    });
    resize.observe(canvas);
    signal.addEventListener(
      'abort',
      () => {
        resize.disconnect();
        map.dispose();
        preferencesDialog.close();
        menu.close();
        for (const id of [
          'race-hud',
          'course-guide',
          'race-message',
          'start-race',
          'abandon-race',
        ])
          required(screen, `#${id}`).hidden = true;
      },
      { once: true }
    );
    return {
      canvas,
      menu,
      nitro,
      hud,
      render,
      engine,
      camera,
      draw,
      sound,
      map,
      viewport,
      signal,
      replaceDrive(next: FreeDrive) {
        drive.dispose();
        drive = next;
      },
      dispose() {
        if (signal.aborted) return;
        events.abort();
      },
    };
  } catch (error) {
    events.abort();
    throw error;
  }
}

export function bindDrivingActions(
  screen: HTMLElement,
  menu: HTMLDialogElement,
  results: HTMLDialogElement,
  signal: AbortSignal,
  actions: {
    menu: (open: boolean) => void;
    interact: () => void;
    abandon: () => void;
    resume: () => void;
    exit: () => void;
  }
) {
  function click(selector: string, handler: () => void) {
    required(screen, selector, 'button').addEventListener('click', handler, {
      signal,
    });
  }
  click('#pause-drive', () => actions.menu(true));
  click('#resume-drive', () => actions.menu(false));
  click('#exit-drive', () => actions.exit());
  click('#start-race', actions.interact);
  click('#abandon-race', actions.abandon);
  menu.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      actions.menu(false);
    },
    { signal }
  );
  results.addEventListener(
    'cancel',
    (event) => {
      event.preventDefault();
      actions.resume();
    },
    { signal }
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        menu.open ||
        results.open ||
        preferencesDialog.open
      )
        return;
      if (event.code === 'Escape') {
        event.preventDefault();
        actions.menu(true);
      } else if (event.code === 'KeyE') actions.interact();
    },
    { signal }
  );
}
