import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { SpotLight } from '@babylonjs/core/Lights/spotLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { createProjectedShadows, type LampPost } from './projected-shadows.ts';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Environment } from '@game/core';
import type { RoadGraph, Position } from '@game/content';
import { createRain, type WeatherCar } from '../effects/rain.ts';
import { addSky, addWater, roadLighting } from './bay-surfaces.ts';
import {
  flashIntensity,
  preset,
  type Graphics,
} from '../../settings/graphics.ts';
import type { SceneDetail } from './detail.ts';
import { lightScene } from './lighting.ts';
import { trackReflections } from './bay-reflections.ts';
import { RoadShader } from './road-shader.ts';
import { createSunShadows } from './sun-shadows.ts';
import { createLampGlow } from './lamp-glow.ts';

const ranges = { low: 300, medium: 460, high: 600 };
const shadows = { off: 0, low: 40, medium: 75, high: 145 };
const highlights = { low: 0.19, medium: 0.39, high: 0.5 };

type Lighting = Omit<Environment, 'grip' | 'thunder'>;

function smooth(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function createEnvironment(
  scene: Scene,
  asphalt: StandardMaterial,
  paint: StandardMaterial,
  stripe: StandardMaterial,
  posts: readonly LampPost[],
  fixtures: readonly Position[],
  detail: SceneDetail,
  graph: RoadGraph
) {
  lightScene(scene, 'bay');
  const track = trackReflections(graph, fixtures, detail);
  const glow = createLampGlow(scene, fixtures);
  const atmosphere = [addWater(scene), addSky(scene)];
  let time = 0;
  const rain = createRain(scene);
  const ambient = new HemisphericLight('sky', Vector3.Up(), scene);
  ambient.groundColor.set(0.46, 0.45, 0.54);
  ambient.specular.set(0, 0, 0);
  const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
  const shadowMap = createSunShadows(sun);
  const bearing = Vector3.Zero();
  const headlight = new SpotLight(
    'dipped beams',
    Vector3.Zero(),
    Vector3.Forward(),
    1.18,
    7,
    scene
  );
  headlight.range = 50;
  headlight.diffuse.set(1, 0.94, 0.81);
  headlight.specular.set(0.08, 0.08, 0.07);
  const { lamps, sheen } = roadLighting(scene);
  asphalt.lightmapTexture = lamps;
  asphalt.emissiveTexture = sheen;
  asphalt.useEmissiveAsIllumination = true;
  const road = new RoadShader(asphalt);
  const nightLights: [StandardMaterial, Color3][] = [];
  for (const [name, color] of Object.entries({
    'warm LED': '#ffb55d',
    'running lights': '#fff2cd',
    'bay circuit lettering': '#999999',
    'reflective amber': '#b36728',
    'service paint': '#ce8029',
  })) {
    const material = scene.getMaterialByName(name);
    if (material instanceof StandardMaterial)
      nightLights.push([material, Color3.FromHexString(color)]);
  }

  const project = createProjectedShadows(scene, posts);
  for (const mesh of scene.meshes) {
    if (
      mesh.material === asphalt ||
      mesh.material?.name === 'service concrete' ||
      mesh.material === paint ||
      mesh.material === stripe
    ) {
      headlight.includedOnlyMeshes.push(mesh);
    }
  }

  const night = Color3.FromHexString('#243457');
  const peach = Color3.FromHexString('#ffc39d');
  const day = Color3.FromHexString('#c2e9fa');
  const midnight = Color3.FromHexString('#090f29');
  const violet = Color3.FromHexString('#635093');
  const blue = Color3.FromHexString('#3685cc');
  const storm = Color3.FromHexString('#35405e');
  const zenith = Color3.Black();
  let last: Lighting | undefined;
  let lastDistance: Graphics['distance'] | undefined;
  let lastWetRoad: Graphics['wetRoad'] | undefined;
  let lastEnvironment: Graphics['environment'] | undefined;
  let lastFlash: number | undefined;
  let lights = 0;
  let shadowStrength = 0;

  function updateLight(
    { hour, wetness, clouds, downpour, storm: severity }: Lighting,
    { distance, wetRoad }: Graphics,
    lightning: number
  ) {
    const range = ranges[distance];
    const angle = ((hour - 12) * Math.PI) / 12;
    const height = Math.cos(angle);
    const daylight = smooth(-0.21, 0.1, height);
    const noon = smooth(0.14, 0.61, height);
    const cover = Math.max(wetness, clouds);
    lights = Math.max(1 - smooth(-0.05, 0.32, height), downpour * 0.7);
    shadowStrength = daylight * (1 - 0.65 * cover) * (1 - clouds * 0.85);
    bearing.set(-0.56 * Math.sin(angle), height + 0.08, 0.82).normalize();
    Color3.LerpToRef(peach, day, noon, scene.fogColor);
    Color3.LerpToRef(night, scene.fogColor, daylight, scene.fogColor);
    Color3.LerpToRef(violet, blue, noon, zenith);
    Color3.LerpToRef(midnight, zenith, daylight, zenith);
    Color3.LerpToRef(zenith, storm, cover * daylight * 0.85, zenith);
    Color3.LerpToRef(
      scene.fogColor,
      storm,
      daylight * (clouds * 0.3 + downpour * 0.3 + severity * 0.25),
      scene.fogColor
    );
    Color3.LerpToRef(zenith, midnight, severity * 0.65, zenith);
    Color3.LerpToRef(zenith, day, lightning * 0.45, zenith);
    Color3.LerpToRef(scene.fogColor, day, lightning * 0.28, scene.fogColor);
    detail.lighting.zenith.copyFrom(zenith);
    detail.lighting.horizon.copyFrom(scene.fogColor);
    detail.lighting.night = lights;
    scene.environmentIntensity =
      0.54 + daylight * (0.43 - 0.22 * cover) + lightning * 0.43;
    road.update(scene.fogColor, zenith, wetness, lights, wetRoad);
    for (const layer of atmosphere)
      layer
        .setColor3('horizon', scene.fogColor)
        .setColor3('zenith', zenith)
        .setVector3('sun', bearing)
        .setFloat('daylight', daylight * (1 - clouds * 0.95))
        .setFloat('wet', cover);
    scene.fogStart = range * (0.21 - downpour * 0.1);
    scene.fogEnd =
      range * (1 - 0.18 * wetness - 0.3 * downpour - 0.08 * severity);
    if (scene.activeCamera) scene.activeCamera.maxZ = range + 40;
    ambient.intensity =
      0.54 + 0.22 * daylight * (1 - severity) + lightning * 0.42;
    ambient.diffuse.set(0.61 + 0.19 * daylight, 0.7 + 0.15 * daylight, 1);
    sun.direction
      .set(-bearing.x, -Math.max(0.055, bearing.y), -bearing.z)
      .normalize();
    sun.diffuse.set(1, 0.73 + 0.22 * noon, 0.54 + 0.32 * noon);
    sun.intensity = daylight * (1.16 - 0.58 * wetness) * (1 - 0.8 * clouds);
    for (const [material, color] of nightLights)
      color.scaleToRef(0.18 + 0.82 * lights, material.emissiveColor);
    lamps.level = lights * (0.2 + 0.08 * wetness);
    const reflection = wetness * highlights[wetRoad];
    sheen.level = (reflection / highlights.medium) * (0.16 + 0.25 * daylight);
    asphalt.diffuseColor.set(0.77, 0.78, 0.82).scaleInPlace(1 - 0.48 * wetness);
    const shine = 0.045 + reflection;
    asphalt.specularColor.set(shine, shine, shine);
    asphalt.specularPower = 18 + wetness * 62;
    paint.emissiveColor.set(0.21 * lights, 0.15 * lights, 0.08 * lights);
    stripe.emissiveColor.set(0.15 * lights, 0.17 * lights, 0.2 * lights);
  }

  function updateEnvironment(
    light: Lighting,
    dt: number,
    {
      graphics,
      flashes,
    }: { graphics: Graphics; flashes: keyof typeof flashIntensity },
    cars: readonly WeatherCar[],
    showParticles = true
  ) {
    const { hour, wetness, clouds, downpour, storm } = light;
    const lightning = light.lightning * flashIntensity[flashes];
    // Several display frames can share one server snapshot or a paused clock.
    if (
      hour !== last?.hour ||
      wetness !== last.wetness ||
      clouds !== last.clouds ||
      downpour !== last.downpour ||
      storm !== last.storm ||
      lightning !== lastFlash ||
      graphics.distance !== lastDistance ||
      graphics.wetRoad !== lastWetRoad ||
      graphics.environment !== lastEnvironment
    ) {
      updateLight(light, graphics, lightning);
      lastFlash = lightning;
      glow(lights, wetness, graphics.environment !== 'low');
      lastEnvironment = graphics.environment;
      last = light;
      lastDistance = graphics.distance;
      lastWetRoad = graphics.wetRoad;
    }
    detail.update(graphics);
    time += dt;
    road.time = time;
    for (const layer of atmosphere) layer.setFloat('time', time);
    detail.runningLights = lights;
    detail.wetness = wetness;
    const player = cars[0];
    road.player = player;
    track(player);
    const mappedRadius = shadowMap(graphics.shadows, player, shadowStrength);
    headlight.intensity = player ? lights * (4.8 + wetness * 2) : 0;
    if (player && headlight.intensity > 0) {
      const dx = Math.sin(player.yaw),
        dz = Math.cos(player.yaw);
      headlight.position.set(
        player.x + dx * 1.72,
        player.y + 1.12,
        player.z + dz * 1.72
      );
      headlight.direction.set(dx, -0.083, dz).normalize();
    }
    project(
      sun.direction,
      shadows[graphics.shadows],
      shadowStrength,
      cars,
      mappedRadius
    );
    rain(dt, wetness, graphics, cars, downpour, showParticles);
  }
  updateEnvironment(
    { hour: 17.4, wetness: 0, clouds: 0, downpour: 0, storm: 0, lightning: 0 },
    0,
    { graphics: preset('medium'), flashes: 'normal' },
    []
  );
  return updateEnvironment;
}
