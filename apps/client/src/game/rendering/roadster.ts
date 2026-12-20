import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { playableVehicles, type VehicleId } from '@game/content';
import { cabin, coupes, coupeTrim } from './coupes.ts';
import type { SceneDetail } from './detail.ts';

type Point = [number, number, number];
const { cos, sin, PI } = Math;
const tau = PI * 2;
const rubber = 0x12141c;
const leather = 0x292733;
const alloy = 0xa5abb9;
const axle = 1.17;
const track = 0.722;
const radius = 0.312;

// Each batch becomes one indexed draw. Closed sections share their seam normals.
export class Surface {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  grid(
    columns: number,
    rows: number,
    color: number,
    point: (u: number, v: number, i: number, j: number) => Point,
    reverse = false,
    closed = false,
    opacity?: (u: number, v: number) => number
  ) {
    const base = this.positions.length / 3;
    const stride = closed ? columns : columns + 1;
    const rgb = Color3.FromInts(color >> 16, (color >> 8) & 255, color & 255);
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < stride; i++) {
        const u = i / columns;
        const v = j / rows;
        this.positions.push(...point(u, v, i, j));
        this.colors.push(rgb.r, rgb.g, rgb.b, opacity?.(u, v) ?? 1);
        if (j === rows || i === columns) continue;
        const a = base + j * stride + i;
        const b = base + j * stride + ((i + 1) % stride);
        if (reverse)
          this.indices.push(a, a + stride, b, b, a + stride, b + stride);
        else this.indices.push(a, b, a + stride, b, b + stride, a + stride);
      }
    }
  }

  // Rounded rectangular sections for upholstery, mouldings and lenses.
  oval(
    color: number,
    [x, y, z]: Point,
    [w, h, d]: Point,
    power = 0.45,
    pitch = 0
  ) {
    const shape = (a: number) => Math.sign(a) * Math.abs(a) ** power;
    this.grid(
      power === 1 ? 16 : 12,
      Math.max(w, h, d) < 0.18 && power !== 1 ? 4 : 8,
      color,
      (u, v) => {
        const a = PI * (v - 0.5);
        const r = v === 0 || v === 1 ? 0 : shape(cos(a));
        const dy = h * shape(sin(a));
        const dz = d * r * shape(sin(tau * u));
        return [
          x + w * r * shape(cos(tau * u)),
          y + dy * cos(pitch) - dz * sin(pitch),
          z + dz * cos(pitch) + dy * sin(pitch),
        ];
      },
      false,
      true
    );
  }

  bar(color: number, start: Point, end: Point, r: number) {
    const axis = new Vector3(...end).subtract(new Vector3(...start));
    const up =
      Math.abs(axis.y) > 0.9 * axis.length() ? Vector3.Right() : Vector3.Up();
    const a = Vector3.Cross(axis, up).normalize().scale(r);
    const b = Vector3.Cross(a, axis).normalize().scale(r);
    this.grid(
      8,
      1,
      color,
      (u, v) => {
        const p = new Vector3(...start)
          .add(axis.scale(v))
          .add(a.scale(cos(tau * u)))
          .add(b.scale(sin(tau * u)));
        return [p.x, p.y, p.z];
      },
      false,
      true
    );
  }

  bake(scene: Scene) {
    const data = new VertexData();
    data.positions = this.positions;
    data.colors = this.colors;
    data.indices = this.indices;
    const normals: number[] = [];
    VertexData.ComputeNormals(this.positions, this.indices, normals);
    data.normals = normals;
    let geometry: Mesh['geometry'] = null;
    return (
      parent: TransformNode,
      name: string,
      material: StandardMaterial
    ) => {
      const mesh = new Mesh(name, scene);
      if (geometry && !geometry.isDisposed()) geometry.applyToMesh(mesh);
      else {
        data.applyToMesh(mesh);
        geometry = mesh.geometry;
      }
      mesh.parent = parent;
      mesh.material = material;
      mesh.isPickable = false;
      return mesh;
    };
  }
}

// Sample each arch by angle, keeping the lip narrow even at its vertical ends.
function stations() {
  const result = [-1.975, -1.94, -1.87, -1.76, -1.61];
  for (const center of [-axle, axle]) {
    if (center > 0)
      result.push(-0.74, -0.62, -0.42, -0.2, 0, 0.2, 0.38, 0.54, 0.72);
    for (let i = 0; i <= 20; i++)
      result.push(center - 0.354 * cos((PI * i) / 20));
  }
  return result.concat(1.61, 1.73, 1.83, 1.91, 1.955, 1.975);
}

function section(z: number, id: VehicleId): Point[] {
  const profile = id === 'mx5' ? undefined : coupes[id];
  const distance = Math.abs(z) - axle;
  const flare = Math.exp(-((distance / 0.51) ** 2));
  const taper = Math.max(0, (Math.abs(z) - 1.48) / 0.495) ** 2;
  const nose = z > 0 ? taper : 0;
  const width = 0.794 + 0.046 * flare - (profile?.taper ?? 0.091) * taper;
  const deck =
    0.764 + (profile?.belt ?? 0) - 0.025 * z - 0.145 * nose + 0.023 * taper;
  const shoulder = deck + 0.084 * flare - 0.012;
  const opening = Math.abs(distance) <= 0.354001;
  const sill = opening
    ? radius + Math.sqrt(Math.max(0, 0.354 ** 2 - distance ** 2))
    : 0.156;
  const side = shoulder - sill;
  const edge = width - (opening ? 0.002 : 0.045);
  return [
    [0, deck, z],
    [0.36, deck - 0.004, z],
    [0.535, deck + flare * 0.018 - 0.01, z],
    [0.65, shoulder - 0.012, z],
    [width * 0.94, shoulder, z],
    [width * 0.984, shoulder - 0.11 * side, z],
    [width, shoulder - 0.28 * side, z],
    [width - 0.006, shoulder - 0.44 * side, z],
    [edge - 0.009, sill + 0.25 * side, z],
    [edge, sill + 0.04 * side, z],
    [edge - 0.009, sill, z],
  ];
}

function shell(paint: Surface, trim: Surface, id: VehicleId) {
  const slices = stations().map((z) => section(z, id));
  for (const s of [-1, 1]) {
    const panel = (from: number, to: number, first: number, last: number) => {
      paint.grid(
        last - first,
        to - from,
        0xffffff,
        (_, __, i, j) => {
          const [x, y, z] = slices[from + j]![first + i]!;
          return [s * x, y, z];
        },
        s < 0
      );
    };
    if (id === 'mx5') {
      const rear = slices.findIndex((row) => row[0]![2] === -0.74);
      const front = slices.findIndex((row) => row[0]![2] === 0.38);
      panel(0, slices.length - 1, 3, 10);
      panel(0, rear, 0, 3);
      panel(front, slices.length - 1, 0, 3);
    } else panel(0, slices.length - 1, 0, 10);
    trim.grid(
      2,
      slices.length - 1,
      rubber,
      (u, _, __, j) => {
        const [x, y, z] = slices[j]![10]!;
        return [s * (x - 0.27 * u), y, z];
      },
      s < 0
    );
    trim.oval(rubber, [s * 0.75, 0.155, 0], [0.045, 0.03, 0.811]);
    trim.oval(0x474552, [s * 0.795, 0.645, -0.49], [0.018, 0.018, 0.089]);
    paint.oval(0xffffff, [s * 0.804, 0.651, -0.49], [0.02, 0.013, 0.071]);
  }
  for (const end of [-1, 1]) {
    const row = section(end * 1.975, id);
    for (const s of [-1, 1]) {
      paint.grid(
        row.length - 1,
        1,
        0xffffff,
        (_, v, i) => {
          const [x, y, z] = row[i]!;
          return [s * x * (1 - v), y + v * (0.156 - y), z];
        },
        s !== end
      );
    }
  }
  trim.oval(rubber, [0, 0.32, 0], [0.57, 0.18, 1.84]);
}

function wheelGeometry(spokes: number) {
  const wheel = new Surface();
  // Axial offset and radius, from the outer bead across the tread to the inner bead.
  const profile = [
    [0.102, 0.219],
    [0.111, 0.25],
    [0.109, 0.288],
    [0.09, radius],
    [-0.09, radius],
    [-0.109, 0.29],
    [-0.109, 0],
  ] as const;
  wheel.grid(
    32,
    profile.length - 1,
    rubber,
    (u, _, __, j) => {
      const [x, r] = profile[j]!;
      return [x, r * cos(tau * u), r * sin(tau * u)];
    },
    false,
    true
  );
  const rim = (color: number, x: number, inner: number, outer: number) =>
    wheel.grid(
      32,
      1,
      color,
      (u, v) => {
        const r = outer + v * (inner - outer);
        return [x, r * cos(tau * u), r * sin(tau * u)];
      },
      true,
      true
    );
  rim(alloy, 0.105, 0.204, 0.225);
  rim(0x242631, 0.087, 0, 0.215);
  rim(0x616371, 0.091, 0.07, 0.163);
  rim(alloy, 0.115, 0, 0.044);
  rim(rubber, 0.116, 0, 0.023);
  for (let i = 0; i < spokes; i++) {
    const a = (tau * i) / spokes;
    wheel.bar(
      alloy,
      [0.106, 0.032 * cos(a), 0.032 * sin(a)],
      [0.1, 0.213 * cos(a + 0.19), 0.213 * sin(a + 0.19)],
      0.12 / spokes
    );
  }
  return wheel;
}

function cockpit(paint: Surface, trim: Surface, glass: Surface) {
  trim.oval(rubber, [0, 0.53, -0.18], [0.687, 0.092, 0.69]);
  trim.oval(leather, [0, 0.695, 0.325], [0.662, 0.086, 0.14]);
  trim.oval(rubber, [0, 0.761, -0.781], [0.68, 0.053, 0.155]);
  trim.oval(leather, [0, 0.668, -0.2], [0.096, 0.065, 0.435]);
  trim.bar(alloy, [0, 0.71, 0.036], [0, 0.8, 0.026], 0.013);
  trim.oval(rubber, [0, 0.8, 0.026], [0.031, 0.036, 0.031], 0.9);
  const screen = (u: number, v: number): Point => {
    const t = 2 * u - 1;
    return [
      t * (0.708 - 0.12 * v),
      0.743 + v * (0.472 - 0.036 * t * t),
      0.488 - 0.393 * v - (0.185 - v * 0.102) * t * t,
    ];
  };
  glass.grid(16, 3, 0x7bb5cc, screen);
  for (const v of [0, 1]) {
    for (let i = 0; i < 12; i++) {
      trim.bar(rubber, screen(i / 12, v), screen((i + 1) / 12, v), 0.024);
    }
  }
  trim.bar(rubber, [0, 1.21, 0.1], [0, 1.144, 0.07], 0.012);
  trim.oval(rubber, [0, 1.142, 0.07], [0.108, 0.032, 0.018]);
  trim.oval(alloy, [0, 1.142, 0.056], [0.096, 0.024, 0.007]);
  for (const s of [-1, 1]) {
    const edge = (s + 1) / 2;
    trim.bar(rubber, screen(edge, 0), screen(edge, 1), 0.035);
    trim.oval(rubber, [s * 0.651, 0.691, -0.188], [0.05, 0.073, 0.565]);
    trim.bar(
      rubber,
      [s * 0.731, 0.739, 0.208],
      [s * 0.846, 0.832, 0.182],
      0.031
    );
    paint.oval(
      0xffffff,
      [s * 0.868, 0.845, 0.184],
      [0.108, 0.057, 0.076],
      0.78
    );
    trim.oval(0x697f99, [s * 0.868, 0.845, 0.131], [0.087, 0.043, 0.022]);

    const x = s * 0.351;
    trim.oval(leather, [x, 0.657, -0.273], [0.224, 0.06, 0.263]);
    trim.oval(leather, [x, 0.804, -0.488], [0.211, 0.203, 0.072], 0.58, -0.21);
    trim.oval(rubber, [x, 1.016, -0.543], [0.132, 0.127, 0.078], 0.62, -0.15);
    trim.oval(0x3e3742, [x, 1.021, -0.604], [0.109, 0.098, 0.019], 0.64);
    for (const side of [-1, 1]) {
      trim.oval(
        rubber,
        [x + side * 0.184, 0.804, -0.448],
        [0.051, 0.167, 0.093],
        0.7,
        -0.21
      );
      trim.bar(
        0x636270,
        [x + side * 0.16, 0.788, -0.707],
        [x + side * 0.134, 1.026, -0.728],
        0.024
      );
    }
    for (let i = 0; i < 10; i++) {
      const hoop = (a: number): Point => [
        x + 0.134 * cos(a),
        1.026 + 0.086 * sin(a),
        -0.728,
      ];
      trim.bar(0x636270, hoop((i * PI) / 10), hoop(((i + 1) * PI) / 10), 0.024);
    }
  }
  const steering = (a: number): Point => [
    -0.351 + 0.156 * cos(a),
    0.819 + 0.15 * sin(a),
    0.097 + 0.049 * sin(a),
  ];
  for (let i = 0; i < 20; i++) {
    trim.bar(
      rubber,
      steering((tau * i) / 20),
      steering((tau * (i + 1)) / 20),
      0.016
    );
    if (i % 5 === 0 && i !== 5)
      trim.bar(
        0x535360,
        [-0.351, 0.819, 0.097],
        steering((tau * i) / 20),
        0.018
      );
  }
  trim.oval(rubber, [-0.351, 0.819, 0.097], [0.064, 0.05, 0.061]);
}

function fascia(
  id: VehicleId,
  paint: Surface,
  trim: Surface,
  lights: Surface,
  brakes: Surface
) {
  // Rear valance, diffuser, recessed plate and ducktail.
  paint.oval(0xffffff, [0, 0.423, -1.932], [0.741, 0.185, 0.095], 0.54);
  const belt = id === 'mx5' ? 0 : coupes[id].belt;
  paint.oval(0xffffff, [0, 0.835 + belt, -1.901], [0.665, 0.028, 0.099], 0.56);
  trim.oval(rubber, [0, 0.226, -1.94], [0.676, 0.093, 0.078]);
  for (const x of [-0.3, -0.15, 0, 0.15, 0.3]) {
    trim.oval(0x30303a, [x, 0.213, -1.993], [0.01, 0.077, 0.039]);
  }
  trim.oval(rubber, [0, 0.434, -2.02], [0.272, 0.096, 0.026]);
  trim.oval(0xf6e6c6, [0, 0.434, -2.044], [0.234, 0.068, 0.008], 0.25);
  // Stamped AL-05 plate, no canvas or texture allocation.
  const glyphs = ['abcefg', 'def', 'g', 'abcdef', 'acdfg'];
  const segments = [
    [-1, 1, 1, 1],
    [1, 1, 1, 0],
    [1, 0, 1, -1],
    [1, -1, -1, -1],
    [-1, -1, -1, 0],
    [-1, 0, -1, 1],
    [-1, 0, 1, 0],
  ] as const;
  glyphs.forEach((glyph, i) => {
    for (const letter of glyph) {
      const [a, b, c, d] = segments[letter.charCodeAt(0) - 97]!;
      const x = (i - 2) * 0.072;
      trim.bar(
        rubber,
        [x + a * 0.023, 0.434 + b * 0.04, -2.055],
        [x + c * 0.023, 0.434 + d * 0.04, -2.055],
        0.007
      );
    }
  });
  trim.oval(rubber, [0, 0.799 + belt, -1.978], [0.181, 0.021, 0.016]);
  brakes.oval(0xffffff, [0, 0.799 + belt, -1.995], [0.159, 0.012, 0.006]);
  trim.oval(rubber, [0, 0.368, 1.972], [0.468, 0.147, 0.035], 0.63);
  for (const y of [0.303, 0.361, 0.419]) {
    trim.bar(0x454451, [-0.413, y, 2.007], [0.413, y, 2.007], 0.009);
  }
  if (id !== 'mx5') coupeTrim(id, paint, trim, lights, brakes);
  else
    for (const s of [-1, 1]) {
      const x = s * 0.446;
      trim.oval(0x370e21, [s * 0.541, 0.674, -1.977], [0.174, 0.055, 0.022]);
      lights.oval(0xff5634, [s * 0.592, 0.677, -2], [0.105, 0.018, 0.009]);
      trim.oval(rubber, [x, 0.673, -1.99], [0.107, 0.107, 0.032], 1);
      trim.oval(0x701125, [x, 0.673, -2.012], [0.093, 0.093, 0.02], 1);
      brakes.grid(
        32,
        1,
        0xffffff,
        (u, v) => {
          const r = 0.089 - 0.033 * v;
          return [x + r * cos(tau * u), 0.673 + r * sin(tau * u), -2.035];
        },
        false,
        true
      );
      trim.oval(0x331328, [x, 0.673, -2.028], [0.049, 0.049, 0.009], 1);
      trim.oval(0x9e2131, [s * 0.594, 0.346, -2.01], [0.077, 0.017, 0.016]);
      trim.oval(rubber, [s * 0.529, 0.534, 1.974], [0.168, 0.052, 0.045], 0.84);
      lights.oval(
        0xffefd2,
        [s * 0.533, 0.539, 2.007],
        [0.131, 0.022, 0.021],
        0.8
      );
    }
  for (const s of [-1, 1]) {
    // Rolled metal exhaust tips with dark bores.
    const pipe = s * 0.488;
    trim.grid(
      20,
      2,
      alloy,
      (u, v) => {
        const r = v === 1 ? 0.042 : 0.054;
        return [
          pipe + r * cos(tau * u),
          0.218 + r * sin(tau * u),
          v === 0 ? -1.95 : -2.058,
        ];
      },
      false,
      true
    );
    trim.oval(0x080810, [pipe, 0.218, -2.044], [0.046, 0.046, 0.009], 1);
  }
}

function contactShadow() {
  const shade = new Surface();
  function patch(x: number, z: number, w: number, d: number, density: number) {
    shade.grid(
      32,
      5,
      0x090b1c,
      (u, v) => {
        const curve = (a: number) => Math.sign(a) * Math.abs(a) ** 0.55;
        return [
          x + w * v * curve(cos(tau * u)),
          0.026,
          z + d * v * curve(sin(tau * u)),
        ];
      },
      true,
      true,
      (_, v) => density * Math.min(1, (1 - v) * 2.6)
    );
  }
  patch(0, 0, 1.1, 2.28, 0.71);
  for (const s of [-1, 1]) {
    for (const z of [-axle, axle]) patch(s * track, z, 0.235, 0.36, 0.92);
  }
  return shade;
}

const movingParts = new WeakMap<
  TransformNode,
  {
    mesh: Mesh;
    dim: StandardMaterial;
    bright: StandardMaterial;
    wheels: Mesh[];
  }
>();

export function updateRoadster(
  car: TransformNode,
  pose: { x: number; y: number; z: number; yaw: number },
  braking: boolean,
  steering: number
) {
  const travel =
    (pose.x - car.position.x) * sin(pose.yaw) +
    (pose.z - car.position.z) * cos(pose.yaw);
  car.position.set(pose.x, pose.y, pose.z);
  car.rotation.y = pose.yaw;
  const parts = movingParts.get(car);
  if (!parts) return;
  const material = braking ? parts.bright : parts.dim;
  if (parts.mesh.material !== material) parts.mesh.material = material;
  for (const wheel of parts.wheels) {
    const left = wheel.position.x < 0;
    wheel.rotation.y =
      (left ? PI : 0) + (wheel.position.z > 0 ? steering * 0.44 : 0);
    wheel.rotation.x =
      (wheel.rotation.x + ((left ? -1 : 1) * travel) / wheel.position.y) % tau;
  }
}

function bakeModel(scene: Scene, id: VehicleId) {
  const paint = new Surface();
  const trim = new Surface();
  const glass = new Surface();
  const lights = new Surface();
  const brakes = new Surface();
  shell(paint, trim, id);
  if (id === 'mx5') cockpit(paint, trim, glass);
  else cabin(id, paint, trim, glass);
  fascia(id, paint, trim, lights, brakes);
  return {
    body: paint.bake(scene),
    details: trim.bake(scene),
    screen: glass.bake(scene),
    lamps: lights.bake(scene),
    tail: brakes.bake(scene),
    wheel: wheelGeometry(id === 'mx5' ? 10 : coupes[id].spokes).bake(scene),
  };
}

export function createCarFactory(scene: Scene, detail?: SceneDetail) {
  function finish(name: string, color: string, gloss: number) {
    const material = new StandardMaterial(name, scene);
    material.diffuseColor = Color3.FromHexString(color);
    material.specularColor = new Color3(gloss, gloss, gloss);
    material.specularPower = 24;
    return material;
  }
  const orange = finish('tangerine', '#ec572d', 0.46);
  const paints = [
    orange,
    finish('lagoon', '#36a8cf', 0.46),
    finish('sunrise', '#f4c24e', 0.46),
    finish('lime', '#93cb64', 0.46),
  ];
  const satin = finish('trim', '#ffffff', 0.085);
  const matte = finish('wheels', '#ffffff', 0.045);
  const windows = finish('windscreen', '#ffffff', 0.43);
  windows.alpha = 0.32;
  windows.backFaceCulling = false;
  const tinted = finish('tinted glass', '#ffffff', 0.65);
  const shade = finish('contact', '#000000', 0);
  shade.disableLighting = true;
  const bulbs = finish('running lights', '#ffffff', 0);
  bulbs.emissiveColor = new Color3(0.35, 0.24, 0.11);
  const dim = finish('tail', '#85081b', 0.09);
  dim.emissiveColor = new Color3(0.32, 0.008, 0.012);
  const bright = finish('braking', '#ff241c', 0.09);
  bright.emissiveColor = new Color3(1, 0.19, 0.09);

  const models = new Map<VehicleId, ReturnType<typeof bakeModel>>();
  const shadow = contactShadow().bake(scene);

  return (id: string, color: number, vehicleId: VehicleId): TransformNode => {
    let model = models.get(vehicleId);
    if (!model) {
      model = bakeModel(scene, vehicleId);
      models.set(vehicleId, model);
    }
    const { body, details, screen, lamps, tail, wheel } = model;
    const vehicle = playableVehicles[vehicleId].physics;
    const car = new TransformNode(id, scene);
    const widthScale = vehicle.width / 1.68;
    const lengthScale = vehicle.length / 3.95;
    body(car, 'body', paints[color] ?? orange);
    const trim = details(car, 'trim', satin);
    detail?.addTrim(trim);
    screen(car, 'windscreen', vehicleId === 'mx5' ? windows : tinted);
    lamps(car, 'lamps', bulbs);
    const wheels: Mesh[] = [];
    movingParts.set(car, {
      mesh: tail(car, 'brakes', dim),
      dim,
      bright,
      wheels,
    });
    shadow(car, 'contact', shade).hasVertexAlpha = true;
    // Scale the panels before adding the hubs so longer bodies keep round tyres.
    for (const panel of car.getChildMeshes()) {
      panel.scaling.set(widthScale, 1, lengthScale);
    }
    const tyreScale = vehicleId === 'mx5' ? 1 : 1.05;
    for (const s of [-1, 1]) {
      for (const z of [-axle, axle]) {
        const name = `wheel_${z > 0 ? 'f' : 'r'}${s > 0 ? 'r' : 'l'}`;
        const hub = wheel(car, name, matte);
        wheels.push(hub);
        hub.scaling.set(widthScale, tyreScale, tyreScale);
        hub.position.set(
          s * track * widthScale,
          radius * tyreScale,
          z * lengthScale
        );
        if (s < 0) hub.rotation.y = PI;
      }
    }
    return car;
  };
}
