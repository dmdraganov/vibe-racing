import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { SceneDetail } from './detail.ts';

// One repeating tile per scene. RG: water slopes, B: coverage, A: metal grain.
// Filtering the signed slopes back to zero removes subpixel highlights.
export function createSurfaceTile(scene: Scene) {
  const size = 256;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 431;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < pixels.length; i += 4) {
    pixels[i] = pixels[i + 1] = 128;
    pixels[i + 3] = random() * 256;
  }
  for (let i = 0; i < 850; i++) {
    const cx = random() * size;
    const cy = random() * size;
    const radius = 0.6 + 2.8 * random() ** 3;
    const tail = radius > 2 && random() < 0.28 ? 5 + random() * 24 : 0;
    const drift = random() * 0.16 - 0.08;
    for (let y = Math.floor(cy - radius); y <= cy + tail + radius; y++) {
      const trail = Math.max(0, Math.min(tail, y - cy));
      const t = tail ? trail / tail : 0;
      const width = radius / (1 + 3 * t);
      const center = cx + drift * trail;
      for (let x = Math.floor(center - width); x <= center + width; x++) {
        const dx = (x - center) / width;
        const dy = (y - cy - trail) / width;
        const r2 = dx * dx + dy * dy;
        if (r2 >= 1) continue;
        const coverage = Math.min(1, (1 - r2) * 3) * (1 - 0.65 * t);
        const offset = ((y & (size - 1)) * size + (x & (size - 1))) * 4;
        pixels[offset] = 128 + dx * coverage * 127;
        pixels[offset + 1] = 128 + dy * coverage * 127;
        pixels[offset + 2] = coverage * 255;
      }
    }
  }
  const tile = RawTexture.CreateRGBATexture(pixels, size, size, scene);
  tile.name = 'vehicle surface';
  tile.wrapU = tile.wrapV = RawTexture.WRAP_ADDRESSMODE;
  return tile;
}

// The glass and most paint meshes have no UVs. Sample in car space; the
// chassis only rotates about Y. Distance is constant across the draw so the
// branch around the mipmapped texture reads is coherent, even on large panels.
const varyings = `
varying vec3 vCarPosition;
varying vec3 vCarRightAndRange;
`;
const vertex = {
  CUSTOM_VERTEX_DEFINITIONS: varyings,
  CUSTOM_VERTEX_UPDATE_WORLDPOS: `
    vCarPosition = positionUpdated;
    vCarRightAndRange = vec3(normalize(finalWorld[0].xz),
        distance(vEyePosition.xyz, finalWorld[3].xyz));
  `,
};
const fragment = {
  CUSTOM_FRAGMENT_DEFINITIONS: `
    ${varyings}
    uniform sampler2D carSurfaceSampler;
    float carGrain = 0.0;
  `,
  CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
    float carFade = carSurface.y > 0.0
        ? 1.0 - smoothstep(0.55, 1.0, vCarRightAndRange.z * carSurface.y)
        : 0.0;
    float carWater = carSurface.x * carFade;
    #ifdef CLEARCOAT
    if (carFade > 0.0) {
    #else
    if (carWater > 0.0) {
    #endif
        vec3 rightW = vec3(vCarRightAndRange.x, 0.0, vCarRightAndRange.y);
        vec3 frontW = vec3(-rightW.z, 0.0, rightW.x);
        vec3 weights = vec3(dot(rightW, geometricNormalW), geometricNormalW.y,
                            dot(frontW, geometricNormalW));
        weights *= weights;
        weights *= weights;
        weights /= max(dot(weights, vec3(1.0)), 0.001);
        vec3 p = vCarPosition * 1.25;
        vec4 side = texture2D(carSurfaceSampler, p.zy);
        vec4 deck = texture2D(carSurfaceSampler, p.xz);
        vec4 endPanel = texture2D(carSurfaceSampler, p.xy);
        vec4 surface = side * weights.x + deck * weights.y + endPanel * weights.z;
        #ifdef CLEARCOAT
        carGrain = (surface.a - 0.5) * carFade;
        #endif
        if (carWater > 0.0) {
            vec3 slope = vec3(0.0, side.gr - 0.502) * weights.x;
            slope.xz += (deck.rg - 0.502) * weights.y;
            slope.xy += (endPanel.rg - 0.502) * weights.z;
            vec3 ripple = rightW * slope.x + vec3(0.0, slope.y, 0.0) + frontW * slope.z;
            ripple -= geometricNormalW * dot(geometricNormalW, ripple);
            ripple *= carWater * 0.86;
            normalW = normalize(normalW + ripple);
            geometricNormalW = normalize(geometricNormalW + ripple);
            surfaceAlbedo *= 1.0 - surface.b * carWater * 0.18;
            #ifdef ALPHABLEND
            alpha += (1.0 - alpha) * surface.b * carWater * 0.25;
            #endif
        }
    }
  `,
  CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS: `
    #ifdef CLEARCOAT
    metallicRoughness.r = clamp(metallicRoughness.r + carGrain * 0.42, 0.0, 1.0);
    metallicRoughness.g = max(0.14, metallicRoughness.g - carGrain * 0.21);
    #else
    metallicRoughness.g *= 1.0 - carSurface.x * 0.22;
    #endif
  `,
};

export class VehicleSurface extends MaterialPluginBase {
  private readonly tile: RawTexture;
  private readonly detail?: SceneDetail;

  constructor(material: PBRMaterial, tile: RawTexture, detail?: SceneDetail) {
    super(material, 'VehicleSurface', 200, {}, true, true);
    this.tile = tile;
    this.detail = detail;
  }

  override getClassName() {
    return 'VehicleSurface';
  }

  override getCustomCode(shaderType: string) {
    return shaderType === 'vertex' ? vertex : fragment;
  }

  override getSamplers(samplers: string[]) {
    samplers.push('carSurfaceSampler');
  }

  override getUniforms() {
    return {
      ubo: [{ name: 'carSurface', size: 2, type: 'vec2' }],
      fragment: 'uniform vec2 carSurface;',
    };
  }

  override bindForSubMesh(buffer: UniformBuffer) {
    const quality = this.detail?.carQuality ?? 'high';
    const inverseRange =
      quality === 'low' ? 0 : quality === 'medium' ? 1 / 12 : 1 / 20;
    buffer.updateFloat2('carSurface', this.detail?.wetness ?? 0, inverseRange);
    buffer.setTexture('carSurfaceSampler', this.tile);
  }
}
