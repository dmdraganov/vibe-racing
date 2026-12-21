import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { VehicleId } from '@game/content';
import { createCarFactory } from './roadster.ts';
import { releaseScene } from './release-scene.ts';
import { lightScene } from './lighting.ts';

export function createPreview(
  canvas: HTMLCanvasElement,
  room: 'studio' | 'garage' = 'studio'
) {
  const engine = new Engine(canvas, true, {
    alpha: true,
    powerPreference: 'default',
  });
  const scene = new Scene(engine);
  lightScene(scene, room);
  scene.environmentIntensity = room === 'garage' ? 0.72 : 0.82;
  scene.clearColor.set(0, 0, 0, 0);
  const camera = new FreeCamera('showroom', new Vector3(0, 1.55, -6), scene);
  camera.setTarget(new Vector3(0, 0.52, 0));
  const sky = new HemisphericLight('sky', new Vector3(0, 1, -0.5), scene);
  sky.intensity = 0.48;
  sky.groundColor.set(0.21, 0.18, 0.28);
  sky.specular.set(0, 0, 0);
  const sun = new DirectionalLight('sun', new Vector3(1, -1, 0.3), scene);
  sun.diffuse.set(1, 0.92, 0.84);
  sun.specular.set(0.06, 0.054, 0.048);
  const rim = new DirectionalLight('rim', new Vector3(-0.4, -0.35, -1), scene);
  rim.diffuse.set(0.62, 0.77, 1);
  rim.specular.set(0.04, 0.055, 0.08);
  const build = createCarFactory(scene);
  let car: ReturnType<typeof build> | undefined;
  let yaw = -1.02;
  let transitionStart = 0;
  let previous = 0;
  let dirty = true;
  let loaded = false;
  let afterRender: (() => void) | undefined;
  const events = new AbortController();
  const { signal } = events;
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      canvas.setPointerCapture(event.pointerId);
      transitionStart = 0;
      previous = event.clientX;
    },
    { signal }
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!canvas.hasPointerCapture(event.pointerId)) return;
      yaw -= (event.clientX - previous) * 0.015;
      previous = event.clientX;
      dirty = true;
    },
    { signal }
  );
  const resize = new ResizeObserver(() => {
    engine.resize();
    camera.fov =
      2 * Math.atan(Math.max(0.21, (0.49 * canvas.height) / canvas.width));
    dirty = true;
  });
  resize.observe(canvas);
  engine.runRenderLoop(() => {
    if (!car || !loaded || !dirty || !scene.isReady()) return;
    const remaining = Math.max(
      0,
      1 - (performance.now() - transitionStart) / 380
    );
    car.rotation.y = yaw + (transitionStart ? 0.32 * remaining ** 3 : 0);
    scene.render();
    dirty = transitionStart > 0 && remaining > 0;
    afterRender?.();
    afterRender = undefined;
  });
  return {
    show(id: VehicleId, rendered: () => void, unavailable: () => void) {
      afterRender = rendered;
      transitionStart =
        car && !matchMedia('(prefers-reduced-motion: reduce)').matches
          ? performance.now()
          : 0;
      car?.dispose();
      loaded = false;
      car = build('preview', 0, id, (success) => {
        if (!success) return unavailable();
        loaded = true;
        dirty = true;
      });
      dirty = true;
    },
    dispose() {
      events.abort();
      resize.disconnect();
      car?.dispose();
      releaseScene(scene);
    },
  };
}
