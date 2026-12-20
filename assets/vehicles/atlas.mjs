import { crc32, deflateSync } from 'node:zlib';
import { tiles } from './mx5/textures.mjs';

const separate = new Set([
  'body_paint',
  'Laminated windshield',
  'headlights',
  'taillights',
  'brake_lights',
  'Directional tread',
  'Ribbed sidewall',
  'Machined rotor',
]);

const patterns = new Map([
  // The bonnet uses a 72 mm tile. Its weave averages out at atlas resolution.
  ['Carbon splitter', 'carbon'],
  ['Anthracite hide', 'leather'],
]);

// Mean multipliers of the grayscale maps embedded by the 370Z generator.
const nissanMaps = new Map([
  ['Carbon bonnet', [0.43, 0.72]],
  ['Sport rubber', [0.605, 0.808]],
  ['Brushed alloy', [0.61, 0.745]],
  ['Forged gunmetal', [0.755, 0.788]],
]);

function swatch(car, { name, material }) {
  const pbr = material.pbrMetallicRoughness ?? {};
  const pattern = patterns.get(name);
  let color = pbr.baseColorFactor?.slice(0, 3) ?? [1, 1, 1];
  let roughness = pbr.roughnessFactor ?? 1;
  const metal = pbr.metallicFactor ?? 1;
  const [albedoScale, roughnessScale] = nissanMaps.get(name) ?? [1, 1];
  if (car === '370z') {
    if (pbr.baseColorTexture) color = color.map((v) => v * albedoScale);
    if (pbr.metallicRoughnessTexture) roughness *= roughnessScale;
  } else if (pattern) {
    // MX-5 compensates the base factor for its tile and stores roughness in G.
    const hide = pattern === 'leather';
    if (pbr.baseColorTexture)
      color = color.map((v) => v * (hide ? 0.615 : 0.43));
    if (pbr.metallicRoughnessTexture) roughness *= hide ? 0.59 : 0.27;
  }
  return { name, color, roughness, metal, pattern };
}

function uint32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function chunk(type, data) {
  const payload = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([uint32(data.length), payload, uint32(crc32(payload))]);
}

export function png(size, rows, channels = 3, level = 9) {
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk(
      'IHDR',
      Buffer.concat([
        uint32(size),
        uint32(size),
        Buffer.from([8, channels === 4 ? 6 : 2, 0, 0, 0]),
      ])
    ),
    chunk('IDAT', deflateSync(rows, { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const byte = (v) => Math.round(255 * Math.max(0, Math.min(1, v)));
const srgb = (v) =>
  byte(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function draw(cell, size, base, mr) {
  const { x, y, width, color, roughness, metal, pattern } = cell;
  // Repeat a small tile in the image, never wrap individual mesh vertices.
  const period = Math.min(width, 128);
  const rgb = color.map(srgb);
  for (let j = 0; j < width; j++) {
    for (let i = 0; i < width; i++) {
      const offset = (y + j) * (3 * size + 1) + 1 + (x + i) * 3;
      let light = 1;
      let rough = roughness;
      if (pattern) {
        const u = ((i % period) + 0.5) / period;
        const v = ((j % period) + 0.5) / period;
        const [a, r] = tiles[pattern][3](u, v, 0.5);
        const hide = pattern === 'leather';
        light = a / (hide ? 0.79 : 0.69);
        rough += r - (hide ? 0.59 : 0.27);
      }
      for (let k = 0; k < 3; k++)
        base[offset + k] = Math.min(255, Math.round(rgb[k] * light));
      mr[offset] = 255;
      mr[offset + 1] = byte(rough);
      mr[offset + 2] = byte(metal);
    }
  }
}

function coordinates(cell, size, bounds) {
  const { x, y, width, pattern } = cell;
  const u = (x + width / 2) / size;
  const v = (y + width / 2) / size;
  if (!pattern) return () => [u, v];

  // Fit both axes uniformly, leaving a mipmap gutter around the pattern.
  const [minU, minV, maxU, maxV] = bounds;
  const scale =
    (0.75 * width) / size / Math.max(maxU - minU, maxV - minV, 1e-6);
  const centerU = (minU + maxU) / 2;
  const centerV = (minV + maxV) / 2;
  const limit = (0.375 * width) / size;
  const clamp = (d) => Math.max(-limit, Math.min(limit, d));
  return ([s, t]) => {
    return [u + clamp((s - centerU) * scale), v + clamp((t - centerV) * scale)];
  };
}

function project([x, y, z]) {
  return [x + 0.45 * y, z + 0.65 * y];
}

function include(b, [u, v]) {
  b[0] = Math.min(b[0], u);
  b[1] = Math.min(b[1], v);
  b[2] = Math.max(b[2], u);
  b[3] = Math.max(b[3], v);
}

export function atlas(car, level, high, addTexture) {
  const cells = new Map();
  for (const part of high) {
    if (separate.has(part.name)) continue;
    if (!cells.has(part.name)) {
      const cell = swatch(car, part);
      if (level >= 2) cell.pattern = undefined;
      cell.bounds = [Infinity, Infinity, -Infinity, -Infinity];
      cell.uvBounds = [...cell.bounds];
      cells.set(part.name, cell);
    }
    const cell = cells.get(part.name);
    if (!cell.pattern) continue;
    for (let i = 0; i < part.p.length; i++) {
      include(cell.bounds, project(part.p[i]));
      if (part.uv?.[i]) include(cell.uvBounds, part.uv[i]);
    }
  }

  const entries = [...cells.values()];
  const detailed = entries.filter((cell) => cell.pattern);
  const flat = entries.filter((cell) => !cell.pattern);
  const size = detailed.length ? (level === 0 ? 512 : 256) : 64;
  const base = Buffer.alloc(size * (3 * size + 1));
  const mr = Buffer.alloc(base.length);
  function place(list, columns, top) {
    const width = size / columns;
    for (const [i, cell] of list.entries()) {
      cell.x = (i % columns) * width;
      cell.y = top + Math.floor(i / columns) * width;
      cell.width = width;
      cell.projected = coordinates(cell, size, cell.bounds);
      if (Number.isFinite(cell.uvBounds[0])) {
        cell.uv = coordinates(cell, size, cell.uvBounds);
      }
      draw(cell, size, base, mr);
    }
  }
  const top = detailed.length ? size / 2 : 0;
  let columns = 4;
  while (columns ** 2 * (1 - top / size) < flat.length) columns *= 2;
  place(detailed, 2, 0);
  place(flat, columns, top);

  const name = `${car} trim LOD${level}`;
  const material = {
    name,
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorTexture: addTexture(`${name} albedo`, png(size, base)),
      metallicRoughnessTexture: addTexture(
        `${name} metallicRoughness`,
        png(size, mr)
      ),
    },
  };

  return function combine(primitives) {
    const result = { p: [], norm: [], idx: [], uv: [], ao: [], material };
    for (const part of primitives) {
      if (separate.has(part.name)) continue;
      const cell = cells.get(part.name);
      if (!cell) throw new Error(`Unknown ${car} trim material: ${part.name}`);
      const offset = result.p.length;
      for (let i = 0; i < part.p.length; i++) {
        result.p.push(part.p[i]);
        result.norm.push(part.norm[i]);
        const uv = part.uv?.[i];
        result.uv.push(
          cell.uv && uv ? cell.uv(uv) : cell.projected(project(part.p[i]))
        );
        result.ao.push(part.ao?.[i] ?? 1);
      }
      for (const index of part.idx) result.idx.push(offset + index);
    }
    return result;
  };
}
