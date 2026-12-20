import type { Scene } from '@babylonjs/core/scene.js';

// A GLB still loading can start a GPU pass to decode its PBR lookup texture.
// Stop drawing immediately, then let that pass finish before releasing WebGL.
export function releaseScene(scene: Scene) {
  const engine = scene.getEngine();
  engine.stopRenderLoop();
  const deadline = performance.now() + 2000;
  function release() {
    const texture = scene.environmentBRDFTexture;
    if (
      (scene.isLoading || (texture && !texture.isReady())) &&
      performance.now() < deadline
    ) {
      requestAnimationFrame(release);
      return;
    }
    engine.dispose();
  }
  release();
}
