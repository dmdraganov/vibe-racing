import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { RoadWorld } from '@game/core';
import type { PlaceBox, Finish } from './bay-environment.ts';
import { surface } from './bay-surfaces.ts';
import { localPosition, straightLength } from './road-placement.ts';
import { worldMaterial } from './world-materials.ts';

export function addStartStraight(
  scene: Scene,
  world: RoadWorld,
  place: PlaceBox,
  material: Finish
) {
  const start = world.route.at(0);
  const position = localPosition(start);
  const box: PlaceBox = (
    name,
    offset,
    size,
    finish,
    parent,
    yaw = 0,
    roll,
    pitch
  ) =>
    place(
      name,
      position(...offset),
      size,
      finish,
      parent,
      start.rotation + yaw,
      roll,
      pitch
    );
  const half = world.area.roadWidth / 2;
  const steel = worldMaterial(
    material('powder coat', '#283048', 0.15),
    'metal'
  );
  const alloy = worldMaterial(material('aluminium', '#9da1af', 0.24), 'metal');
  const white = material('enamel', '#fff2dd');
  const sunset = ['#ffc778', '#ff866c', '#ed518a'].map((color, index) => {
    const paint = material(`sunset ${index}`, color);
    paint.emissiveColor = Color3.FromHexString(color).scale(0.39);
    return paint;
  });
  const light = material('warm LED', '#ffddac');
  light.emissiveColor = Color3.FromHexString('#ffbc68');
  for (const spawn of world.spawnPoints) {
    const slot = localPosition(spawn);
    place(
      'grid line',
      slot(0, 0.015, 2.35),
      [2.65, 0.01, 0.13],
      white,
      undefined,
      spawn.rotation
    );
    for (const edge of [-1, 1])
      place(
        'grid corner',
        slot(edge * 1.27, 0.015, 1.91),
        [0.11, 0.01, 0.88],
        white,
        undefined,
        spawn.rotation
      );
  }
  const length = straightLength(world.area.road, start);
  const mid = length / 2;
  for (const side of [-1, 1]) {
    const tower = side * (half + 0.98);
    for (const dz of [-0.65, 0.65]) {
      box('gantry upright', [tower, 2.85, dz], [0.92, 5.7, 0.38], steel);
      box(
        'gantry edge',
        [tower - side * 0.36, 2.8, dz - 0.2],
        [0.065, 5.55, 0.05],
        light
      );
    }
    box('footing', [tower, 0.69, 0], [1.5, 1.38, 1.94], alloy);
    for (let i = 0; i < 5; i++) {
      box(
        'truss',
        [tower, 1.78 + i * 0.8, 0],
        [0.34, 0.16, 1.48],
        alloy,
        undefined,
        0,
        0,
        (i % 2 ? 1 : -1) * 0.56
      );
    }
    for (const [i, paint] of sunset.entries()) {
      box(
        'tower livery',
        [tower, 2.1 + i * 0.43, -0.87],
        [0.94, 0.32, 0.065],
        paint,
        undefined,
        0,
        side * 0.28
      );
    }
    const wall = side * half;
    box(
      'guard beam',
      [wall - side * 0.23, 0.57, mid],
      [0.02, 0.26, length],
      steel
    );
    box(
      'steel lip',
      [wall - side * 0.24, 0.71, mid],
      [0.015, 0.038, length],
      alloy
    );
    for (let d = -18; d < length; d += 6) {
      box(
        'expansion joint',
        [wall - side * 0.235, 0.49, d],
        [0.015, 0.98, 0.048],
        steel
      );
      box(
        'reflector',
        [wall - side * 0.25, 0.8, d],
        [0.04, 0.105, 0.34],
        sunset[0]!
      );
      if (d < length - 3 && (d < 36 || d > length - 95))
        box(
          'kerb stripe',
          [wall - side * 0.53, 0.008, d + 1.5],
          [0.46, 0.012, 3],
          sunset[1]!
        );
    }
    for (let d = -21; d < length; d += 32) {
      const pole = side * (half + 1.32);
      const at = d;
      box('lamp plinth', [pole, 0.67, at], [0.46, 1.34, 0.46], steel);
      box('lamp column', [pole, 3.8, at], [0.16, 7.6, 0.16], steel);
      box(
        'lamp rake',
        [pole - side * 0.89, 7.85, at],
        [1.94, 0.16, 0.18],
        steel,
        undefined,
        0,
        -side * 0.34
      );
      box(
        'lamp hood',
        [pole - side * 2.35, 8.15, at],
        [1.42, 0.18, 0.45],
        steel
      );
      box(
        'lamp strip',
        [pole - side * 2.35, 8.035, at],
        [1.24, 0.085, 0.37],
        light
      );
      if (d < 100 || d > length - 80) {
        box('pennant', [pole + side * 0.54, 5.55, at], [1, 2.9, 0.07], steel);
        for (const [i, paint] of sunset.entries())
          box(
            'flag stripe',
            [pole + side * 0.54, 5.2 + i * 0.33, at - 0.055],
            [1, 0.2, 0.055],
            paint,
            undefined,
            0,
            side * 0.34
          );
      }
    }
  }
  for (const { route: axis, openings, driveways, closed } of world.roads) {
    const start = closed ? 11 + Math.ceil((length - 11) / 32) * 32 : 43;
    const end = axis.length - (closed ? 36 : 12);
    for (let d = start; d < end; d += 32) {
      if (openings.some(({ station }) => Math.abs(d - station) < half + 2))
        continue;
      for (const side of [-1, 1]) {
        if (
          driveways.some(
            (cut) => cut.side === side && Math.abs(cut.station - d) < 17
          )
        )
          continue;
        const {
          position: [px, y, pz],
          rotation,
        } = axis.at(d, side * (half + 0.64));
        place('street pole', [px, y + 3.8, pz], [0.15, 7.6, 0.15], steel);
        place(
          'street LED',
          [
            px - side * Math.cos(rotation),
            y + 7.6,
            pz + side * Math.sin(rotation),
          ],
          [2.12, 0.15, 0.37],
          light,
          undefined,
          rotation
        );
      }
    }
  }
  box('start gantry', [0, 5.45, 0], [2 * half + 3.1, 1.35, 1.75], steel);
  box('start floodlight', [0, 4.76, -0.8], [2 * half, 0.08, 0.13], light);
  const tileSize = half / 12;
  for (let tile = 0; tile < 24; tile++) {
    const tx = -half + (tile + 0.5) * tileSize;
    for (let row = 0; row < 2; row++) {
      const finish = (tile + row) % 2 === 0 ? white : steel;
      box(
        'finish marking',
        [tx, 0.022, (row - 0.5) * tileSize],
        [tileSize, 0.012, tileSize],
        finish
      );
      box(
        'gantry checker',
        [tx, 5.14 + row * 0.6, -0.9],
        [tileSize, 0.6, 0.06],
        finish
      );
    }
  }
  const badge = material('bay circuit lettering', '#ffffff');
  badge.emissiveColor = new Color3(0.35, 0.35, 0.35);
  badge.diffuseTexture = surface(scene, 'start banner', 1024, 160, (ctx) => {
    ctx.fillStyle = '#161a29';
    ctx.fillRect(0, 0, 1024, 160);
    ctx.font = 'italic 900 110px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff3e6';
    ctx.fillText('BAY CIRCUIT', 512, 119, 900);
  });
  box('race title', [0, 5.45, -0.98], [7, 1.21, 0.07], badge);
}
