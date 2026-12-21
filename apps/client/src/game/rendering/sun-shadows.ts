import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
import type { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { WeatherCar } from '../effects/rain.ts';
import type { Graphics } from '../../settings/graphics.ts';

// Chromium/ANGLE rejects the unused vec3[64] function arguments in Babylon's
// PCSS helpers on some GPUs. This scene only ever uses PCF. Exclude that
// block on our receivers without modifying Babylon's global shader store.
class PcfOnly extends MaterialPluginBase {
  override getClassName() {
    return 'PcfOnly';
  }
  override getCustomCode(stage: string) {
    if (stage !== 'fragment') return null;
    return {
      '!const vec3 PoissonSamplers32\\[64\\][\\s\\S]*?float computeShadowWithCSMPCSS64[^}]+\\}':
        '\n',
    };
  }
}

export function receiveSun(material: Material) {
  // A previous PCF shader cannot use a regular sampler while changing profiles.
  material.allowShaderHotSwapping = false;
  if (!material.pluginManager?.getPlugin('PcfOnly'))
    new PcfOnly(material, 'PcfOnly', 280, {}, true, true);
}

// Only static batches go into the depth pass. Cars retain their contact and
// projected shadows and can drive through the shade of trees and buildings.
export function createSunShadows(sun: DirectionalLight) {
  const scene = sun.getScene();
  const casters = scene.meshes.filter((mesh) =>
    mesh.material?.pluginManager?.getPlugin('WorldFinish')
  );
  const receivers = scene.meshes.filter(
    (mesh) =>
      mesh.material?.name === 'asphalt' ||
      mesh.material?.name === 'road marking' ||
      mesh.material?.name === 'edge marking'
  );
  for (const mesh of [...receivers, ...casters])
    if (mesh.material) receiveSun(mesh.material);
  let shadow: ShadowGenerator | undefined;
  const span = 116;
  sun.shadowFrustumSize = span;
  sun.shadowMinZ = 1;
  sun.shadowMaxZ = 290;

  return (
    quality: Graphics['shadows'],
    player: WeatherCar | undefined,
    strength: number
  ) => {
    const active = quality === 'high' && player !== undefined;
    if (active !== !!shadow) {
      for (const mesh of [...receivers, ...casters])
        mesh.receiveShadows = active;
      if (active) {
        shadow = new ShadowGenerator(1536, sun);
        shadow.usePercentageCloserFiltering = true;
        shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
        shadow.normalBias = 0.07;
        shadow.bias = 0.00024;
        shadow.frustumEdgeFalloff = 0.22;
        const map = shadow.getShadowMap();
        if (map) map.renderList = [];
      } else {
        shadow?.dispose();
        shadow = undefined;
      }
    }
    if (!shadow || !player) return 0;
    // Keep the projection still between updates on long straights.
    const x = Math.round(player.x / 4) * 4,
      z = Math.round(player.z / 4) * 4;
    sun.position.set(
      x - 140 * sun.direction.x,
      player.y - 140 * sun.direction.y,
      z - 140 * sun.direction.z
    );
    shadow.setDarkness(1 - 0.85 * strength);
    const list = shadow.getShadowMap()?.renderList;
    if (!list) return 0;
    list.length = 0;
    if (strength < 0.025) return 0;
    for (const mesh of casters) {
      const { minimumWorld: lo, maximumWorld: hi } =
        mesh.getBoundingInfo().boundingBox;
      if (
        x < lo.x - span ||
        x > hi.x + span ||
        z < lo.z - span ||
        z > hi.z + span
      )
        continue;
      list.push(mesh);
    }
    // Leave room for edge falloff and the offset of a projected post.
    return span * 0.36;
  };
}
