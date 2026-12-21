import { ImageProcessingConfiguration } from '@babylonjs/core/Materials/imageProcessingConfiguration.js';
import { CubeTexture } from '@babylonjs/core/Materials/Textures/cubeTexture.js';
import { GetEnvironmentBRDFTexture } from '@babylonjs/core/Misc/brdfTextureTools.js';
import type { Scene } from '@babylonjs/core/scene.js';

export function lightScene(scene: Scene, room: 'studio' | 'garage' | 'bay') {
  const processing = scene.imageProcessingConfiguration;
  processing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  processing.toneMappingEnabled = true;
  processing.exposure = room === 'bay' ? 1.48 : 1.22;
  // Begin the shared lookup decode before a pending GLB can outlive its preview.
  GetEnvironmentBRDFTexture(scene);
  const probe = new CubeTexture(`/assets/textures/${room}.env`, scene, {
    onError: () => queueMicrotask(useDirectLight),
  });
  scene.environmentTexture = probe;
  const timeout = setTimeout(() => {
    if (!probe.isReady()) useDirectLight();
  }, 3500);
  scene.onDisposeObservable.addOnce(() => clearTimeout(timeout));

  function useDirectLight() {
    if (scene.isDisposed || scene.environmentTexture !== probe) return;
    clearTimeout(timeout);
    // Keep the frame consistent when the reflection probe is unavailable.
    scene.environmentTexture = null;
    probe.dispose();
    console.warn('Карта освещения недоступна', room);
  }
}
