import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { createRoadsterFactory } from './roadster.ts';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { Position, VehicleHandling } from '@game/content';
import {
  createRoadRoute,
  offsetRoad,
  type RaceGate,
  type RoadWorld,
} from '@game/core';
import { addBayEnvironment } from './bay-environment.ts';
import { addSunset, roadSurface } from './bay-surfaces.ts';

export function createDrivingScene(
  canvas: HTMLCanvasElement,
  world: RoadWorld,
  vehicle: VehicleHandling,
  playerColor = 0
) {
  const { area } = world;
  const engine = new Engine(canvas, true);
  const scene = new Scene(engine);
  const horizon = '#e5a89e';
  scene.clearColor = Color4.FromHexString(horizon + 'ff');
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = Color3.FromHexString(horizon);
  scene.fogStart = 100;
  scene.fogEnd = 490;

  const ambient = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  ambient.intensity = 0.87;
  ambient.diffuse = Color3.FromHexString('#c4cbff');
  ambient.groundColor = Color3.FromHexString('#757487');
  const sun = new DirectionalLight(
    'sun',
    new Vector3(0.65, -0.39, -0.82),
    scene
  );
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
    roll = 0,
    pitch = 0
  ) {
    const mesh = CreateBox(name, { width, height, depth }, scene);
    mesh.parent = parent ?? null;
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotation;
    mesh.rotation.z = roll;
    mesh.rotation.x = pitch;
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

  const asphalt = material('asphalt', '#c4c6cf', 0.08);
  asphalt.diffuseTexture = roadSurface(scene);
  asphalt.specularPower = 18;
  const paint = material('road marking', '#f3c07d');
  const stripe = material('edge marking', '#b6bccb');
  const jersey = material('barrier', '#9d9398');
  const rail = material('barrier rail', '#c9b9af');
  function strip(
    name: string,
    road: Position[],
    from: number,
    to: number,
    y: number,
    finish: StandardMaterial,
    closed = true
  ) {
    const left = offsetRoad(road, from, closed);
    const right = offsetRoad(road, to, closed);
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const uvs: number[] = [];
    let distance = 0;
    // Duplicate the seam so the last segment also advances along the texture.
    for (let index = 0; index < road.length + Number(closed); index++) {
      const point = index % road.length;
      const [x, height, z] = left[point]!;
      const [rx, rh, rz] = right[point]!;
      if (index > 0) {
        const [px, , pz] = road[index - 1]!;
        const [cx, , cz] = road[point]!;
        distance += Math.hypot(cx - px, cz - pz);
      }
      uvs.push(0, distance / 14, 1, distance / 14);
      positions.push(x, height + y, z, rx, rh + y, rz);
      normals.push(0, 1, 0, 0, 1, 0);
      if (!index) continue;
      const a = (index - 1) * 2;
      const b = a + 2;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const mesh = new Mesh(name, scene);
    const vertices = new VertexData();
    vertices.positions = positions;
    vertices.normals = normals;
    vertices.indices = indices;
    vertices.uvs = uvs;
    vertices.applyToMesh(mesh);
    mesh.material = finish;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  const halfWidth = area.roadWidth / 2;
  const { route, junctionStations, linkRoad } = world;
  function edgeLine(road: Position[], side: number, closed: boolean) {
    const edge = side * (halfWidth - 0.85);
    strip('edge line', road, edge - 0.06, edge + 0.06, 0.01, stripe, closed);
  }
  function laneDashes(axis: typeof route, openings: number[] = []) {
    for (let distance = 6; distance < axis.length - 4; distance += 10) {
      if (openings.some((at) => Math.abs(distance - at) < halfWidth + 2))
        continue;
      const {
        position: [x, y, z],
        rotation,
      } = axis.at(distance);
      box(
        'lane dash',
        [x, y + 0.012, z],
        [0.15, 0.014, 3.6],
        paint,
        undefined,
        rotation,
        0,
        -Math.atan2(
          axis.at(distance + 1.8).position[1] -
            axis.at(distance - 1.8).position[1],
          3.6
        )
      );
    }
  }
  strip('asphalt ribbon', area.road, -halfWidth, halfWidth, 0, asphalt);
  edgeLine(area.road, 1, true);
  let start = 0;
  for (const station of junctionStations) {
    edgeLine(route.slice(start, station - halfWidth), -1, false);
    start = station + halfWidth;
  }
  edgeLine(route.slice(start, route.length), -1, false);
  laneDashes(route, junctionStations);
  strip('outer road', linkRoad, -halfWidth, halfWidth, 0, asphalt, false);
  edgeLine(linkRoad, 1, false);
  edgeLine(linkRoad, -1, false);
  laneDashes(createRoadRoute(linkRoad, false));

  for (const {
    position: [x, y, z],
    halfExtents: [hx, hy, hz],
    rotation = 0,
    pitch = 0,
  } of area.barriers) {
    box(
      'barrier',
      [x, y, z],
      [hx * 2, hy * 2, hz * 2],
      jersey,
      undefined,
      rotation,
      0,
      pitch
    );
    box(
      'cap',
      [x, y + hy - 0.06, z],
      [hx * 2 + 0.03, 0.12, hz * 2 + 0.03],
      rail,
      undefined,
      rotation,
      0,
      pitch
    );
  }

  const gateMarker = new TransformNode('active checkpoint', scene);
  gateMarker.setEnabled(false);
  addBayEnvironment(scene, world, box, material);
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

  for (const batch of staticMeshes.values()) {
    const mesh =
      batch.length === 1 ? batch[0]! : Mesh.MergeMeshes(batch, true, true)!;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
  }

  addSunset(scene, material('sky dome', '#ffffff'));
  const createCar = createRoadsterFactory(scene, vehicle);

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
