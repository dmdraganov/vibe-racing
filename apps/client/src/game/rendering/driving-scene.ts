import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import type {
  DrivingAreaConfig,
  Position,
  VehicleHandling,
} from '@game/content';
import {
  createRoadRoute,
  offsetRoad,
  type Circuit,
  type RaceGate,
} from '@game/core';
import { addBayEnvironment } from './bay-environment.ts';

export function createDrivingScene(
  canvas: HTMLCanvasElement,
  area: DrivingAreaConfig,
  vehicle: VehicleHandling,
  circuit?: Circuit,
  playerColor = 0
) {
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  const horizon = circuit ? '#c9a8b7' : '#a6adcf';
  scene.clearColor = Color4.FromHexString(horizon + 'ff');
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = Color3.FromHexString(horizon);
  scene.fogStart = circuit ? 135 : 95;
  scene.fogEnd = circuit ? 510 : 450;

  const ambient = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.84;
  ambient.groundColor = Color3.FromHexString('#757487');
  const sun = new DirectionalLight('sun', new Vector3(-0.7, -0.5, 0.3), scene);
  sun.diffuse = Color3.FromHexString('#ffd4ad');
  sun.intensity = 1.15;

  function material(name: string, color: string, shine = 0) {
    const result = new StandardMaterial(name, scene);
    result.diffuseColor = Color3.FromHexString(color);
    result.specularColor = new Color3(shine, shine, shine);
    return result;
  }

  const staticMeshes = new Map<string, Mesh[]>();
  function box(
    name: string,
    [x, y, z]: Position,
    [width, height, depth]: Position,
    finish: StandardMaterial,
    parent?: TransformNode,
    rotation = 0,
    roll = 0
  ) {
    const mesh = CreateBox(name, { width, height, depth }, scene);
    mesh.parent = parent ?? null;
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotation;
    mesh.rotation.z = roll;
    mesh.material = finish;
    mesh.isPickable = false;
    if (!parent) {
      const cell = `${finish.name}/${Math.floor(x / 180)}/${Math.floor(z / 180)}`;
      const batch = staticMeshes.get(cell) ?? [];
      batch.push(mesh);
      staticMeshes.set(cell, batch);
    }
    return mesh;
  }

  const asphalt = material('asphalt', '#303744');
  const paint = material('road marking', '#f3c07d');
  const stripe = material('edge marking', '#b6bccb');
  const jersey = material('barrier', '#8795a7');
  const rail = material('barrier rail', '#c4cbd4');
  function strip(
    name: string,
    from: number,
    to: number,
    y: number,
    finish: StandardMaterial
  ) {
    const left = offsetRoad(area.road, from);
    const right = offsetRoad(area.road, to);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (const [index, [x, , z]] of left.entries()) {
      const [rx, , rz] = right[index]!;
      positions.push(x, y, z, rx, y, rz);
      normals.push(0, 1, 0, 0, 1, 0);
      const a = index * 2;
      const b = ((index + 1) % left.length) * 2;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const mesh = new Mesh(name, scene);
    const vertices = new VertexData();
    vertices.positions = positions;
    vertices.normals = normals;
    vertices.indices = indices;
    vertices.applyToMesh(mesh);
    mesh.material = finish;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  const halfWidth = area.roadWidth / 2;
  const route = createRoadRoute(area.road);
  strip('asphalt ribbon', -halfWidth, halfWidth, 0, asphalt);
  for (const sign of [-1, 1]) {
    const edge = sign * (halfWidth - 0.85);
    strip('edge line', edge - 0.06, edge + 0.06, 0.01, stripe);
  }
  for (let distance = 6; distance < route.length - 4; distance += 10) {
    const {
      position: [x, , z],
      rotation,
    } = route.at(distance);
    box(
      'lane dash',
      [x, 0.012, z],
      [0.15, 0.014, 3.6],
      paint,
      undefined,
      rotation
    );
  }

  for (const {
    position: [x, y, z],
    halfExtents: [hx, hy, hz],
    rotation = 0,
  } of area.barriers) {
    box(
      'barrier',
      [x, y, z],
      [hx * 2, hy * 2, hz * 2],
      jersey,
      undefined,
      rotation
    );
    box(
      'cap',
      [x, y + hy - 0.06, z],
      [hx * 2 + 0.03, 0.12, hz * 2 + 0.03],
      rail,
      undefined,
      rotation
    );
  }

  const gateMarker = new TransformNode('active checkpoint', scene);
  gateMarker.setEnabled(false);
  if (circuit) {
    addBayEnvironment(circuit, box, material);
    const active = material('active gate', '#76ffed');
    active.emissiveColor = Color3.FromHexString('#23c9b9');
    const edge = halfWidth + 0.25;
    for (const x of [-edge, edge]) {
      box('gate pylon', [x, 2.25, 0], [0.43, 4.5, 0.48], active, gateMarker);
      box(
        'gate wing',
        [x * 0.94, 4.46, 0],
        [1.33, 0.28, 0.48],
        active,
        gateMarker
      );
    }
    box(
      'gate line',
      [0, 0.028, 0],
      [area.roadWidth - 1.1, 0.02, 0.3],
      active,
      gateMarker
    );
  } else {
    const concrete = material('concrete', '#707789');
    const water = material('water', '#416c8a', 0.3);
    const freight = [
      material('steel blue', '#354c66'),
      material('oxide', '#9d4b3b'),
      material('weathered teal', '#3e6867'),
    ];
    box('water', [0, -1.65, 129], [900, 0.3, 900], water);
    box('pier', [0, -0.52, 129], [114, 1, 332], concrete);
    for (let row = 0; row < 7; row++) {
      for (let lane = 0; lane < freight.length; lane++) {
        const x = -30 + lane * 6;
        const z = -9 + row * 42 + lane * 3;
        box(
          'container',
          [x, 1.32, z],
          [2.55, 2.64, 12.2],
          freight[(row + lane) % freight.length]!
        );
        if ((row + lane) % 3 === 0) {
          box(
            'stacked container',
            [x, 3.96, z],
            [2.55, 2.64, 12.2],
            freight[lane]!
          );
        }
      }
    }
  }

  for (const batch of staticMeshes.values()) {
    const mesh =
      batch.length === 1 ? batch[0]! : Mesh.MergeMeshes(batch, true, true)!;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  const paints = ['#ec572d', '#36a8cf', '#f4c24e', '#93cb64'].map(
    (color, index) => material(`car paint ${index}`, color, 0.48)
  );
  const dark = material('rubber', '#121820');
  const interior = material('interior', '#25202b');
  const windscreen = material('windscreen', '#426777', 0.36);
  const red = material('tail lights', '#c92134');
  red.emissiveColor = new Color3(0.4, 0.015, 0.02);
  const headlight = material('headlights', '#fff0d6');
  const shadow = material('contact shadow', '#1d2230');

  function createCar(id: string, color = 0) {
    const car = new TransformNode(id, scene);
    const bodyPaint = paints[color] ?? paints[0]!;
    const { width: carWidth, length } = vehicle;
    box('body shell', [0, 0.47, 0], [carWidth, 0.48, length], bodyPaint, car);
    box(
      'rockers',
      [0, 0.28, 0],
      [carWidth * 0.96, 0.16, length - 0.05],
      dark,
      car
    );
    box(
      'bonnet',
      [0, 0.74, 1.11],
      [carWidth * 0.95, 0.12, 1.55],
      bodyPaint,
      car
    );
    box(
      'boot',
      [0, 0.74, -1.37],
      [carWidth * 0.96, 0.12, 1.12],
      bodyPaint,
      car
    );
    box(
      'dark cockpit',
      [0, 0.71, -0.34],
      [carWidth * 0.81, 0.15, 1.24],
      interior,
      car
    );
    box(
      'screen frame',
      [0, 0.94, 0.35],
      [carWidth * 0.93, 0.46, 0.11],
      dark,
      car
    ).rotation.x = -0.28;
    box(
      'screen',
      [0, 0.95, 0.35],
      [carWidth * 0.83, 0.36, 0.12],
      windscreen,
      car
    ).rotation.x = -0.28;
    box(
      'license plate',
      [0, 0.52, -length / 2 - 0.018],
      [0.37, 0.13, 0.04],
      stripe,
      car
    );
    for (const side of [-1, 1]) {
      box(
        'bucket seat',
        [side * 0.39, 0.87, -0.72],
        [0.42, 0.34, 0.24],
        dark,
        car
      );
      box(
        'tail lamp',
        [side * 0.58, 0.61, -length / 2],
        [0.29, 0.14, 0.06],
        red,
        car
      );
      box(
        'head lamp',
        [side * 0.55, 0.63, length / 2],
        [0.27, 0.13, 0.05],
        headlight,
        car
      );
      for (const z of [-1.22, 1.22]) {
        const wheel = CreateCylinder(
          'wheel',
          { diameter: 0.65, height: 0.25, tessellation: 16 },
          scene
        );
        wheel.parent = car;
        wheel.position.set(side * (carWidth / 2 - 0.055), 0.325, z);
        wheel.rotation.z = Math.PI / 2;
        wheel.material = dark;
        wheel.isPickable = false;
      }
    }
    box(
      'contact shadow',
      [0, 0.023, 0],
      [carWidth + 0.27, 0.01, length + 0.24],
      shadow,
      car
    );
    return car;
  }

  return {
    engine,
    scene,
    car: createCar('mx5', playerColor),
    createCar,
    showGate(gate?: RaceGate) {
      gateMarker.setEnabled(gate !== undefined);
      if (!gate) return;
      gateMarker.position.set(...gate.position);
      gateMarker.rotation.y = gate.rotation;
    },
  };
}
