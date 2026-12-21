import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Position } from '@game/content';
import type { RoadWorld } from '@game/core';
import type { PlaceBox } from './bay-environment.ts';
import type { SceneDetail } from './detail.ts';
import { worldMaterial } from './world-materials.ts';

const tau = Math.PI * 2;
const ivory = 0xffebce;
const iron = 0x293345;
const vermilion = 0xc84435;
const glass = 0x405971;

function radial(
  x: number,
  y: number,
  z: number,
  r: number,
  angle: number
): Position {
  return [x + Math.cos(angle) * r, y, z + Math.sin(angle) * r];
}

// Write flat-shaded faces directly into a spatial batch. A balcony, a boulder
// and a palm trunk can share a draw even when every face has a different tint.
class Batch {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  face(color: number, a: Position, b: Position, c: Position, d?: Position) {
    const first = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c);
    this.indices.push(first, first + 1, first + 2);
    if (d) {
      this.positions.push(...d);
      this.indices.push(first, first + 2, first + 3);
    }
    for (let i = 0; i < (d ? 4 : 3); i++) {
      this.colors.push(
        (color >> 16) / 255,
        ((color >> 8) & 255) / 255,
        (color & 255) / 255,
        // The opaque waterfront batch uses the fourth channel as a glass mask.
        color === glass ? 0 : 1
      );
    }
  }

  block(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    depth: number
  ) {
    const l = x - w / 2,
      r = x + w / 2;
    const s = z - depth / 2,
      n = z + depth / 2;
    const t = y + h;
    this.face(color, [l, y, s], [r, y, s], [r, t, s], [l, t, s]);
    this.face(color, [r, y, s], [r, y, n], [r, t, n], [r, t, s]);
    this.face(color, [r, y, n], [l, y, n], [l, t, n], [r, t, n]);
    this.face(color, [l, y, n], [l, y, s], [l, t, s], [l, t, n]);
    this.face(color, [l, t, s], [r, t, s], [r, t, n], [l, t, n]);
    this.face(color, [l, y, n], [r, y, n], [r, y, s], [l, y, s]);
  }

  frustum(
    color: number,
    base: Position,
    top: Position,
    r: number,
    end: number,
    sides = 24,
    caps = true
  ) {
    let a = radial(...base, r, 0);
    let b = radial(...top, end, 0);
    for (let i = 1; i <= sides; i++) {
      const angle = (tau * i) / sides;
      const c = radial(...base, r, angle);
      const d = radial(...top, end, angle);
      this.face(color, a, c, d, b);
      if (caps) {
        this.face(color, base, c, a);
        this.face(color, top, b, d);
      }
      a = c;
      b = d;
    }
  }

  commit(scene: Scene, name: string, finish: StandardMaterial) {
    if (!this.indices.length) return;
    const data = new VertexData();
    const normals: number[] = [];
    VertexData.ComputeNormals(this.positions, this.indices, normals);
    data.positions = this.positions;
    data.indices = this.indices;
    data.normals = normals;
    data.colors = this.colors;
    const mesh = new Mesh(name, scene);
    data.applyToMesh(mesh);
    mesh.material = finish;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    return mesh;
  }
}

function palm(
  solid: Batch,
  leaves: Batch,
  distant: Batch,
  x: number,
  z: number,
  seed: number
) {
  const height = 8.6 + 2.2 * Math.sin(seed * 4);
  const trunk = (t: number): Position => [
    x + 1.1 * Math.sin(seed) * t * (2 - t),
    height * t,
    z + 1.45 * Math.cos(seed) * t * t,
  ];
  for (let i = 0; i < 16; i++) {
    const r = 0.26 - i * 0.007 + (i === 0 ? 0.12 : 0);
    solid.frustum(
      i % 3 ? 0x967154 : 0x785747,
      trunk(i / 16),
      trunk((i + 1) / 16),
      r,
      0.26 - (i + 1) * 0.007,
      7,
      false
    );
  }
  const [cx, cy, cz] = trunk(1);
  solid.frustum(0x65532d, trunk(0.92), [cx, cy + 0.2, cz], 0.19, 0.38, 8);

  // Spiral phyllotaxis. Lower fronds hang down, younger ones stand upright.
  for (let i = 0; i < 15; i++) {
    const angle = seed + i * 2.39996;
    const length = (4.4 - i * 0.13) * (1 + 0.1 * Math.sin(seed + i));
    const green = i < 5 ? 0x285846 : i < 10 ? 0x457647 : 0x799a49;
    const point = (t: number, offset: number): Position => {
      const run = t * length;
      const side = offset + 0.36 * Math.sin(i) * t * t;
      return [
        cx + run * Math.cos(angle) - side * Math.sin(angle),
        cy +
          (2.1 + i * 0.22) * t -
          (4.2 - i * 0.1) * t * t -
          Math.abs(offset) * 0.55,
        cz + run * Math.sin(angle) + side * Math.cos(angle),
      ];
    };
    // At distance the cuts are sub-pixel. Keep the same tips and crown.
    distant.face(
      green,
      point(0, 0),
      point(0.52, -0.52),
      point(1, 0),
      point(0.52, 0.52)
    );
    for (let j = 0; j < 10; j++) {
      const t = j / 10;
      const width = 0.56 * Math.sin((t + 0.06) * Math.PI) ** 0.7;
      const tip = Math.min(1, t + 0.145);
      leaves.face(
        green + 0x141008,
        point(t, -0.055),
        point(t + 0.1, -0.055),
        point(t + 0.1, 0.055),
        point(t, 0.055)
      );
      for (const sign of [-1, 1]) {
        const rib = sign * 0.055;
        const edge = sign * width * (1 + 0.13 * Math.sin(j * 7 + i));
        leaves.face(
          sign > 0 ? green : green + 0x091005,
          point(t, rib),
          point(t + 0.1, rib),
          point(tip, edge * 0.84),
          point(tip - 0.062, edge)
        );
      }
    }
  }
  // A low planter with an elongated contact shadow on the promenade.
  solid.frustum(0xc8ad96, [x, 0, z], [x, 0.31, z], 0.98, 0.93, 12);
  solid.frustum(0x57443d, [x, 0.31, z], [x, 0.33, z], 0.79, 0.79, 12);
  for (let i = 0; i < 12; i++) {
    const edge = (a: number): Position => [
      x - 0.5 + 1.48 * Math.cos(a),
      0.013,
      z + 1.04 * Math.sin(a),
    ];
    solid.face(
      0x786f74,
      [x, 0.013, z],
      edge((i * tau) / 12),
      edge(((i + 1) * tau) / 12)
    );
  }
}

function hotel(
  batch: Batch,
  x: number,
  z: number,
  floors: number,
  accent: number
) {
  const roof = 4 + floors * 3.25;
  const plaster = 0xe7d2ba;
  const shade = 0x837b81;
  batch.block(0x968b8a, x + 6, 0.012, z, 22, 0.012, 36);
  batch.block(plaster, x + 8, 0, z, 16, roof, 30);
  batch.block(ivory, x + 7, roof, z, 19, 0.44, 31.4);
  batch.block(accent, x + 9, roof + 0.44, z + 2, 9, 1.7, 14);
  batch.block(ivory, x + 9, roof + 2.14, z + 2, 10, 0.22, 15);
  batch.block(glass, x, 0, z, 0.15, 3.5, 28);
  batch.block(shade, x - 1.7, 3.22, z, 3.6, 0.24, 29);
  batch.block(accent, x - 1.7, 3.46, z, 3.56, 0.33, 29.2);
  for (let bay = -3; bay <= 3; bay++) {
    const center = z + bay * 4;
    batch.block(ivory, x - 2.8, 0, center, 0.48, 3.24, 0.48);
    batch.block(iron, x - 0.1, 0, center, 0.12, 3.3, 0.16);
    for (let stripe = -2; stripe <= 2; stripe++) {
      const s = center + stripe * 0.74;
      const color = stripe % 2 ? ivory : accent;
      batch.face(
        color,
        [x - 3.54, 3.8, s - 0.37],
        [x - 1, 4.32, s - 0.37],
        [x - 1, 4.32, s + 0.37],
        [x - 3.54, 3.8, s + 0.37]
      );
      batch.block(color, x - 3.54, 3.36, s, 0.08, 0.44, 0.74);
    }
  }
  for (let floor = 0; floor < floors; floor++) {
    const y = 4 + floor * 3.25;
    batch.block(shade, x - 0.05, y + 2.55, z, 0.14, 0.7, 28);
    for (const sign of [-1, 1]) {
      const wing = z + sign * 7.5;
      batch.block(ivory, x - 0.96, y, wing, 2.12, 0.24, 13);
      batch.block(0x67848c, x - 1.92, y + 0.24, wing, 0.1, 0.79, 12.9);
      batch.block(ivory, x - 1.92, y + 1.03, wing, 0.16, 0.1, 13);
      for (const offset of [-4, 0, 4]) {
        const center = wing + offset;
        batch.block(glass, x, y + 0.24, center, 0.16, 2.33, 3.48);
        batch.block(ivory, x - 0.1, y + 0.24, center, 0.12, 2.33, 0.1);
        batch.block(iron, x - 1.95, y + 0.24, center, 0.1, 0.81, 0.09);
        batch.block(
          glass,
          x + 8 + offset,
          y + 0.85,
          z + sign * 15,
          2.65,
          1.74,
          0.14
        );
        batch.block(
          ivory,
          x + 8 + offset,
          y + 2.6,
          z + sign * 15.32,
          3.12,
          0.15,
          0.8
        );
      }
    }
  }
  batch.block(accent, x - 0.62, 4, z, 1.4, roof - 2.8, 2.15);
  for (const dz of [-0.73, 0, 0.73]) {
    batch.block(ivory, x - 1.42, 4, z + dz, 0.36, roof - 2.5, 0.19);
  }
}

function rock(
  batch: Batch,
  x: number,
  z: number,
  radius: number,
  top: number,
  seed: number
) {
  const corner = (i: number, upper: boolean): Position => {
    const angle = (i * tau) / 7 + seed;
    const r = radius * (1 + 0.17 * Math.cos(angle * 3));
    const y = upper ? top + radius * 0.14 * Math.sin(angle * 2) : -2.4;
    return radial(x, y, z, upper ? r * 0.64 : r, angle);
  };
  for (let i = 0; i < 7; i++) {
    const a = corner(i, true),
      b = corner(i + 1, true);
    batch.face(
      i % 2 ? 0x65606b : 0x766973,
      corner(i, false),
      corner(i + 1, false),
      b,
      a
    );
    batch.face(0x93847e, [x, top + radius * 0.23, z], a, b);
  }
}

function lighthouse(batch: Batch, scene: Scene, lamp: StandardMaterial) {
  const x = -352,
    z = 208;
  rock(batch, x, z, 12, 0.9, 0.4);
  for (let i = 0; i < 19; i++) {
    const a = (i * tau) / 19;
    rock(
      batch,
      x + 10 * Math.cos(a),
      z + 12 * Math.sin(a),
      3.6 + Math.sin(i),
      0.25 + Math.cos(i * 4),
      a
    );
  }
  const tier = (color: number, y: number, h: number, r: number, end = r) =>
    batch.frustum(color, [x, y, z], [x, y + h, z], r, end);
  tier(0x746e75, -0.5, 2.1, 5.4, 4.5);
  tier(0xb59f90, 1.6, 1.4, 4.5, 3.8);
  for (let i = 0; i < 5; i++) {
    const r = 3.5 - i * 0.28;
    const y = 3 + i * 4;
    batch.frustum(
      i % 2 ? vermilion : ivory,
      [x, y, z],
      [x, y + 4, z],
      r,
      r - 0.28,
      24,
      false
    );
    const facing = i % 2 ? -Math.PI / 2 : 0;
    const window = (t: number, side: number): Position =>
      radial(x, y + t, z, r - t * 0.07 + 0.045, facing + side * 0.115);
    const sill = i ? 1.2 : 0;
    batch.face(
      iron,
      window(sill, -1),
      window(sill, 1),
      window(2.6, 1),
      window(2.6, -1)
    );
  }
  tier(0xbcb0ac, 23, 0.8, 2.1, 3.25);
  tier(iron, 23.8, 0.3, 3.25);
  tier(vermilion, 24.1, 0.68, 1.95);
  tier(iron, 24.78, 0.15, 2);
  const lens = new Batch();
  lens.frustum(0xffefbf, [x, 24.93, z], [x, 27.2, z], 1.84, 1.84, 12, false);
  lens.commit(scene, 'lighthouse lens', lamp);
  for (let i = 0; i < 12; i++) {
    const a = (i * tau) / 12;
    batch.frustum(
      iron,
      radial(x, 24.9, z, 1.84, a),
      radial(x, 27.2, z, 1.84, a),
      0.09,
      0.09,
      6,
      false
    );
    batch.frustum(
      iron,
      radial(x, 24.1, z, 3.06, a),
      radial(x, 25.15, z, 3.06, a),
      0.055,
      0.055,
      5,
      false
    );
  }
  for (const y of [24.57, 25.09]) {
    batch.frustum(iron, [x, y, z], [x, y + 0.075, z], 3.1, 3.1, 24, false);
  }
  tier(iron, 27.1, 0.18, 2.46);
  tier(vermilion, 27.28, 1.37, 2.46, 0.28);
  tier(iron, 28.65, 1.65, 0.18, 0.04);
}

export function addWaterfront(
  scene: Scene,
  world: RoadWorld,
  box: PlaceBox,
  material: (name: string, color: string, shine?: number) => StandardMaterial,
  detail: SceneDetail
) {
  const stone = worldMaterial(
    material('waterfront masonry', '#ffffff'),
    'waterfront',
    detail
  );
  const foliage = worldMaterial(material('palm foliage', '#ffffff'), 'foliage');
  foliage.backFaceCulling = false;
  foliage.twoSidedLighting = true;
  const lamp = material('beacon', '#ffcc80');
  lamp.emissiveColor = Color3.FromHexString('#ffb85b');
  const walk = worldMaterial(
    material('sandstone promenade', '#c4b099'),
    'concrete'
  );
  for (const {
    district,
    position: [x, , z],
    rotation,
  } of world.repairStations) {
    if (district !== 'coast' && district !== 'mountains') continue;
    const batch = new Batch();
    const leaves = new Batch();
    const distant = new Batch();
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const dx = 4.5 + side * (district === 'coast' ? 12 + i : 22 + i * 5);
        const dz = 9 + i * 5;
        const px = x + dx * Math.cos(rotation) + dz * Math.sin(rotation);
        const pz = z - dx * Math.sin(rotation) + dz * Math.cos(rotation);
        if (district === 'coast') palm(batch, leaves, distant, px, pz, dx);
        else rock(batch, px, pz, 6 + i * 2, 4 + i * 5 + side, dx);
      }
    }
    batch.commit(scene, `${district} service backdrop`, stone);
    const near = leaves.commit(scene, 'service palms', foliage);
    const far = distant.commit(scene, 'distant service palms', foliage);
    if (near && far) detail.addPalm(near, far);
  }
  const [axis] = world.route.at(0).position;
  const west = axis - world.area.roadWidth / 2;
  const east = axis + world.area.roadWidth / 2;
  box('waterfront footing', [west - 2.25, -1.1, 0], [4.5, 2.2, 506], walk);
  box('hotel promenade', [east + 19, -0.25, 0], [38, 0.5, 506], walk);

  const hotels = [
    [-223, 4, 0xae6053],
    [-146, 6, 0x38757a],
    [-94, 3, 0xd7805b],
    [-18, 5, 0x506683],
    [40, 4, 0xb45b50],
    [127, 6, 0x417574],
    [184, 3, 0xc5805f],
  ] as const;
  const avenue = [
    -229, -193, -161, -133, -81, -52, -13, 14, 51, 96, 122, 161, 197, 226,
  ];
  const seafront = [-217, -167, -107, -61, 12, 78, 143, 239];
  for (let start = -256; start < 256; start += 128) {
    const inside = (z: number) => z >= start && z < start + 128;
    const batch = new Batch();
    const leaves = new Batch();
    const distant = new Batch();
    for (const [z, floors, accent] of hotels) {
      if (inside(z)) hotel(batch, east + 11 + (floors % 3), z, floors, accent);
    }
    for (const z of avenue.filter(inside))
      palm(batch, leaves, distant, east + 3.8, z, z * 0.3);
    for (const z of seafront.filter(inside))
      palm(batch, leaves, distant, west - 2.65, z, z * 0.4);
    for (let z = start + 4; z < start + 128; z += 4) {
      rock(
        batch,
        west - 4.9,
        z,
        3.1 + Math.cos(z),
        -0.63 + 0.3 * Math.sin(z),
        z
      );
    }
    if (inside(208)) lighthouse(batch, scene, lamp);
    batch.commit(scene, `waterfront ${start}`, stone);
    const near = leaves.commit(scene, `canopy ${start}`, foliage);
    const far = distant.commit(scene, `distant canopy ${start}`, foliage);
    if (near && far) detail.addPalm(near, far);
  }
}
