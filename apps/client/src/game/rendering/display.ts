import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { FxaaPostProcess } from '@babylonjs/core/PostProcesses/fxaaPostProcess.js';
import { PassPostProcess } from '@babylonjs/core/PostProcesses/passPostProcess.js';
import { BloomEffect } from '@babylonjs/core/PostProcesses/bloomEffect.js';
import { PostProcessRenderPipeline } from '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipeline.js';
import '@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Graphics } from '../../settings/graphics.ts';

export function createDisplay(scene: Scene) {
  const caps = scene.getEngine().getCaps();
  let aa: Graphics['aa'] = 'off';
  let filtering: number | undefined;
  let effect: FxaaPostProcess | PassPostProcess | undefined;
  let bloom = false;
  let removeBloom: (() => void) | undefined;

  function applyEffects() {
    removeBloom?.();
    removeBloom = undefined;
    effect?.dispose();
    effect = undefined;
    const camera = scene.activeCamera;
    if (!camera) return;

    if (aa === 'fxaa') {
      effect = new FxaaPostProcess('fxaa', 1, camera);
    } else if (aa !== 'off') {
      // The first pass renders the scene into a multisampled target.
      effect = new PassPostProcess('msaa', 1, camera);
      effect.samples = aa === 'msaa4' ? 4 : 2;
    }
    effect?.onDisposeObservable.addOnce(() => {
      effect = undefined;
    });
    if (bloom) {
      const glow = new BloomEffect(scene, 0.25, 0.16, 48);
      glow.threshold = 0.79;
      const manager = scene.postProcessRenderPipelineManager;
      const pipeline = new PostProcessRenderPipeline(
        scene.getEngine(),
        'light bloom'
      );
      pipeline.addEffect(glow);
      manager.addPipeline(pipeline);
      manager.attachCamerasToRenderPipeline(pipeline.name, camera);
      removeBloom = () => {
        manager.detachCamerasFromRenderPipeline(pipeline.name, camera);
        manager.removePipeline(pipeline.name);
        glow.disposeEffects(camera);
        pipeline.dispose();
      };
    }
  }

  function filter(texture: BaseTexture) {
    if (filtering !== undefined && !texture.isRenderTarget && !texture.isCube) {
      texture.anisotropicFilteringLevel = filtering;
    }
  }

  const cameraObserver = scene.onActiveCameraChanged.add(applyEffects);
  const textureObserver = scene.onNewTextureAddedObservable.add((texture) => {
    // Surface helpers set their own defaults after Babylon registers the texture.
    queueMicrotask(() => filter(texture));
  });
  scene.onDisposeObservable.addOnce(() => {
    cameraObserver.remove();
    textureObserver.remove();
    filtering = undefined;
    removeBloom?.();
    effect?.dispose();
  });

  return (graphics: Graphics) => {
    let mode = graphics.aa;
    if (mode === 'msaa4' && caps.maxMSAASamples < 4) mode = 'msaa2';
    if (mode === 'msaa2' && caps.maxMSAASamples < 2) mode = 'fxaa';
    const glow = graphics.environment === 'high';
    if (aa !== mode || bloom !== glow) {
      aa = mode;
      bloom = glow;
      applyEffects();
    }
    const level = Math.min(graphics.filtering, Math.max(1, caps.maxAnisotropy));
    if (level !== filtering) {
      filtering = level;
      scene.textures.forEach(filter);
    }
    return { aa, filtering: level };
  };
}
