import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Graphics } from '../../settings/graphics.ts';
import type { WeatherCar } from '../effects/rain.ts';

const highlights = { low: 0.62, medium: 0.88, high: 1 };

// One mipmapped tile supplies independent height, slope and wear samples.
function roadNoise(asphalt: StandardMaterial) {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 739;
  for (let i = 0; i < pixels.length; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223;
    pixels[i] = seed >>> 24;
  }
  const noise = RawTexture.CreateRGBATexture(
    pixels,
    size,
    size,
    asphalt.getScene()
  );
  noise.name = 'asphalt relief';
  noise.wrapU = noise.wrapV = Texture.WRAP_ADDRESSMODE;
  return noise;
}

const definitions = `
uniform sampler2D roadNoise;

// A drop stays within its own cell, including the outer wave.
float roadRipple(vec2 point, float phase) {
  vec2 grid = point * 2.4;
  vec3 seed = fract(floor(grid).xyx * vec3(.1031, .11369, .13787));
  seed += dot(seed, seed.yzx + 19.19);
  vec3 jitter = fract((seed.xxy + seed.yzz) * seed.zyx);
  float age = fract(phase + jitter.z);
  float radius = length(fract(grid) - .25 - jitter.xy * .5);
  float wave = radius - age * .21;
  return (1. - smoothstep(.005, .04, abs(wave))) * (1. - age);
}

// Intersect the reflected ray with the rows of lights alongside the ribbon.
// The same 11 m offset and 32 m spacing drive the lamp pools in roadLighting.
vec3 roadLamps(vec2 p, vec3 ray, float scatter) {
  float across = max(.012, abs(ray.x));
  float travel = (6.45 - sign(ray.x) * p.x) / across;
  float station = p.y + ray.y * travel;
  float lateral = abs(mod(station + 5., 32.) - 16.) * across;
  float vertical = travel * ray.z - 7.8;
  float spread = .32 + .012 * travel + scatter;
  vec2 error = vec2(lateral / spread, vertical * .27);
  float d = dot(error, error);
  float fade = smoothstep(.015, .07, across) * (1. - smoothstep(65., 135., travel));
  return fade * (vec3(1., .76, .46) * exp2(-2.8 * d)
               + vec3(.47, .21, .075) * exp2(-.37 * d));
}

// Soft, stepped facades in the city and along the hotel side of the promenade.
// Leave the seaward horizon open. Only the reflected direction moves with the eye.
vec3 roadSkyline(vec3 sky, vec2 position, float height, float lights) {
  vec2 block = abs(position - vec2(200., 65.));
  float city = 1. - smoothstep(120., 220., max(block.x, block.y * .78));
  float hotels = (1. - smoothstep(9., 25., abs(position.x + 301.)))
               * (1. - smoothstep(215., 260., abs(position.y)));
  float cell = dot(position, vec2(.037, .031));
  float roof = 9. + 21. * fract(floor(cell) * .618 + .37);
  float corner = smoothstep(.01, .09, abs(fract(cell) - .5));
  float silhouette = max(city, hotels) * (1. - smoothstep(roof - 2., roof + 2., height));
  vec3 wall = sky * vec3(.27, .32, .42) * (.8 + .35 * corner);
  float glass = 1. - smoothstep(.04, .27, abs(fract(height / 3.6) - .65));
  wall += lights * glass * corner * vec3(.38, .21, .095);
  return mix(sky, wall, silhouette);
}
`;

const surface = `
#ifdef DIFFUSE
  // U spans the 14 m road, V advances by one every 14 m along its centre.
  vec2 roadPoint = (vDiffuseUV - vec2(.5, 0.)) * 14.;
  vec4 strata = texture2D(roadNoise, roadPoint * vec2(.0043, .0019)) - .5;
  vec4 patches = texture2D(roadNoise, vPositionW.xz * .018 + strata.xy * .009) - .5;
  vec4 stones = texture2D(roadNoise, vPositionW.xz * .19) - .5;
  float roadWet = roadHorizon.a;
  float wheel = abs(abs(roadPoint.x + .21 * strata.y) - 3.14);
  float tracks = 1. - smoothstep(.045, .53, abs(wheel - .8) + patches.g * .11);
  float relief = strata.r * .51 + patches.r * .33 + stones.r * .16;
  float pools = smoothstep(.17, .29, relief + roadWet * .24 + tracks * .14);
  float film = roadWet * (.22 + .62 * pools + .16 * tracks);
  float aggregate = .23 * relief + .14 * stones.a - .08 * tracks;
  baseColor.rgb *= 1. + aggregate - .13 * film;

  vec3 roadUp = normalW;
  #ifdef WEBGL2
    vec3 roadDx = dFdx(vPositionW);
    vec3 roadDy = dFdy(vPositionW);
    vec2 uvDx = dFdx(vDiffuseUV);
    vec2 uvDy = dFdy(vDiffuseUV);
    float orientation = sign(uvDx.x * uvDy.y - uvDx.y * uvDy.x);
    roadUp = normalize(cross(roadDy, roadDx)) * orientation;
  #endif
  vec2 slope = (stones.gb * .19 + patches.gb * .048) * (1. - .82 * film);
  normalW = normalize(roadUp + vec3(slope.x, 0., slope.y));
#endif
`;

const reflections = `
#ifdef DIFFUSE
  float elevation = clamp(dot(roadUp, viewDirectionW), 0., 1.);
  float grazing = 1. - elevation;
  vec3 roadSky = mix(roadHorizon.rgb, roadZenith.rgb, smoothstep(0., .68, elevation));
  // A faint broad sheen on worn, dry aggregate; leave the direct lights intact.
  color.rgb += roadSky * (.024 + .035 * tracks) * grazing * grazing * (1. - roadWet);
  if (roadWet > .001) {
    float strength = roadDetail.x;
    float lights = roadZenith.a;
    float fresnel = .19 + .56 * grazing * grazing;
    float water = strength * fresnel * (.21 * roadWet + .79 * film);
    vec3 reflected = roadSky;
    if (strength > .7) {
      vec2 ripples = texture2D(roadNoise, roadPoint * vec2(.073, .26)).rg - .5;
      float nearEye = 1. - smoothstep(5., 17., length(vEyePosition.xyz - vPositionW));
      float ring = 0.;
      if (nearEye > 0.) ring = nearEye * roadRipple(vPositionW.xz, roadDetail.y);
      float roughness = .078 - .052 * pools;
      vec2 distortion = (ripples + .6 * stones.gb + .4 * patches.gb) * roughness;
      float height = clamp(elevation + distortion.y + .09 * ring, .008, 1.);
      reflected = mix(roadHorizon.rgb, roadZenith.rgb, smoothstep(0., .68, height));
      reflected *= 1. + .24 * patches.a + .42 * ripples.x;
      reflected += ring * vec3(.28, .34, .4);
      if (nearEye > 0. && lights > .01) {
        vec2 delta = rearAxle.xy - vPositionW.xz;
        float behind = dot(delta,rearAxle.zw);
        float acrossCar = abs(dot(delta,vec2(rearAxle.w,-rearAxle.z)));
        float lateral = (acrossCar-.65+distortion.x*2.)*5.2;
        float longitudinal = (behind-2.85)*1.25;
        float tail = exp2(-lateral*lateral-longitudinal*longitudinal);
        reflected += vec3(1.,.055,.024)*tail*lights*(1.15+ripples.g);
      }
      #ifdef WEBGL2
        vec3 across = normalize(roadDx * uvDy.y - roadDy * uvDx.y) * orientation;
        vec3 along = cross(across, roadUp);
        vec3 ray = vec3(-dot(viewDirectionW, across) + distortion.x,
                        -dot(viewDirectionW, along), height);
        float travel = (19. - sign(ray.x) * roadPoint.x) / max(.035, abs(ray.x));
        vec2 facade = vPositionW.xz + (across.xz * ray.x + along.xz * ray.y) * travel;
        reflected = roadSkyline(reflected, facade, height * travel, lights);
        if (lights > .001) {
          vec3 lamp = roadLamps(roadPoint, ray, .32 * (1. - pools));
          reflected += lamp * lights * (1.65 + 1.25 * ripples.y);
        }
      #endif
    }
    // Attenuate only the underlying asphalt. Preserve headlights, specular and
    // baked illumination; Babylon applies distance fog and image processing next.
    color.rgb += water * (reflected - .76 * finalDiffuse);
  }
#endif
`;

export class RoadShader extends MaterialPluginBase {
  time = 0;
  player?: WeatherCar;
  private readonly noise: RawTexture;
  private readonly horizon = Color3.Black();
  private readonly zenith = Color3.Black();
  private wetness = 0;
  private lights = 0;
  private strength = highlights.medium;

  constructor(asphalt: StandardMaterial) {
    super(asphalt, 'RoadShader', 200);
    this.noise = roadNoise(asphalt);
    this._enable(true);
  }

  update(
    horizon: Color3,
    zenith: Color3,
    wetness: number,
    lights: number,
    quality: Graphics['wetRoad']
  ) {
    this.horizon.copyFrom(horizon);
    this.zenith.copyFrom(zenith);
    this.wetness = wetness;
    this.lights = lights;
    this.strength = highlights[quality];
  }

  override getClassName() {
    return 'RoadShader';
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'roadHorizon', size: 4, type: 'vec4' },
        { name: 'roadZenith', size: 4, type: 'vec4' },
        { name: 'roadDetail', size: 2, type: 'vec2' },
        { name: 'rearAxle', size: 4, type: 'vec4' },
      ],
      fragment: `
        uniform vec4 roadHorizon;
        uniform vec4 roadZenith;
        uniform vec2 roadDetail;
        uniform vec4 rearAxle;
      `,
    };
  }

  override getSamplers(samplers: string[]) {
    samplers.push('roadNoise');
  }

  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateColor4('roadHorizon', this.horizon, this.wetness);
    buffer.updateColor4('roadZenith', this.zenith, this.lights);
    buffer.updateFloat2('roadDetail', this.strength, (this.time % 0.56) / 0.56);
    const car = this.player;
    if (car)
      buffer.updateFloat4(
        'rearAxle',
        car.x,
        car.z,
        Math.sin(car.yaw),
        Math.cos(car.yaw)
      );
    buffer.setTexture('roadNoise', this.noise);
  }

  override getCustomCode(shaderType: string) {
    if (shaderType !== 'fragment') return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: definitions,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: surface,
      CUSTOM_FRAGMENT_BEFORE_FOG: reflections,
    };
  }

  override dispose() {
    this.noise.dispose();
  }
}
