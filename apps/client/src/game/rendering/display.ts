import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess.js';
import { PassPostProcess } from '@babylonjs/core/PostProcesses/passPostProcess.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Graphics } from '../../ui/graphics.ts';

export function createDisplay(scene: Scene) {
  const caps = scene.getEngine().getCaps();
  let aa: Graphics['aa'] = 'off';
  let filtering: number | undefined;
  let effect: FxaaPostProcess | PassPostProcess | undefined;

  function applyAA() {
    effect?.dispose();
    effect = undefined;
    const camera = scene.activeCamera;
    if (!camera || aa === 'off') return;

    if (aa === 'fxaa') {
      effect = new FxaaPostProcess('fxaa', 1, camera);
    } else {
      // The first pass renders the scene into a multisampled target.
      effect = new PassPostProcess('msaa', 1, camera);
      effect.samples = aa === 'msaa4' ? 4 : 2;
    }
    effect.onDisposeObservable.addOnce(() => {
      effect = undefined;
    });
  }

  function filter(texture: BaseTexture) {
    if (filtering !== undefined && !texture.isRenderTarget) {
      texture.anisotropicFilteringLevel = filtering;
    }
  }

  const cameraObserver = scene.onActiveCameraChanged.add(applyAA);
  const textureObserver = scene.onNewTextureAddedObservable.add((texture) => {
    // Surface helpers set their own defaults after Babylon registers the texture.
    queueMicrotask(() => filter(texture));
  });
  scene.onDisposeObservable.addOnce(() => {
    cameraObserver.remove();
    textureObserver.remove();
    filtering = undefined;
    effect?.dispose();
  });

  return (graphics: Graphics) => {
    let mode = graphics.aa;
    if (mode === 'msaa4' && caps.maxMSAASamples < 4) mode = 'msaa2';
    if (mode === 'msaa2' && caps.maxMSAASamples < 2) mode = 'fxaa';
    if (aa !== mode) {
      aa = mode;
      applyAA();
    }
    const level = Math.min(graphics.filtering, Math.max(1, caps.maxAnisotropy));
    if (level !== filtering) {
      filtering = level;
      scene.textures.forEach(filter);
    }
    return { aa, filtering: level };
  };
}
