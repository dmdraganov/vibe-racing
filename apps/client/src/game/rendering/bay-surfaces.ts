import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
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

export function addSky(scene: Scene) {
  const sky = new ShaderMaterial(
    'sky',
    scene,
    {
      vertexSource: `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 ray;
      void main() {
        ray = position;
        gl_Position = (worldViewProjection * vec4(position,1.)).xyww;
      }`,
      fragmentSource: `
      precision highp float;
      varying vec3 ray;
      uniform vec3 horizon, zenith, sun;
      uniform float daylight, wet;
      uniform sampler2D clouds;
      void main() {
        vec3 dir = normalize(ray);
        float h = max(0.,dir.y);
        float d = length(dir-sun);
        vec3 sky = mix(horizon, zenith, smoothstep(0.,.68,h));
        float dusk = 1.-smoothstep(.15,.55,sun.y);
        sky += daylight * dusk * vec3(.23,.05,.13) * smoothstep(.0,.13,h) * (1.-smoothstep(.13,.5,h));
        sky += daylight * vec3(.36,.19,.06) * exp(-6.*d);
        sky = mix(sky, vec3(1.,.98,.83),daylight * (1.-smoothstep(.047,.051,d)));
        vec2 uv = dir.xz / (h+.08) * vec2(.09,.16);
        float cloud = texture2D(clouds,uv).r;
        cloud = cloud*.7 + texture2D(clouds,uv*2.7).g*.3;
        float cover = smoothstep(.53-.15*wet,.97-.09*wet,cloud) * smoothstep(.02,.18,h);
        vec3 shade = mix(horizon*vec3(1.,.93,.89), zenith*.72,wet);
        sky = mix(sky,shade,cover*(.45+.48*wet));
        gl_FragColor = vec4(sky,1.);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: [
        'worldViewProjection',
        'horizon',
        'zenith',
        'sun',
        'daylight',
        'wet',
      ],
      samplers: ['clouds'],
    }
  );
  sky.backFaceCulling = false;
  const clouds = surface(scene, 'cloud cover', 512, 512, (ctx) => {
    const random = noise(829);
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, 512, 512);
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 580; i++) {
      const x = random() * 512,
        y = random() * 512,
        radius = 8 + random() * 54;
      const puff = ctx.createRadialGradient(x, y, 0, x, y, radius);
      puff.addColorStop(0, '#ffffff40');
      puff.addColorStop(1, '#ffffff00');
      ctx.fillStyle = puff;
      for (const dx of [-512, 0, 512])
        for (const dy of [-512, 0, 512]) {
          ctx.setTransform(1, 0, 0, 1, dx, dy);
          ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
        }
    }
  });
  clouds.wrapU = clouds.wrapV = Texture.WRAP_ADDRESSMODE;
  sky.setTexture('clouds', clouds);
  const dome = CreateBox('bay sky', { size: 200 }, scene);
  dome.material = sky;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  return sky;
}
