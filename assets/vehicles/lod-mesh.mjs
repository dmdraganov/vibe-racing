import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { readFileSync } from 'node:fs';

await MeshoptSimplifier.ready;

// Only the tightly packed streams emitted by geometryWriter are accepted.
export function readHighPoly(path) {
  const file = readFileSync(path);
  const end = 20 + file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, end));
  function bytes(view) {
    const { byteOffset, byteLength, byteStride } = doc.bufferViews[view];
    if (byteStride) throw Error('Interleaved source geometry');
    const start = end + 8 + byteOffset;
    return file.subarray(start, start + byteLength);
  }
  function data(index) {
    if (index === undefined) return;
    const a = doc.accessors[index];
    const b = bytes(a.bufferView);
    const ArrayType = {
      5121: Uint8Array,
      5123: Uint16Array,
      5125: Uint32Array,
      5126: Float32Array,
    }[a.componentType];
    if (!ArrayType || a.byteOffset || a.sparse)
      throw Error('Unsupported source accessor');
    const values = new ArrayType(
      b.buffer,
      b.byteOffset,
      b.length / ArrayType.BYTES_PER_ELEMENT
    );
    if (a.type === 'SCALAR') return Array.from(values);
    const width = Number(a.type.at(-1));
    return Array.from({ length: a.count }, (_, i) =>
      Array.from(values.subarray(i * width, (i + 1) * width))
    );
  }
  const meshes = doc.meshes.map(({ primitives }) =>
    primitives.map(({ attributes, indices, material }) => ({
      name: doc.materials[material].name,
      material: doc.materials[material],
      p: data(attributes.POSITION),
      norm: data(attributes.NORMAL),
      uv: data(attributes.TEXCOORD_0),
      tan: data(attributes.TANGENT),
      ao: data(attributes.COLOR_0)?.map((c) => c[0] / 255),
      idx: data(indices),
    }))
  );
  return {
    nodes: doc.nodes,
    meshes,
    image: (index) => bytes(doc.images[doc.textures[index].source].bufferView),
  };
}

// Allocate independently to keep the roof, cockpit and lights from competing
// with hundreds of small trim components for the same collapse budget.
const budgets = {
  body_paint: [11700, 5400, 2050, 790],
  'Laminated windshield': [1800, 780, 300, 100],
  headlights: [680, 240, 76, 24],
  taillights: [1040, 470, 160, 94],
  brake_lights: [460, 180, 60, 18],
  steer: [108, 40, 0, 0],
  trim: [12700, 4700, 1880, 565],
};

function trimWeight(mesh) {
  const importance = {
    'Carbon bonnet': 2.3,
    'Anthracite hide': 1.65,
    'Carbon splitter': 1.4,
    'Graphite satin': 1.25,
    'Polished chrome': 0.62,
    'Black anodised radiator': 0.38,
  };
  return mesh.idx.length * (importance[mesh.name] ?? 1);
}

export function reduceParts(parts, level, group) {
  const trimTotal = parts.reduce((sum, m) => sum + trimWeight(m), 0);
  const results = [];
  for (const mesh of parts) {
    let target = budgets[group ?? mesh.name][level];
    if (group === 'trim')
      target = Math.round((target * trimWeight(mesh)) / trimTotal);
    // Thin chrome rings on the projector lenses and badges are sub-components
    // of the same primitive as the exhaust tips.
    if (mesh.name === 'Polished chrome') target += [1450, 360, 0, 0][level];
    if (mesh.name === 'Projector crystal') target += [400, 90, 0, 0][level];
    if (!target) continue;
    const { p, norm, idx, ao } = mesh;
    if (idx.length <= target * 3) {
      results.push(mesh);
      continue;
    }
    // Keep source normals and UVs at surviving vertices. A lower weight on
    // small trim lets thin rings simplify before large panels lose their shape.
    const weight = group ? 0.035 : 0.14;
    const weights = [weight, weight, weight];
    if (ao) weights.push(0.025);
    const attributes = ao ? norm.flatMap((v, i) => [...v, ao[i]]) : norm.flat();
    const locked = new Uint8Array(p.length);
    for (let axis = 0; axis < 3; axis++) {
      for (const sign of [-1, 1]) {
        const extreme = p.reduce(
          (best, v, i) => (sign * v[axis] > sign * p[best][axis] ? i : best),
          0
        );
        locked[extreme] = 1;
      }
    }
    // Keep the side skirts and the thin rear aerofoil at long range.
    const flags = ['Permissive'];
    if (mesh.name !== 'Carbon splitter' || level < 3) flags.push('Prune');
    const [indices] = MeshoptSimplifier.simplifyWithAttributes(
      new Uint32Array(idx),
      new Float32Array(p.flat()),
      3,
      new Float32Array(attributes),
      weights.length,
      weights,
      locked,
      target * 3,
      1,
      flags
    );
    if (!indices.length) continue;
    const [remap, count] = MeshoptSimplifier.compactMesh(indices);
    const reduced = { ...mesh, idx: Array.from(indices) };
    for (const key of ['p', 'norm', 'uv', 'tan', 'ao']) {
      if (!mesh[key]) continue;
      const values = Array(count);
      remap.forEach((v, i) => {
        if (v < count) values[v] = mesh[key][i];
      });
      reduced[key] = values;
    }
    results.push(reduced);
  }
  return results;
}

// Each mirror is a disconnected shell that can collapse completely at LOD3.
// Retain the six extremal points of each housing as an octahedron.
export function farMirrors(trim) {
  const shell = trim.find((m) => m.name === 'Carbon splitter');
  const p = [],
    norm = [],
    idx = [];
  for (const sign of [-1, 1]) {
    const points = shell.p.filter(
      ([x, y, z]) => sign * x > 0.76 && y > 0.82 && z > 0
    );
    const start = p.length;
    for (let axis = 0; axis < 3; axis++) {
      for (const d of [-1, 1]) {
        p.push(
          points.reduce((best, v) => (d * v[axis] > d * best[axis] ? v : best))
        );
        norm.push([0, 1, 2].map((k) => (k === axis ? d : 0)));
      }
    }
    for (let x = 0; x < 2; x++)
      for (let y = 0; y < 2; y++)
        for (let z = 0; z < 2; z++) {
          const a = start + x,
            b = start + 2 + y,
            c = start + 4 + z;
          if ((x + y + z) % 2) idx.push(a, b, c);
          else idx.push(a, c, b);
        }
  }
  return { name: shell.name, p, norm, idx };
}
