import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Scene } from '@babylonjs/core/scene.js';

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
          (random() + random() - 1) * 62 +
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

export function waterSurface(scene: Scene) {
  const map = surface(scene, 'wind ripples', 512, 512, (ctx) => {
    const random = noise(65);
    ctx.fillStyle = '#bad6de';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 4200; i++) {
      ctx.fillStyle = i % 3 ? '#466b8959' : '#fff3cfaa';
      ctx.fillRect(
        random() * 512,
        random() * 512,
        3 + random() * 34,
        random() * 3
      );
    }
  });
  map.wrapU = map.wrapV = Texture.WRAP_ADDRESSMODE;
  map.uScale = map.vScale = 32;
  return map;
}

export function addSunset(scene: Scene, sky: StandardMaterial) {
  sky.disableLighting = true;
  sky.emissiveColor = Color3.White();
  sky.backFaceCulling = false;
  sky.fogEnabled = false;
  sky.diffuseTexture = surface(scene, 'sunset panorama', 4096, 1024, (ctx) => {
    const random = noise(829);
    const gradient = ctx.createLinearGradient(0, 0, 0, 800);
    gradient.addColorStop(0, '#403a75');
    gradient.addColorStop(0.54, '#7867ae');
    gradient.addColorStop(0.77, '#cf88a8');
    gradient.addColorStop(0.91, '#ffb08d');
    gradient.addColorStop(0.96, '#ffdbab');
    gradient.addColorStop(1, '#d99ba0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 4096, 1024);
    const glow = ctx.createRadialGradient(1710, 695, 22, 1710, 695, 320);
    glow.addColorStop(0, '#fff7b9');
    glow.addColorStop(0.28, '#ffbf7299');
    glow.addColorStop(1, '#ff8b6700');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 4096, 1024);
    ctx.fillStyle = '#fffde2';
    ctx.beginPath();
    ctx.arc(1710, 695, 26, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 85; i++) {
      const x = random() * 4096,
        y = 440 + random() * 304;
      const scale = (770 - y) / 220;
      for (let j = 0; j < 14; j++) {
        const dx = (random() - 0.5) * 225 * scale;
        ctx.fillStyle = j < 4 ? '#ffe4b83a' : '#854a871c';
        ctx.beginPath();
        ctx.ellipse(
          x + dx,
          y - random() * 12 * scale,
          8 + random() * 75 * scale,
          1 + random() * 6 * scale,
          -0.025,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
    for (let layer = 0; layer < 2; layer++) {
      ctx.fillStyle = layer ? '#be8699' : '#da9598';
      ctx.beginPath();
      ctx.moveTo(0, 790);
      for (let x = 0; x <= 4100; x += 10) {
        const height =
          (0.5 + 0.5 * Math.sin(x * 0.019 + layer * 2)) *
          (18 + 9 * Math.sin(x * 0.043) + random() * 6);
        ctx.lineTo(x, 770 - height * (layer ? 0.57 : 1));
      }
      ctx.lineTo(4100, 790);
      ctx.fill();
    }
  });
  // Wrap the horizon around the camera, keeping the sun at a fixed bearing.
  const dome = new Mesh('bay sky', scene);
  const vertices = new VertexData();
  const positions: number[] = [],
    indices: number[] = [],
    uvs: number[] = [];
  for (let i = 0; i <= 96; i++) {
    const angle = (i / 96 - 0.5) * 2 * Math.PI;
    const x = 400 * Math.sin(angle),
      z = 400 * Math.cos(angle);
    positions.push(x, -157, z, x, 471, z);
    uvs.push(i / 96, 0, i / 96, 1);
    const k = 2 * i;
    if (i < 96) indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  vertices.positions = positions;
  vertices.indices = indices;
  vertices.uvs = uvs;
  vertices.applyToMesh(dome);
  dome.material = sky;
  dome.infiniteDistance = true;
  dome.isPickable = false;
}
