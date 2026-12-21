import type { Scene } from '@babylonjs/core/scene.js';

// A GLB still loading can start a GPU pass to decode its PBR lookup texture.
// Stop drawing immediately, then let that pass finish before releasing WebGL.
export function releaseScene(scene: Scene) {
  const engine = scene.getEngine();
  engine.stopRenderLoop();
  // Replays can advance the simulation clock by minutes during a GPU upload.
  const deadline = Date.now() + 10000;
  function release() {
    const texture = scene.environmentBRDFTexture;
    if (
      (scene.isLoading ||
        (texture && !texture.isReady()) ||
        (scene.environmentTexture && !scene.environmentTexture.isReady())) &&
      Date.now() < deadline
    ) {
      setTimeout(release, 32);
      return;
    }
    engine.dispose();
  }
  release();
}
