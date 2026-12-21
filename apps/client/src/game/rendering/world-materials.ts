import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import type { SceneDetail } from './detail.ts';

type Surface = 'concrete' | 'terrain' | 'metal' | 'cargo' | 'foliage';
type Glazing = 'facade' | 'waterfront' | 'glass';

// World coordinates survive static mesh merging and keep the scale in metres.
const definitions = `
float worldHash(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float worldNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(worldHash(i), worldHash(i + vec2(1,0)), f.x),
             mix(worldHash(i + vec2(0,1)), worldHash(i + 1.0), f.x), f.y);
}
`;

const shading = `
{
  vec3 p = vPositionW;
  float facing = abs(dot(normalW, viewDirectionW));
  float grazing = 1.0 - facing;
  float side = dot(p.xz, vec2(normalW.z, -normalW.x));
  // Approximate a pixel's footprint along the surface, including oblique views.
  float pixel = 0.0016 / (gl_FragCoord.w * max(0.12, facing));
  #ifdef FOG
    vec3 horizon = vFogColor;
  #else
    vec3 horizon = vec3(0.65, 0.78, 0.91);
  #endif

  #if defined(WORLD_FACADE) || defined(WORLD_GLASS) || defined(WORLD_WATERFRONT)
    float pane = 1.0 - abs(normalW.y);
    float floorId = 0.0;
    #ifdef WORLD_FACADE
      floorId = floor(p.y / 3.6);
      float y = fract(p.y / 3.6);
      float blur = min(0.16, pixel / 3.6);
      pane *= 1.0 - smoothstep(0.23 - blur, 0.25 + blur, abs(y - 0.59));
      color.rgb *= 0.76 + 0.24 * smoothstep(0.0, 6.0, p.y);
      color.rgb *= 1.0 - 0.20 * smoothstep(0.79, 0.99, y);
    #endif
    #ifdef WORLD_WATERFRONT
      pane *= 1.0 - vColor.a;
      floorId = floor((p.y - 0.8) / 3.25);
      color.rgb *= 0.73 + 0.27 * smoothstep(0.0, 4.0, p.y);
    #endif
    if (pane > 0.0) {
      float u = side / 2.25;
      float building = floor(dot(p.xz, normalW.xz) + 0.5);
      float room = worldHash(vec2(floor(u), floorId + building * 13.0));
      float frame = smoothstep(0.45 - min(0.20, pixel * 0.22), 0.50, abs(fract(u) - 0.5));
      frame *= 1.0 - smoothstep(0.18, 0.68, pixel);
      vec3 ray = reflect(-viewDirectionW, normalW);
      // An uneven roofline with parallax breaks up long ribbons of glass.
      vec2 skyline = floor(ray.xz * 7.0 + p.xz * 0.11);
      float roof = 0.14 * worldHash(skyline) - 0.04;
      float sky = smoothstep(roof - 0.045, roof + 0.045, ray.y + 0.04 * (room - 0.5));
      vec3 reflection = mix(horizon, worldSky.rgb, smoothstep(0.04, 0.65, ray.y));
      reflection *= mix(vec3(0.23,0.27,0.36), vec3(0.85,0.94,1.0), sky);
      vec3 glass = mix(diffuseBase * vec3(0.12,0.21,0.29), reflection,
                       0.36 + 0.12 * room + 0.45 * grazing * grazing);
      float lamp = smoothstep(0.68, 0.78, room) * worldSky.a;
      glass += vec3(0.79,0.49,0.24) * lamp * (0.65 + 0.35 * room);
      color.rgb = mix(color.rgb, (glass + finalSpecular) * (1.0 - 0.66 * frame), pane);
    }
  #endif

  #ifdef WORLD_FOLIAGE
    float canopy = smoothstep(5.5, 11.5, p.y);
    color.rgb *= mix(vec3(0.69,0.81,0.91), vec3(1.16,1.09,0.84), canopy);
    color.rgb += baseColor.rgb * horizon * vec3(0.67,0.49,0.14)
                 * (0.24 + 0.76 * grazing * grazing);
  #endif

  #ifdef WORLD_CONCRETE
    vec2 uv = abs(normalW.y) > 0.7 ? p.xz : vec2(side, p.y);
    vec2 slabs = uv / vec2(4.0, 2.0);
    vec2 seam = abs(fract(slabs + 0.5) - 0.5) * vec2(4.0, 2.0);
    float joint = 1.0 - smoothstep(0.0, 0.024 + pixel, min(seam.x, seam.y));
    float grit = (worldHash(floor(uv * 28.0)) - 0.5) * (1.0 - smoothstep(0.01, 0.055, pixel));
    color.rgb *= 0.91 + 0.13 * worldHash(floor(slabs)) + 0.18 * grit
                 - 0.34 * joint * (1.0 - smoothstep(0.02, 0.18, pixel));
  #endif

  #ifdef WORLD_TERRAIN
    vec2 uv = p.xz + p.y * vec2(1.3, 0.7);
    float patches = worldNoise(uv * 0.065);
    float strata = worldNoise(uv * 0.42 + vec2(0.0, p.y * 1.4));
    color.rgb *= mix(vec3(0.71,0.79,0.87), vec3(1.18,1.10,0.94), patches)
                 * (0.84 + 0.32 * strata);
  #endif

  #if defined(WORLD_METAL) || defined(WORLD_CARGO)
    color.rgb += horizon * (0.04 + 0.19 * grazing * grazing) * (1.0 - abs(normalW.y));
    #ifdef WORLD_CARGO
      float rib = smoothstep(0.15, 0.34, abs(fract(side * 3.0) - 0.5));
      float relief = (1.0 - abs(normalW.y)) * (1.0 - smoothstep(0.035, 0.19, pixel));
      color.rgb *= 1.0 + (rib - 0.65) * 0.39 * relief;
    #endif
  #endif
}
`;

// One compile-time variant per finish. Keep Babylon lighting, fog and batching.
class WorldFinish extends MaterialPluginBase {
  private readonly detail?: SceneDetail;

  constructor(
    material: StandardMaterial,
    kind: Surface | Glazing,
    detail?: SceneDetail
  ) {
    super(
      material,
      'WorldFinish',
      200,
      { [`WORLD_${kind.toUpperCase()}`]: true },
      true,
      true
    );
    this.detail = detail;
  }

  override getClassName() {
    return 'WorldFinish';
  }

  override getUniforms() {
    if (!this.detail) return {};
    return {
      ubo: [{ name: 'worldSky', type: 'vec4', size: 4 }],
      fragment: 'uniform vec4 worldSky;',
    };
  }

  override bindForSubMesh(buffer: UniformBuffer) {
    if (!this.detail) return;
    const { zenith, night } = this.detail.lighting;
    buffer.updateFloat4('worldSky', zenith.r, zenith.g, zenith.b, night);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_MAIN_END: `
        #ifdef WORLD_WATERFRONT
          vColor.a = color.a;
        #endif
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      CUSTOM_FRAGMENT_BEFORE_FOG: shading,
    };
  }
}

export function worldMaterial(
  material: StandardMaterial,
  ...finish: [Surface] | [Glazing, SceneDetail]
) {
  new WorldFinish(material, finish[0], finish[1]);
  return material;
}
