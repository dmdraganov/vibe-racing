import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { installBayReflections } from './bay-reflections.ts';
import type { SceneDetail } from './detail.ts';
import { createSurfaceTile, VehicleSurface } from './vehicle-surface.ts';
import { receiveSun } from './sun-shadows.ts';

// The procedural wheels batch tyres, rotors and rims in one draw. Their
// vertex colours are constant per part, with only the metals above dark grey.
class WheelFinish extends MaterialPluginBase {
  override getClassName() {
    return 'WheelFinish';
  }

  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
        #ifdef VERTEXCOLOR
        metallicRoughness = mix(vec2(0.0, 0.81), vec2(0.81, 0.31),
                                smoothstep(0.03, 0.14, vColor.b));
        #endif
      `,
    };
  }
}

export function createVehicleMaterials(scene: Scene, detail?: SceneDetail) {
  let tile: ReturnType<typeof createSurfaceTile> | undefined;
  const paints: PBRMaterial[] = [];
  if (detail) {
    scene.onBeforeRenderObservable.add(() => {
      // These are coat uniforms; changing them leaves shader defines intact.
      for (const paint of paints) {
        paint.clearCoat.roughness = 0.17 - detail.wetness * 0.085;
        paint.clearCoat.intensity = 0.9 + detail.wetness * 0.1;
      }
    });
  }

  function finish(material: PBRMaterial, paint: boolean, level: number) {
    if (detail) receiveSun(material);
    material.enableSpecularAntiAliasing = true;
    if (paint) {
      // Preserve the GLB albedo, baked vertex shading and the Mazda flake
      // maps. Its LOD0 texture already stores roughness around 0.23 in G.
      material.metallic = 0.52;
      material.roughness = material.metallicTexture ? 1.22 : 0.28;
      material.clearCoat.isEnabled = true;
      material.clearCoat.intensity = 0.9;
      material.clearCoat.roughness = detail ? 0.17 : 0.105;
      paints.push(material);
    } else {
      material.metallic = 0;
      material.roughness = detail ? 0.115 : 0.068;
      material.metallicF0Factor = material.alpha < 1 ? 1.18 : 0.84;
      // Only the roadster has a cabin behind its windshield. Keep the
      // closed shells opaque and let their dark tint carry the reflections.
      if (material.alpha < 1) {
        material.alpha = 0.23;
        material.useAlphaFresnel = true;
        material.useLinearAlphaFresnel = true;
        material.useRadianceOverAlpha = true;
        material.useSpecularOverAlpha = true;
      }
    }
    if (level === 0 && (detail || paint)) {
      tile ??= createSurfaceTile(scene);
      new VehicleSurface(material, tile, detail);
    }
    installBayReflections(material, detail);
    return material;
  }

  function prepareImported(material: PBRMaterial, level: number) {
    if (material.name === 'body_paint') finish(material, true, level);
    else if (material.name === 'Laminated windshield')
      finish(material, false, level);
    else {
      material.enableSpecularAntiAliasing = true;
      // The atlases already distinguish leather, carbon, alloy and rubber.
      // Retain their metallic/roughness maps and the cutouts in the rims.
      if (material.name.includes(' trim LOD')) {
        material.environmentIntensity = 0.84;
        material.metallicF0Factor = 0.86;
      } else if (material.name.includes('-wheel-lod')) {
        material.environmentIntensity = 0.78;
        material.metallicF0Factor = 0.66;
      }
    }
  }

  function coupe() {
    function enamel(name: string, color: string) {
      const material = new PBRMaterial(name, scene);
      material.albedoColor = Color3.FromHexString(color).toLinearSpace();
      return finish(material, true, 0);
    }
    const orange = enamel('tangerine', '#ec572d');
    const colors = [
      orange,
      enamel('lagoon', '#36a8cf'),
      enamel('sunrise', '#f4c24e'),
      enamel('lime', '#93cb64'),
    ];
    const glass = finish(new PBRMaterial('tinted glass', scene), false, 0);
    const trim = new PBRMaterial('trim', scene);
    trim.enableSpecularAntiAliasing = true;
    trim.metallic = 0.12;
    trim.roughness = 0.5;
    trim.environmentIntensity = 0.8;
    const wheels = new PBRMaterial('wheels', scene);
    wheels.enableSpecularAntiAliasing = true;
    wheels.metallic = 0;
    wheels.roughness = 0.81;
    new WheelFinish(wheels, 'WheelFinish', 200, {}, true, true);
    return {
      paint: (index: number) => colors[index] ?? orange,
      glass,
      trim,
      wheels,
    };
  }

  return { prepareImported, coupe };
}
