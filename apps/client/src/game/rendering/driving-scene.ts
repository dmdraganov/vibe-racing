import { Engine } from '@babylonjs/core/Engines/engine.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { createCarFactory } from './roadster.ts';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { Scene } from '@babylonjs/core/scene.js';
import type { Position, VehicleId } from '@game/content';
import { offsetRoad, type RaceGate, type RoadWorld } from '@game/core';
import { addBayEnvironment } from './bay-environment.ts';
import { addServices } from './services.ts';
import { roadSurface } from './bay-surfaces.ts';
import { createEnvironment } from './environment.ts';
import { createSparks } from '../effects/sparks.ts';
import { SceneDetail } from './detail.ts';
import type { LampPost } from './projected-shadows.ts';
import { worldMaterial } from './world-materials.ts';

export function createDrivingScene(
  canvas: HTMLCanvasElement,
  world: RoadWorld,
  vehicleId: VehicleId,
  onModelError: () => void,
  playerColor = 0
) {
  const { area } = world;
  const engine = new Engine(canvas, false);
  const scene = new Scene(engine);
  scene.fogMode = Scene.FOGMODE_LINEAR;

  function material(name: string, color: string, shine = 0) {
    const result = new StandardMaterial(name, scene);
    result.diffuseColor = Color3.FromHexString(color);
    result.specularColor = new Color3(shine, shine, shine);
    return result;
  }

  const staticMeshes = new Map<string, Mesh[]>();
  const posts: LampPost[] = [];
  const fixtures: Position[] = [];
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
    if (name === 'lamp column' || name === 'street pole')
      posts.push({ x, y: y - height / 2, z, height });
    if (name === 'lamp strip' || name === 'street LED')
      fixtures.push([x, y - 0.09, z]);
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
  const jersey = worldMaterial(material('barrier', '#9d9398'), 'concrete');
  const rail = worldMaterial(
    material('barrier rail', '#c9b9af', 0.18),
    'metal'
  );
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
    return mesh;
  }

  const halfWidth = area.roadWidth / 2;
  let firstPavement: Mesh | undefined;
  for (const { road, side, closed } of world.edges) {
    const edge = side * (halfWidth - 0.85);
    strip('edge line', road, edge - 0.06, edge + 0.06, 0.01, stripe, closed);
  }
  for (const { road, route: axis, closed, openings } of world.roads) {
    const pavement = strip(
      'asphalt ribbon',
      road,
      -halfWidth,
      halfWidth,
      0,
      asphalt,
      closed
    );
    firstPavement ??= pavement;
    for (let distance = 6; distance < axis.length - 4; distance += 10) {
      if (
        openings.some(
          ({ station }) => Math.abs(distance - station) < halfWidth + 2
        )
      )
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

  for (const barrier of area.barriers) {
    if (world.serviceWalls.has(barrier)) continue;
    const {
      position: [x, y, z],
      halfExtents: [hx, hy, hz],
      rotation = 0,
      pitch = 0,
    } = barrier;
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
  const detail = new SceneDetail();
  addBayEnvironment(scene, world, box, material, detail);
  addServices(scene, world, box, material, detail);
  const active = material('active gate', '#76ffed');
  active.disableLighting = true;
  active.emissiveColor = Color3.FromHexString('#76ffed');
  const backing = material('gate contrast', '#123445');
  const edge = halfWidth + 0.25;
  for (const x of [-edge, edge]) {
    // Keep a dark rim against the bright horizon, visible from both sides.
    box('gate rim', [x, 2.25, 0], [0.76, 4.5, 0.36], backing, gateMarker);
    box(
      'wing rim',
      [x * 0.94, 4.46, 0],
      [1.65, 0.58, 0.36],
      backing,
      gateMarker
    );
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

  const createCar = createCarFactory(scene, detail);
  const updateEnvironment = createEnvironment(
    scene,
    asphalt,
    paint,
    stripe,
    posts,
    fixtures,
    detail,
    world.graph
  );

  const sparks = createSparks(scene);

  let loaded = false;
  function localCar(id: VehicleId, color: number) {
    loaded = false;
    return createCar(id, color, id, (success) => {
      if (!success) return onModelError();
      loaded = true;
    });
  }
  let car = localCar(vehicleId, playerColor);
  return {
    engine,
    scene,
    get car() {
      return car;
    },
    replaceCar(id: VehicleId, color: number) {
      car.dispose();
      car = localCar(id, color);
      return car;
    },
    firstFrameReady: () =>
      scene.environmentTexture?.isReady() !== false &&
      // The road uses the main light. Optional shadow passes can still
      // compile when the road is drawn for the first time.
      firstPavement?.isReady() !== false &&
      loaded &&
      car
        .getChildMeshes()
        .every((mesh) => !mesh.isEnabled() || mesh.isReady(true)),
    createCar,
    updateEnvironment,
    sparks,
    showGate(gate?: RaceGate) {
      gateMarker.setEnabled(gate !== undefined);
      if (!gate) return;
      gateMarker.position.set(...gate.position);
      gateMarker.rotation.y = gate.rotation;
    },
  };
}
