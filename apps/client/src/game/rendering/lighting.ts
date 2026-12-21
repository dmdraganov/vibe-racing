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
  scene.environmentTexture = new CubeTexture(
    `/assets/textures/${room}.env`,
    scene,
    {
      onError: () => {
        if (scene.isDisposed) return;
        // The direct lights are sufficient to keep driving without a probe.
        scene.environmentTexture = null;
        console.warn('Карта освещения недоступна', room);
      },
    }
  );
}
