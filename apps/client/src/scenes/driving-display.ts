import type { Engine } from '@babylonjs/core/Engines/engine.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { createDisplay } from '../game/rendering/display.ts';
import { preferences, preferencesDialog } from '../ui/preferences.ts';
import { required } from '../ui/dom.ts';

export function bindDrivingDisplay(
  engine: Engine,
  scene: Scene,
  signal: AbortSignal,
  firstFrameReady: () => boolean,
  onStartupTimeout: () => void
) {
  const display = createDisplay(scene);
  const counter = document.createElement('span');
  counter.id = 'fps-counter';
  required(document, '#drive-canvas').after(counter);
  const support = required(preferencesDialog, '#display-support');
  let scale = 0;
  let next = 0;
  let start = performance.now();
  let frames = 0;
  let started = false;
  let nextWarmDraw = 0;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  function watchStartup() {
    clearTimeout(startupTimer);
    if (!document.hidden && !started)
      startupTimer = setTimeout(onStartupTimeout, 20_000);
  }
  document.addEventListener('visibilitychange', watchStartup, { signal });
  signal.addEventListener('abort', () => clearTimeout(startupTimer), {
    once: true,
  });
  watchStartup();
  function apply() {
    const { graphics, renderScale, showFps } = preferences;
    if (scale !== renderScale) {
      scale = renderScale;
      engine.setHardwareScalingLevel(100 / scale);
    }
    const actual = display(graphics);
    const warnings = [];
    if (graphics.aa !== actual.aa) {
      warnings.push(
        `Доступно сглаживание ${actual.aa === 'msaa2' ? 'MSAA 2×' : 'FXAA'}.`
      );
    }
    if (graphics.filtering > actual.filtering)
      warnings.push(`Фильтрация ограничена до ${actual.filtering}×.`);
    support.textContent = warnings.join(' ');
    counter.hidden = !showFps;
    next = 0;
  }
  apply();
  preferencesDialog.addEventListener('input', apply, { signal });
  signal.addEventListener(
    'abort',
    () => {
      counter.remove();
      support.textContent = '';
    },
    { once: true }
  );

  // Only throttle scene draws. Input, prediction and the simulation keep running.
  return function draw(now: number, presented: boolean, synchronized = true) {
    if (started && !presented) {
      started = false;
      watchStartup();
    }
    if (!started && (!synchronized || !firstFrameReady())) {
      // Some shader and texture work is submitted by render itself. Keep
      // warming the hidden scene without running it at full frame rate.
      const wallTime = Date.now();
      if (wallTime >= nextWarmDraw) {
        nextWarmDraw = wallTime + 250;
        scene.render();
      }
      return false;
    }
    if (now + 1 < next) return false;
    const interval = preferences.fpsLimit ? 1000 / preferences.fpsLimit : 0;
    next = (now - next >= interval ? now : next) + interval;
    scene.render();
    if (!started) clearTimeout(startupTimer);
    started = true;
    frames++;
    if (now - start >= 500) {
      if (!counter.hidden)
        counter.textContent = `${Math.round((frames * 1000) / (now - start))} FPS`;
      start = now;
      frames = 0;
    }
    return true;
  };
}
