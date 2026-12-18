import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { SpotLight } from '@babylonjs/core/Lights/spotLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { createProjectedShadows, type LampPost } from './projected-shadows.ts';
import type { Scene } from '@babylonjs/core/scene.js';
import { createRain, type WeatherCar } from '../effects/rain.ts';
import { addSky, roadLighting } from './bay-surfaces.ts';

const presets = {
  low: { range: 300, shadows: 0, density: 0.22 },
  medium: { range: 460, shadows: 75, density: 0.55 },
  high: { range: 600, shadows: 145, density: 1 },
};

function smooth(from: number, to: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

export function createEnvironment(
  scene: Scene,
  asphalt: StandardMaterial,
  paint: StandardMaterial,
  stripe: StandardMaterial,
  posts: readonly LampPost[]
) {
  const sky = addSky(scene);
  const rain = createRain(scene);
  const ambient = new HemisphericLight('sky', Vector3.Up(), scene);
  ambient.groundColor.set(0.46, 0.45, 0.54);
  const sun = new DirectionalLight('sun', new Vector3(0, -1, 0), scene);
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
  const nightLights: [StandardMaterial, Color3][] = [];
  for (const [name, color] of Object.entries({
    'warm LED': '#ffb55d',
    'office windows': '#b47042',
    'running lights': '#fff2cd',
    'bay circuit lettering': '#999999',
    'reflective amber': '#b36728',
  })) {
    const material = scene.getMaterialByName(name);
    if (material instanceof StandardMaterial)
      nightLights.push([material, Color3.FromHexString(color)]);
  }

  const project = createProjectedShadows(scene, posts);
  for (const mesh of scene.meshes) {
    if (
      mesh.material === asphalt ||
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
  function updateEnvironment(
    hour: number,
    wetness: number,
    dt: number,
    quality: keyof typeof presets,
    cars: readonly WeatherCar[],
    particles = true
  ) {
    const { range, shadows, density } = presets[quality];
    const angle = ((hour - 12) * Math.PI) / 12;
    const height = Math.cos(angle);
    const daylight = smooth(-0.21, 0.1, height);
    const noon = smooth(0.14, 0.61, height);
    const lights = 1 - smooth(-0.05, 0.32, height);
    const player = cars[0];
    bearing.set(-0.56 * Math.sin(angle), height + 0.08, 0.82).normalize();
    Color3.LerpToRef(peach, day, noon, scene.fogColor);
    Color3.LerpToRef(night, scene.fogColor, daylight, scene.fogColor);
    Color3.LerpToRef(violet, blue, noon, zenith);
    Color3.LerpToRef(midnight, zenith, daylight, zenith);
    Color3.LerpToRef(zenith, storm, wetness * daylight * 0.85, zenith);
    sky
      .setColor3('horizon', scene.fogColor)
      .setColor3('zenith', zenith)
      .setVector3('sun', bearing)
      .setFloat('daylight', daylight)
      .setFloat('wet', wetness);
    scene.fogStart = range * 0.21;
    scene.fogEnd = range * (1 - 0.18 * wetness);
    if (scene.activeCamera) scene.activeCamera.maxZ = range + 40;
    ambient.intensity = 0.67 + 0.2 * daylight;
    ambient.diffuse.set(0.61 + 0.19 * daylight, 0.7 + 0.15 * daylight, 1);
    sun.direction
      .set(-bearing.x, -Math.max(0.055, bearing.y), -bearing.z)
      .normalize();
    sun.diffuse.set(1, 0.73 + 0.22 * noon, 0.54 + 0.32 * noon);
    sun.intensity = daylight * (1.16 - 0.58 * wetness);
    if (player) {
      const dx = Math.sin(player.yaw),
        dz = Math.cos(player.yaw);
      headlight.position.set(
        player.x + dx * 1.72,
        player.y + 1.12,
        player.z + dz * 1.72
      );
      headlight.direction.set(dx, -0.083, dz).normalize();
    }
    project(sun.direction, shadows, daylight * (1 - 0.65 * wetness), cars);
    headlight.intensity = player ? lights * (4.8 + wetness * 2) : 0;
    for (const [material, color] of nightLights)
      color.scaleToRef(0.18 + 0.82 * lights, material.emissiveColor);
    lamps.level = lights * (0.24 + 0.17 * wetness);
    sheen.level = wetness * (0.16 + 0.25 * daylight);
    asphalt.diffuseColor.set(0.77, 0.78, 0.82).scaleInPlace(1 - 0.48 * wetness);
    const shine = 0.045 + wetness * (quality === 'low' ? 0.19 : 0.39);
    asphalt.specularColor.set(shine, shine, shine);
    asphalt.specularPower = 18 + wetness * 62;
    paint.emissiveColor.set(0.21 * lights, 0.15 * lights, 0.08 * lights);
    stripe.emissiveColor.set(0.15 * lights, 0.17 * lights, 0.2 * lights);
    rain(dt, particles ? wetness : 0, density, cars);
  }
  updateEnvironment(17.4, 0, 0, 'medium', []);
  return updateEnvironment;
}
