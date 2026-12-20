// Keep complete rows so the seam and the cross-section stay intact. Test
// every original sample against the chord, including the shading normals.
export function adaptiveRows({ p, norm }, base, stride, count) {
  const rows = [0];
  function split(a, b) {
    let worst = 1;
    let cut;
    for (let j = a + 1; j < b; j++) {
      const t = (j - a) / (b - a);
      for (let i = base; i < base + stride; i++) {
        const error = (values) => {
          const x = values[i + a * stride];
          const y = values[i + b * stride];
          const z = values[i + j * stride];
          return Math.hypot(...z.map((v, k) => v - x[k] - (y[k] - x[k]) * t));
        };
        // 0.35 mm in model space and about two degrees in normal direction.
        const score = Math.max(error(p) / 0.00035, error(norm) / 0.035);
        if (score > worst) {
          worst = score;
          cut = j;
        }
      }
    }
    if (cut !== undefined) {
      split(a, cut);
      split(cut, b);
    } else rows.push(b);
  }
  split(0, count);
  return rows;
}

// Compact after all deformations and cavity shading. Only identical exported
// vertices within a material can share an index, including UV and tangent seams.
export function geometryWriter() {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  const streams = [];
  let size = 0;

  function append(bytes, target) {
    const pad = (4 - (bytes.length % 4)) % 4;
    const byteOffset = size;
    chunks.push(bytes, Buffer.alloc(pad));
    size += bytes.length + pad;
    return (
      bufferViews.push({
        buffer: 0,
        byteOffset,
        byteLength: bytes.length,
        target,
      }) - 1
    );
  }

  function pack(array, type, count, metadata = {}) {
    const bytes = Buffer.from(array.buffer);
    const index = array instanceof Uint16Array;
    const componentType = index
      ? 5123
      : array instanceof Uint8Array
        ? 5121
        : 5126;
    const existing = streams.findIndex(
      (b, i) =>
        accessors[i].componentType === componentType &&
        accessors[i].type === type &&
        b.equals(bytes)
    );
    if (existing >= 0) return existing;
    streams.push(bytes);
    return (
      accessors.push({
        bufferView: append(bytes, index ? 34963 : 34962),
        type,
        componentType,
        count,
        ...metadata,
      }) - 1
    );
  }

  function primitive(material, { p, norm, idx, ao }, uv, tan) {
    const fields = { POSITION: p, NORMAL: norm };
    if (uv) fields.TEXCOORD_0 = uv;
    if (tan) fields.TANGENT = tan;
    if (ao)
      fields.COLOR_0 = Array.from(ao, (value) => {
        const c = Math.round(value * 255);
        return [c, c, c, 255];
      });
    const columns = Object.values(fields);
    if (columns.some((values) => values.length !== p.length))
      throw Error('Mismatched vertex attributes for material ' + material);
    const ids = new Map();
    const source = [];
    const remap = [];
    const indices = idx.map((i) => {
      if (remap[i] !== undefined) return remap[i];
      if (!Number.isInteger(i) || i < 0 || i >= p.length)
        throw Error('Invalid vertex index ' + i);
      const row = new Float32Array(columns.flatMap((values) => values[i]));
      const key = Buffer.from(row.buffer).toString('latin1');
      if (!ids.has(key)) ids.set(key, source.push(i) - 1);
      return (remap[i] = ids.get(key));
    });
    if (source.length > 65535)
      throw Error('Primitive exceeds 16-bit index range');
    const attributes = {};
    for (const [name, values] of Object.entries(fields)) {
      const data = source.flatMap((i) => values[i]);
      const width = values[0].length;
      const type = 'VEC' + width;
      if (name === 'COLOR_0') {
        attributes[name] = pack(new Uint8Array(data), type, source.length, {
          normalized: true,
        });
        continue;
      }
      const array = new Float32Array(data);
      if (!array.every(Number.isFinite)) throw Error('Nonfinite ' + name);
      const bounds = {};
      if (name === 'POSITION') {
        bounds.min = Array(width).fill(Infinity);
        bounds.max = Array(width).fill(-Infinity);
        array.forEach((v, i) => {
          const axis = i % width;
          bounds.min[axis] = Math.min(bounds.min[axis], v);
          bounds.max[axis] = Math.max(bounds.max[axis], v);
        });
      }
      attributes[name] = pack(array, type, source.length, bounds);
    }
    return {
      material,
      attributes,
      indices: pack(new Uint16Array(indices), 'SCALAR', indices.length),
    };
  }

  return {
    chunks,
    bufferViews,
    accessors,
    append,
    primitive,
    get size() {
      return size;
    },
  };
}
