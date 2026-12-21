import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { WeatherCar } from '../effects/rain.ts';

export type LampPost = { x: number; y: number; z: number; height: number };

// Project simple footprints onto the road in a single transparent batch.
// On high, the local depth map already includes nearby lamp posts.
export function createProjectedShadows(
  scene: Scene,
  posts: readonly LampPost[]
) {
  const mesh = new Mesh('sun shadows', scene);
  const material = new StandardMaterial('projected shade', scene);
  material.disableLighting = true;
  material.emissiveColor.set(0.032, 0.039, 0.096);
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const vertices = new VertexData();
  const coords = new Float32Array((posts.length + 4 * 3) * 12);
  const indices: number[] = [];
  for (let i = 0; i < coords.length / 3; i += 4)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  vertices.positions = coords;
  vertices.indices = indices;
  vertices.applyToMesh(mesh, true);
  let cursor = 0;
  // The margin includes all posts that could enter range before the next scan.
  const margin = 30;
  let centerX = 0,
    centerZ = 0,
    cachedRange = 0;
  let nearby: LampPost[] = [];
  function edge(x: number, y: number, z: number, dx: number, dz: number) {
    coords[cursor++] = x - dx;
    coords[cursor++] = y + 0.024;
    coords[cursor++] = z - dz;
    coords[cursor++] = x + dx;
    coords[cursor++] = y + 0.024;
    coords[cursor++] = z + dz;
  }
  return (
    direction: Vector3,
    range: number,
    strength: number,
    cars: readonly WeatherCar[],
    mappedRadius: number
  ) => {
    const player = cars[0];
    mesh.setEnabled(!!player && range > 0 && strength > 0.01);
    if (!player || !range || strength <= 0.01) return;
    material.alpha = 0.29 * strength;
    const slope = 1 / Math.max(0.35, -direction.y);
    const sx = direction.x * slope,
      sz = direction.z * slope;
    const width = 0.105 / Math.hypot(sx, sz);
    cursor = 0;
    if (
      cachedRange !== range ||
      (player.x - centerX) ** 2 + (player.z - centerZ) ** 2 >= margin ** 2
    ) {
      centerX = player.x;
      centerZ = player.z;
      cachedRange = range;
      nearby = posts.filter(
        ({ x, z }) =>
          (x - centerX) ** 2 + (z - centerZ) ** 2 <= (range + margin) ** 2
      );
    }
    for (const post of nearby) {
      const { x, y, z, height } = post;
      const distance2 = (x - player.x) ** 2 + (z - player.z) ** 2;
      if (distance2 > range ** 2 || distance2 < mappedRadius ** 2) continue;
      edge(x, y, z, -sz * width, sx * width);
      edge(x + height * sx, y, z + height * sz, sz * width, -sx * width);
    }
    for (let i = 0; i < Math.min(cars.length, 4); i++) {
      const { x, y, z, yaw } = cars[i]!;
      const dx = Math.sin(yaw),
        dz = Math.cos(yaw);
      const cx = x + 0.39 * sx,
        cz = z + 0.39 * sz;
      const halfWidth = 0.83 + 0.34 * Math.abs(sx * dz - sz * dx);
      const halfLength = 1.89 + 0.3 * Math.abs(sx * dx + sz * dz);
      // Narrow both ends to follow the curved bumpers of the roadster.
      for (let section = -1; section <= 1; section++) {
        const from =
          section === -1
            ? -halfLength
            : (2 * section - 1) * (halfLength - 0.54);
        const to =
          section === 1 ? halfLength : (2 * section + 1) * (halfLength - 0.54);
        const rear = section === -1 ? 0.58 : halfWidth;
        const front = section === 1 ? 0.58 : halfWidth;
        edge(cx + dx * from, y, cz + dz * from, dz * rear, -dx * rear);
        edge(cx + dx * to, y, cz + dz * to, -dz * front, dx * front);
      }
    }
    coords.fill(0, cursor);
    mesh.updateVerticesData('position', coords);
  };
}
