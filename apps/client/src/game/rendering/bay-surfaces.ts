import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { skyShader, waterShader } from './bay-atmosphere.ts';

// Bake once per scene; identical grain and clouds for every player.
function noise(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function surface(
  scene: Scene,
  name: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const map = new DynamicTexture(name, canvas, scene, true);
  map.anisotropicFilteringLevel = 1;
  map.update();
  return map;
}

export function serviceConcrete(scene: Scene) {
  return surface(scene, 'brushed concrete', 512, 512, (ctx) => {
    const random = noise(32);
    const data = ctx.createImageData(512, 512);
    for (let i = 0; i < data.data.length; i += 4) {
      const shade = 182 + (random() + random() - 1) * 55;
      data.data[i] = shade;
      data.data[i + 1] = shade;
      data.data[i + 2] = shade + 7;
      data.data[i + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    ctx.fillStyle = '#171a2940';
    for (let i = 1; i < 6; i++) ctx.fillRect(0, (i * 512) / 6, 512, 1);
  });
}

export function roadSurface(scene: Scene) {
  const map = surface(scene, 'bitumen', 1024, 1024, (ctx) => {
    const random = noise(74);
    const data = ctx.createImageData(1024, 1024);
    for (let x = 0; x < 1024; x++) {
      const lane = Math.abs(x - 512);
      const wear = Math.abs(Math.abs(lane - 230) - 59);
      const base =
        78 +
        random() * 5 -
        16 * Math.exp((-wear * wear) / 460) -
        Math.max(0, lane - 440) * 0.55;
      for (let y = 0; y < 1024; y++) {
        const i = (y * 1024 + x) * 4;
        const value =
          base +
          (random() + random() - 1) * 39 +
          3 * Math.sin(x * 0.09 + Math.sin((y * Math.PI) / 128));
        data.data[i] = value;
        data.data[i + 1] = value + 4;
        data.data[i + 2] = value + 14;
        data.data[i + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    ctx.fillStyle = '#25263955';
    for (const x of [44, 511, 979]) ctx.fillRect(x, 0, 2, 1024);
    for (let i = 0; i < 560; i++) {
      ctx.fillStyle = i % 2 ? '#171a2926' : '#ffe6c017';
      ctx.fillRect(
        random() * 1024,
        random() * 1024,
        random() * 2,
        random() * 62
      );
    }
  });
  map.wrapV = Texture.WRAP_ADDRESSMODE;
  map.anisotropicFilteringLevel = 2;
  return map;
}

const weatherMaps = new WeakMap<Scene, RawTexture>();

// Periodic value noise. Bake the octaves once, including slopes for the water,
// so every draw can use filtered lookups even at grazing angles.
export function waterSurface(scene: Scene) {
  const cached = weatherMaps.get(scene);
  if (cached) return cached;

  const size = 256;
  const random = noise(829);
  const field = new Float32Array(size * size);
  let amplitude = 0.48;
  for (let cells = 5; cells < size; cells *= 2) {
    const grid = Float32Array.from({ length: cells * cells }, random);
    for (let y = 0; y < size; y++) {
      const v = (y * cells) / size;
      const row = Math.floor(v);
      const next = ((row + 1) % cells) * cells;
      const fy = v - row;
      const ty = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const u = (x * cells) / size;
        const col = Math.floor(u);
        const right = (col + 1) % cells;
        const fx = u - col;
        const tx = fx * fx * (3 - 2 * fx);
        const a =
          grid[row * cells + col]! * (1 - tx) + grid[row * cells + right]! * tx;
        const b = grid[next + col]! * (1 - tx) + grid[next + right]! * tx;
        const i = y * size + x;
        field[i] = field[i]! + (a + (b - a) * ty - 0.5) * amplitude;
      }
    }
    amplitude *= 0.6;
  }

  const pixels = new Uint8ClampedArray(size * size * 4);
  const at = (x: number, y: number) =>
    field[(y & (size - 1)) * size + (x & (size - 1))]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      pixels[i] = 128 + (at(x + 2, y) - at(x - 2, y)) * 820;
      pixels[i + 1] = 128 + (at(x, y + 2) - at(x, y - 2)) * 820;
      pixels[i + 2] = 128 + at(x, y) * 255;
      pixels[i + 3] = random() < 0.002 ? 80 + random() * 175 : 0;
    }
  }
  const map = RawTexture.CreateRGBATexture(
    new Uint8Array(pixels.buffer),
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  map.name = 'bay slopes, cloud density and stars';
  map.wrapU = map.wrapV = Texture.WRAP_ADDRESSMODE;
  map.anisotropicFilteringLevel = 1;
  weatherMaps.set(scene, map);
  return map;
}

// Separate maps keep lamp pools and wet highlights independent of rain particles.
export function roadLighting(scene: Scene) {
  const lamps = surface(scene, 'sodium pools', 256, 512, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 256, 512);
    for (const x of [30, 226]) {
      ctx.setTransform(1, 0, 0, 1.42, x, 256);
      const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 148);
      pool.addColorStop(0, '#ffb363');
      pool.addColorStop(0.52, '#955126');
      pool.addColorStop(1, '#00000000');
      ctx.fillStyle = pool;
      ctx.fillRect(-148, -148, 296, 296);
    }
  });
  lamps.wrapV = Texture.WRAP_ADDRESSMODE;
  lamps.vScale = 14 / 32;
  lamps.vOffset = 5 / 32;
  const sheen = surface(scene, 'water in wheel tracks', 512, 512, (ctx) => {
    const random = noise(492);
    const image = ctx.createImageData(512, 512);
    for (let y = 0; y < 512; y++) {
      const ripple = random() * 0.48 + 0.52;
      for (let x = 0; x < 512; x++) {
        const distance =
          Math.abs(Math.abs(x - 256) - 115) -
          30 +
          4 * Math.sin(y * 0.098 + x * 0.06);
        const track = Math.exp((-distance * distance) / 135);
        const v = (28 + track * 176) * ripple * (0.6 + random() * 0.6);
        const i = (y * 512 + x) * 4;
        image.data[i] = v * 0.72;
        image.data[i + 1] = v * 0.86;
        image.data[i + 2] = v;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  });
  sheen.wrapV = Texture.WRAP_ADDRESSMODE;
  return { lamps, sheen };
}

const skyUniforms = [
  'worldViewProjection',
  'horizon',
  'zenith',
  'sun',
  'daylight',
  'wet',
  'time',
];

export function addSky(scene: Scene) {
  const sky = new ShaderMaterial('sky', scene, skyShader, {
    attributes: ['position'],
    uniforms: [...skyUniforms],
    samplers: ['weatherMap'],
  });
  sky.backFaceCulling = false;
  sky.setTexture('weatherMap', waterSurface(scene));
  const dome = CreateBox('bay sky', { size: 200 }, scene);
  dome.material = sky;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.applyFog = false;
  return sky;
}

export function addWater(scene: Scene) {
  const water = new ShaderMaterial('bay water', scene, waterShader, {
    attributes: ['position'],
    uniforms: [...skyUniforms, 'world', 'cameraPosition'],
    samplers: ['weatherMap'],
  });
  water.setTexture('weatherMap', waterSurface(scene));
  const bay = CreateGround('bay horizon', { width: 3000, height: 3000 }, scene);
  bay.position.y = -1.5;
  bay.material = water;
  bay.isPickable = false;
  bay.freezeWorldMatrix();
  return water;
}
