import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { DistrictId, Position } from '@game/content';
import type { RoadWorld } from '@game/core';
import type { Finish, PlaceBox } from './bay-environment.ts';
import { serviceConcrete, surface } from './bay-surfaces.ts';
import type { SceneDetail } from './detail.ts';
import { localPosition } from './road-placement.ts';
import { worldMaterial } from './world-materials.ts';

const colors = {
  coast: '#299eaa',
  center: '#628bb3',
  port: '#b04a34',
  outskirts: '#ed842b',
  mountains: '#658470',
} satisfies Record<DistrictId, string>;

function badge(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#ffb34e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#191f30';
  ctx.fillRect(9, 9, 238, 238);
  ctx.translate(128, 128);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#ffc078';
  ctx.fillRect(-15, -45, 30, 120);
  ctx.beginPath();
  ctx.arc(0, -49, 48, 0, Math.PI * 2);
  ctx.arc(0, 75, 23, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#191f30';
  ctx.fillRect(-21, -98, 42, 57);
  ctx.beginPath();
  ctx.arc(0, 75, 10, 0, Math.PI * 2);
  ctx.fill();
}

export function addServices(
  scene: Scene,
  world: RoadWorld,
  box: PlaceBox,
  material: Finish,
  detail: SceneDetail
) {
  const slab = material('service concrete', '#9d9792', 0.06);
  slab.diffuseTexture = serviceConcrete(scene);
  const metal = worldMaterial(
    material('service steel', '#32384a', 0.12),
    'metal'
  );
  const paint = material('service paint', '#ffbc49');
  const glass = worldMaterial(
    material('service windows', '#59758d', 0.3),
    'glass',
    detail
  );
  const rust = worldMaterial(material('service cargo', '#994739'), 'cargo');
  const sign = material('service sign', '#ffffff');
  sign.diffuseTexture = surface(scene, 'wrench', 256, 256, badge);
  sign.emissiveTexture = sign.diffuseTexture;
  sign.emissiveColor.set(0.65, 0.65, 0.65);
  // All sites share the same LOD files. Keep the fallback in world coordinates
  // so even the lift posts and bench match the simulation during loading.
  const shell = new TransformNode('service shell', scene);
  const cladding = material('workshop cladding', '#32384a', 0.12);
  for (const {
    position,
    halfExtents: [hx, hy, hz],
    rotation,
    pitch,
  } of world.serviceWalls) {
    box(
      'workshop wall',
      position,
      [2 * hx, 2 * hy, 2 * hz],
      cladding,
      shell,
      rotation,
      0,
      pitch
    );
  }
  const sites = world.repairStations.map((station) => {
    const {
      district,
      position: [, y],
      rotation,
      halfWidth,
      halfDepth,
    } = station;
    const position = localPosition(station);
    // Keep the apron in the same static material batches as the road.
    function part(
      name: string,
      dx: number,
      dy: number,
      dz: number,
      size: Position,
      finish: typeof slab,
      yaw = 0
    ) {
      box(name, position(dx, dy, dz), size, finish, undefined, rotation + yaw);
    }
    const height = Math.max(2, y + 2);
    part('service foundation', 4.5, -height / 2, 0, [30, height, 30], slab);
    // Landmark details stay behind the physical boundaries of each apron.
    for (const side of [-1, 1]) {
      const flank = 4.5 + side * 12;
      if (district === 'port') {
        for (let row = 0; row < (side < 0 ? 2 : 1); row++) {
          const wall = row ? metal : rust;
          part(
            'parts container',
            flank,
            1.3 + row * 2.6,
            10,
            [5, 2.6, 8],
            wall
          );
          for (let rib = -2; rib <= 2; rib++) {
            part(
              'container rib',
              flank + rib,
              1.3 + row * 2.6,
              6,
              [0.1, 2.5, 0.12],
              metal
            );
          }
        }
      } else if (district === 'center') {
        part('glass annex', flank, 2, 10, [5.9, 4, 9], glass);
        part('annex roof', flank, 4, 10, [6, 0.28, 9.5], metal);
        for (let i = -2; i <= 2; i++) {
          part(
            'window frame',
            flank + i * 1.44,
            2,
            5.48,
            [0.1, 4, 0.12],
            metal
          );
        }
      } else if (district === 'mountains') {
        for (let step = 0; step < 3; step++) {
          part(
            'retaining wall',
            flank,
            0.65 + step * 1.3,
            10 + step,
            [6, 1.3, 9],
            step % 2 ? metal : slab
          );
        }
      } else if (district === 'outskirts') {
        part('parts shelter', flank, 3.2, 10, [5.8, 0.3, 9], rust);
        for (const offset of [-2.5, 2.5]) {
          part(
            'shelter post',
            flank + offset,
            1.55,
            6,
            [0.17, 3.1, 0.17],
            metal
          );
        }
        for (let i = 0; i < 3; i++) {
          part('parts locker', flank + i - 1, 1, 8, [0.94, 2, 1], metal);
          part(
            'locker handle',
            flank + i - 0.7,
            1,
            7.48,
            [0.05, 0.35, 0.08],
            paint
          );
        }
      }
    }
    for (const side of [-1, 1]) {
      part(
        'repair stripe',
        side * halfWidth,
        0.013,
        0,
        [0.18, 0.02, halfDepth * 2],
        paint
      );
      part(
        'repair stripe',
        0,
        0.013,
        side * halfDepth,
        [halfWidth * 2, 0.02, 0.18],
        paint
      );
      for (let i = 0; i < 8; i++) {
        part(
          'repair hatch',
          side * (halfWidth + 0.55),
          0.013,
          i - 3.5,
          [0.19, 0.02, 0.94],
          paint,
          side * 0.68
        );
      }
      for (const dz of [-9, -11]) {
        part(
          'entry arrow',
          side * 0.56,
          0.014,
          dz,
          [1.45, 0.02, 0.22],
          paint,
          side * 0.57
        );
      }
    }
    for (const dx of [-5, 5, 15]) {
      part('expansion joint', dx, 0.004, -5, [0.035, 0.006, 20], metal);
    }
    // The pylon stands outside the side barrier. Its faces point along the road.
    part('service post', -10.9, 3.4, -12, [0.48, 6.8, 0.48], metal);
    part('service beacon', -10.9, 7.6, -12, [0.52, 3.6, 3.6], metal);
    for (const side of [-1, 1]) {
      part(
        'service wrench',
        -10.9 + side * 0.28,
        7.6,
        -12,
        [3.4, 3.4, 0.05],
        sign,
        (side * Math.PI) / 2
      );
    }
    const root = new TransformNode(`service ${district}`, scene);
    root.position.set(...position(4.5, 0, 10));
    root.rotation.y = rotation;
    box('roof', position(4.5, 5.5, 10), [18, 1, 10], paint, shell, rotation);
    return { root, color: Color3.FromHexString(colors[district]) };
  });
  void import('./workshop.ts')
    .then(({ loadWorkshops }) =>
      loadWorkshops(scene, sites, world.serviceModels, detail, shell)
    )
    .catch(() => {
      if (!scene.isDisposed)
        console.warn('Не удалось загрузить модель автосервиса');
    });
}
