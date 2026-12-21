import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Graphics } from '../../settings/graphics.ts';

const density = { off: 0, low: 0.22, medium: 0.55, high: 1 };

export type WeatherCar = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  velocityX: number;
  velocityZ: number;
};

// One static buffer. Each quad stores three random seeds, a corner and an
// emitter index. The rain volume wraps in world space around the viewer.
export function createRain(scene: Scene) {
  const mesh = new Mesh('rain and wheel spray', scene);
  const data = new VertexData();
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = [];
  for (let emitter = -1; emitter < 4; emitter++) {
    const count = emitter < 0 ? 2400 : 112;
    for (let i = 0; i < count; i++) {
      const base = positions.length / 3;
      const a = Math.random(),
        b = Math.random();
      for (let j = 0; j < 4; j++) positions.push(a, b, emitter + i / count);
      uvs.push(-1, -1, 1, -1, 1, 1, -1, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  data.positions = positions;
  data.uvs = uvs;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.alphaIndex = 10;
  const material = new ShaderMaterial(
    'precipitation',
    scene,
    {
      vertexSource: `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 view, projection;
      uniform vec3 eye;
      uniform float time, density, spray, smoke, wet, downpour;
      uniform vec4 cars[4];
      uniform float speeds[4];
      uniform float slips[4];
      varying vec2 corner;
      varying float opacity;
      void main() {
        float id = floor(position.z);
        float seed = fract(position.z);
        corner = uv;
        opacity=0.;
        vec3 p;
        vec2 size;
        if (id < 0.) {
          if (seed >= density || wet <= 0.) {
            gl_Position=vec4(2.,2.,2.,1.);
            return;
          }
          vec3 volume=vec3(40.,12.,40.);
          vec3 origin=vec3(position.x,fract(seed*37.),position.y)*volume + vec3(2.,-19.,0.)*time;
          p=eye + mod(origin-eye+volume*.5,volume)-volume*.5;
          float distanceToEye=length(p-eye);
          opacity=(.33+.18*downpour)*wet*smoothstep(1.3,4.,distanceToEye)*(1.-smoothstep(13.,20.,distanceToEye));
          size=vec2(.009+.001*distanceToEye,.11+position.x*.14+.1*downpour);
        } else {
          int index=int(id);
          vec4 car=cars[index];
          float speed=speeds[index];
          float drift=slips[index];
          float mist=seed < spray ? wet : 0.;
          float dust=seed < smoke ? (1.-wet)*smoothstep(.4,1.,drift) : 0.;
          if (mist+dust <= 0. || abs(speed) <= .6) {
            gl_Position=vec4(2.,2.,2.,1.);
            return;
          }
          float force=smoothstep(.6,24.,abs(speed));
          float age=fract(time*(3.1+.6*position.x)+position.y);
          vec2 dir=vec2(sin(car.w),cos(car.w))*sign(speed);
          float side=position.x<.5 ? -1. : 1.;
          p=car.xyz;
          p.xz+=side*vec2(dir.y,-dir.x)*(.73+age*(.16+drift*.55+fract(seed*17.)*.8))
                -dir*(1.22+age*(.5+min(abs(speed)*.13,5.)));
          p.y+=.08+age*(1.-age)*(.4+2.*fract(position.x*2.))*force;
          size=vec2(.045+.24*age,.028+.11*age)*force;
          p.y+=dust*age*.45;
          size+=vec2(.34,.26)*dust*age*force;
          opacity=((.37+.21*drift)*mist+.18*dust)*(1.-age)*force;
        }
        vec4 v=view*vec4(p,1.);
        v.xy+=uv*size;
        if (id<0.) v.x-=uv.y*(.019+.05*downpour);
        gl_Position=projection*v;
      }`,
      fragmentSource: `
      precision highp float;
      varying vec2 corner;
      varying float opacity;
      void main() {
        gl_FragColor=vec4(.76,.87,1.,opacity*max(0.,1.-dot(corner,corner)));
      }`,
    },
    {
      attributes: ['position', 'uv'],
      uniforms: [
        'view',
        'projection',
        'time',
        'eye',
        'density',
        'spray',
        'smoke',
        'wet',
        'downpour',
        'cars',
        'speeds',
        'slips',
      ],
      needAlphaBlending: true,
    }
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  const poses = new Array<number>(16).fill(0);
  const speeds = new Array<number>(4).fill(0);
  const slips = new Array<number>(4).fill(0);
  let time = 0;
  return (
    dt: number,
    wet: number,
    graphics: Graphics,
    cars: readonly WeatherCar[],
    downpour: number,
    showParticles: boolean
  ) => {
    const camera = scene.activeCamera;
    const smoke = density[graphics.particles];
    if (!camera || !showParticles || (wet <= 0 && !smoke)) {
      mesh.setEnabled(false);
      return;
    }
    time += dt;
    let active = wet > 0;
    for (let i = 0; i < 4; i++) {
      const car = cars[i];
      speeds[i] = 0;
      if (!car) continue;
      const sin = Math.sin(car.yaw),
        cos = Math.cos(car.yaw);
      speeds[i] =
        car.velocityX * sin + car.velocityZ * cos < 0 ? -car.speed : car.speed;
      slips[i] = Math.min(
        1,
        Math.abs(car.velocityX * cos - car.velocityZ * sin) / 8
      );
      if (slips[i]! > 0.4 && car.speed > 0.6) active = true;
      poses[i * 4] = car.x;
      poses[i * 4 + 1] = car.y;
      poses[i * 4 + 2] = car.z;
      poses[i * 4 + 3] = car.yaw;
    }
    mesh.setEnabled(active);
    if (!active) return;
    material
      .setVector3('eye', camera.position)
      .setFloat('time', time)
      .setFloat('wet', wet)
      .setFloat('downpour', downpour)
      .setFloat('density', density[graphics.rain])
      .setFloat('spray', density[graphics.spray])
      .setFloat('smoke', smoke)
      .setArray4('cars', poses)
      .setFloats('slips', slips)
      .setFloats('speeds', speeds);
  };
}
