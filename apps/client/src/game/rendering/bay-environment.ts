import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Position } from '@game/content';
import type { RoadWorld } from '@game/core';

type PlaceBox = (
  name: string,
  position: Position,
  size: Position,
  material: StandardMaterial,
  parent?: TransformNode,
  rotation?: number,
  roll?: number,
  pitch?: number
) => void;

export function addBayEnvironment(
  circuit: RoadWorld,
  box: PlaceBox,
  material: (name: string, color: string, shine?: number) => StandardMaterial
) {
  const water = material('bay water', '#386984', 0.32);
  const ripples = material('reflections', '#759cac', 0.22);
  const quay = material('quay', '#6a6d7f');
  const foundation = material('city pavement', '#555b6d');
  const metal = material('gantry steel', '#292e42');
  const amber = material('reflective amber', '#ffc078');
  const white = material('race white', '#f7e2ca');
  const window = material('office windows', '#e3b284');
  const walls = [
    material('brickwork', '#80575e'),
    material('stucco', '#a098a6'),
    material('blue concrete', '#565977'),
  ];
  const cargo = [
    material('cargo red', '#a45448'),
    material('cargo blue', '#496a91'),
    material('cargo green', '#487474'),
  ];

  box('water', [-120, -1.65, -160], [1550, 0.3, 1400], water);
  box('harbor land', [74, -0.5, 17], [810, 0.94, 845], quay);
  box('city blocks', [163, -0.07, 72], [270, 0.09, 280], foundation);
  for (let row = 0; row < 38; row++) {
    const z = -430 + row * 22;
    for (let lane = 0; lane < 5; lane++) {
      const x = -355 - lane * 28 - ((row * 17 + lane * 13) % 21);
      box(
        'water glint',
        [x, -1.49, z + lane * 5],
        [12 + (row % 4) * 3, 0.012, 0.23],
        ripples
      );
    }
  }

  for (let row = 0; row < 6; row++) {
    for (let block = 0; block < 4; block++) {
      const x = 119 + block * 53;
      const z = -63 + row * 51;
      const floorCount = 2 + ((row * 3 + block * 5) % 7);
      const height = floorCount * 3.6;
      box(
        'building',
        [x, height / 2, z],
        [26, height, 29],
        walls[(row + block) % walls.length]!
      );
      box('roof', [x, height + 0.3, z], [27, 0.6, 30], metal);
      for (let floor = 0; floor < floorCount; floor++) {
        const y = 2.4 + floor * 3.6;
        box('east windows', [x + 13.02, y, z], [0.09, 0.85, 23], window);
        box('north windows', [x, y, z + 14.52], [20, 0.85, 0.09], window);
      }
    }
  }

  for (let row = 0; row < 5; row++) {
    for (let slot = 0; slot < 8; slot++) {
      const x = -92 + slot * 17;
      const z = -308 + row * 27;
      const color = (row + slot) % cargo.length;
      box('container', [x, 1.32, z], [12.2, 2.64, 2.55], cargo[color]!);
      if ((row + slot) % 2 === 0) {
        box(
          'stacked container',
          [x, 3.96, z],
          [12.2, 2.64, 2.55],
          cargo[(color + 1) % cargo.length]!
        );
      }
    }
  }
  for (const x of [-55, 59]) {
    for (const side of [-1, 1]) {
      box('crane tower', [x + side * 9, 10, -320], [1.4, 20, 1.4], metal);
    }
    box('crane crossbar', [x, 19.5, -320], [20, 1.3, 1.7], amber);
    box('crane boom', [x, 20, -330], [1.5, 1.3, 32], metal);
    box('crane hoist', [x, 15, -337], [0.19, 9.5, 0.19], metal);
  }

  // The waterfront lamps double as distance references on the long straight.
  for (let z = -230; z <= 265; z += 37) {
    box('lamp post', [-329, 2.6, z], [0.23, 5.2, 0.23], metal);
    box('lamp arm', [-328.4, 5.2, z], [1.4, 0.18, 0.24], metal);
    box('lamp', [-327.8, 5.09, z], [0.43, 0.13, 0.3], amber);
  }

  const [startX, , startZ] = circuit.gates.at(-1)!.position;
  const halfWidth = circuit.area.roadWidth / 2;
  for (const side of [-1, 1]) {
    box(
      'start tower',
      [startX + side * (halfWidth + 0.9), 2.8, startZ],
      [0.9, 5.6, 1.05],
      metal
    );
    box(
      'start tower light',
      [startX + side * (halfWidth + 0.9), 2.8, startZ - 0.55],
      [0.23, 4.65, 0.1],
      amber
    );
  }
  box(
    'start gantry',
    [startX, 5.45, startZ],
    [2 * halfWidth + 2.8, 0.82, 1.05],
    metal
  );
  for (let tile = 0; tile < 20; tile++) {
    const x = startX - halfWidth + (tile + 0.5) * 0.7;
    for (const row of [0, 1]) {
      const finish = (tile + row) % 2 === 0 ? white : metal;
      box(
        'finish marking',
        [x, 0.022, startZ + row * 0.7 - 0.35],
        [0.7, 0.012, 0.7],
        finish
      );
      box(
        'gantry checker',
        [x, 5.27 + row * 0.33, startZ - 0.54],
        [0.7, 0.33, 0.04],
        finish
      );
    }
  }

  const signs: [number, 1 | -1][] = [
    [437, 1],
    [1045, 1],
    [1338, 1],
    [1530, -1],
    [1680, 1],
    [1960, 1],
    [2090, -1],
    [2250, 1],
  ];
  for (const [distance, turn] of signs) {
    const {
      position: [x, , z],
      rotation,
    } = circuit.route.at(distance, -turn * (halfWidth + 1.5));
    box('turn sign post', [x, 1.05, z], [0.16, 2.1, 0.16], metal);
    box(
      'turn sign panel',
      [x, 2.35, z],
      [1.6, 0.85, 0.12],
      metal,
      undefined,
      rotation
    );
    // Both glyphs are made of short bars, so they read from the approach side.
    for (const glyph of [-0.31, 0.31]) {
      const px = x + glyph * Math.cos(rotation) - 0.09 * Math.sin(rotation);
      const pz = z - glyph * Math.sin(rotation) - 0.09 * Math.cos(rotation);
      for (const side of [-1, 1]) {
        box(
          'turn chevron',
          [px, 2.35 + side * 0.12, pz],
          [0.48, 0.1, 0.04],
          amber,
          undefined,
          rotation,
          -side * turn * 0.54
        );
      }
    }
  }

  const land = material('dry land', '#77716f');
  const ridge = material('mountain rock', '#706379');
  const darkRidge = material('mountain shadows', '#524d65');
  box('bay horizon', [0, -2.02, 0], [3000, 0.3, 3000], water);
  box('eastern mainland', [985, -0.75, 140], [1030, 1.4, 2380], land);
  box('northern mainland', [-200, -0.75, 1010], [1340, 1.4, 980], land);
  box('western headland', [-1135, -0.75, -55], [730, 1.4, 2890], land);
  box('southern mainland', [140, -0.75, -1040], [1820, 1.4, 500], land);

  for (const [x, z, width, height, depth, yaw] of [
    [-840, 1205, 245, 103, 210, 0.35],
    [-510, 1220, 325, 128, 220, -0.24],
    [-257, 1020, 197, 76, 254, 0.34],
    [61, 1228, 193, 110, 231, 0.34],
    [748, 1020, 167, 107, 125, -0.28],
    [1120, 1000, 285, 88, 225, 0.35],
  ] as const) {
    box(
      'ridge base',
      [x, 0, z],
      [width, height, depth],
      darkRidge,
      undefined,
      yaw,
      0.3
    );
    box(
      'ridge top',
      [x + width * 0.1, height * 0.3, z],
      [width * 0.56, height, depth * 0.65],
      ridge,
      undefined,
      yaw,
      -0.28
    );
  }
  box('observatory base', [912, 4, 1341], [34, 8, 26], quay);
  box('observatory roof', [912, 11, 1341], [25, 7, 23], white, undefined, 0.3);
  box(
    'observatory telescope',
    [911, 17, 1341],
    [4, 16, 5],
    metal,
    undefined,
    0,
    0.45
  );
  box('lighthouse shaft', [-352, 12, 208], [5, 24, 5], white);
  box('lighthouse band', [-352, 17, 208], [5.15, 5, 5.15], cargo[0]!);
  box('lighthouse lantern', [-352, 25, 208], [6.8, 2.8, 6.8], amber);
  box('lighthouse roof', [-352, 27, 208], [7.6, 1.3, 7.6], metal);
  box('city landmark', [198, 29, 225], [24, 58, 24], walls[2]!);
  box('city landmark cap', [198, 59, 225], [26, 2, 26], amber);
  for (const [index, [x, y, z]] of circuit.linkRoad.slice(0, -1).entries()) {
    const [ex, ey, ez] = circuit.linkRoad[index + 1]!;
    if (y === 0 && ey === 0) continue;
    const dx = ex - x;
    const dz = ez - z;
    const rise = ey - y;
    box(
      'overpass deck',
      [(x + ex) / 2, (y + ey) / 2 - 0.5, (z + ez) / 2],
      [circuit.area.roadWidth, 0.8, Math.hypot(dx, rise, dz)],
      metal,
      undefined,
      Math.atan2(dx, dz),
      0,
      -Math.atan2(rise, Math.hypot(dx, dz))
    );
  }
  for (const x of [706, 947]) {
    for (const z of [81, 137]) {
      box('overpass column', [x, 3.6, z], [1.8, 7.2, 1.8], quay);
    }
  }
  for (const [x, , z] of circuit.junctions) {
    for (const side of [-1, 1]) {
      box(
        'junction sign post',
        [x + 17, 1.5, z + side * 9],
        [0.2, 3, 0.2],
        metal
      );
      box(
        'junction sign',
        [x + 17, 2.9, z + side * 9],
        [2.4, 0.8, 0.18],
        amber,
        undefined,
        Math.PI / 2
      );
    }
  }
}
