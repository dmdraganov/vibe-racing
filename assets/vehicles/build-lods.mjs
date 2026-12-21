import { readFileSync, writeFileSync } from 'node:fs';
import { geometryWriter } from './geometry.mjs';
import { readHighPoly, reduceParts, farMirrors } from './lod-mesh.mjs';
import { atlas } from './atlas.mjs';
import { buildWheel, wheelMaterial } from './wheels.mjs';
import { bake } from './mx5/cavities.mjs';
import { vehicleIds, vehicleProfile } from './registry.mjs';

function build(car, high, level) {
  const writer = geometryWriter();
  const nodes = structuredClone(high.nodes);
  const meshes = [],
    images = [],
    textures = [],
    materials = [];
  function addTexture(name, bytes) {
    const source =
      images.push({
        name,
        mimeType: 'image/png',
        bufferView: writer.append(bytes),
      }) - 1;
    return { index: textures.push({ name, source }) - 1 };
  }
  function primitive(part) {
    let id = materials.findIndex((m) => m.name === part.material.name);
    if (id < 0) id = materials.push(part.material) - 1;
    return writer.primitive(id, part, part.uv, part.tan);
  }
  function body(parts) {
    const trim = parts.filter(
      (m) => !['body_paint', 'Laminated windshield'].includes(m.name)
    );
    const combine = atlas(car, level, trim, addTexture);
    const panels = reduceParts(
      parts.filter((m) => !trim.includes(m)),
      level
    );
    const paint = panels.find((m) => m.name === 'body_paint');
    if (paint.uv) {
      paint.material = structuredClone(paint.material);
      const m = paint.material,
        pbr = m.pbrMetallicRoughness;
      if (level === 0) {
        for (const [obj, key] of [
          [pbr, 'baseColorTexture'],
          [pbr, 'metallicRoughnessTexture'],
          [m, 'normalTexture'],
        ]) {
          obj[key] = addTexture(key, high.image(obj[key].index));
        }
      } else {
        // The flake pattern is subpixel at distance. Keep its average reflectance.
        pbr.baseColorFactor = pbr.baseColorFactor.map((v, i) =>
          i === 3 ? v : v * 0.747
        );
        pbr.roughnessFactor = 0.231;
        delete pbr.baseColorTexture;
        delete pbr.metallicRoughnessTexture;
        delete m.normalTexture;
        delete paint.uv;
        delete paint.tan;
      }
    }
    const gap = car.windshieldGap?.[level];
    if (gap) {
      // The glass sits on a closed roof. Compensate for chord error at distance.
      const glass = panels.find((m) => m.name === 'Laminated windshield');
      glass.p = glass.p.map(([x, y, z]) => {
        const outer = Math.abs(x) > 0.58;
        return [
          x + (outer ? Math.sign(x) * gap : 0),
          y + gap * Math.min(1, Math.max(0, (1.335 - y) / 0.07)),
          z + gap * Math.sign(z),
        ];
      });
    }
    const reduced = reduceParts(trim, level, 'trim');
    if (level === 3) reduced.push(farMirrors(trim));
    return [...panels, combine(reduced)];
  }
  const wheel = wheelMaterial(
    car,
    level,
    high.meshes[nodes.find((n) => n.name === 'wheel_fr').mesh],
    addTexture
  );
  const shared = new Map();
  for (const node of nodes) {
    const { name, mesh } = node;
    const source = high.meshes[mesh];
    const steering = name.startsWith('steer_');
    const key = steering ? `steer_${name.at(-1)}` : mesh;
    if (shared.has(key)) {
      node.mesh = shared.get(key);
      continue;
    }
    let parts;
    if (name === 'body') parts = body(source);
    else if (name.startsWith('wheel_'))
      parts = [
        buildWheel(car.wheel, level, name.endsWith('l') ? -1 : 1, wheel),
      ];
    else parts = reduceParts(source, level, steering ? 'steer' : undefined);
    if (!parts.length) {
      if (!steering) throw Error(`Missing ${name} LOD${level}`);
      delete node.mesh;
      continue;
    }
    node.mesh = meshes.push({ name, primitives: parts.map(primitive) }) - 1;
    shared.set(key, node.mesh);
  }
  const { chunks, size, accessors, bufferViews } = writer;
  const doc = {
    asset: {
      version: '2.0',
      generator: `AFTERLIGHT / ${car.id} LOD${level}`,
    },
    extensionsUsed: ['KHR_materials_clearcoat'],
    scenes: [{ nodes: [0] }],
    scene: 0,
    nodes,
    meshes,
    materials,
    images,
    textures,
    buffers: [{ byteLength: size }],
    bufferViews,
    accessors,
  };
  const json = Buffer.from(JSON.stringify(doc));
  const pad = Buffer.alloc((4 - (json.length % 4)) % 4, 32);
  const words = (...v) => Buffer.from(new Uint32Array(v).buffer);
  return Buffer.concat([
    words(
      0x46546c67,
      2,
      28 + json.length + pad.length + size,
      json.length + pad.length,
      0x4e4f534a
    ),
    json,
    pad,
    words(size, 0x004e4942),
    ...chunks,
  ]);
}

const check = process.argv.includes('--check');
for (const id of vehicleIds) {
  const car = vehicleProfile(id);
  const dir = new URL(`./${id}/`, import.meta.url);
  const high = readHighPoly(new URL(car.source, dir));
  if (car.bakeCavities) {
    const parts = high.nodes.map(({ mesh }, id) => [
      id,
      new Map(high.meshes[mesh].map((m) => [m.name, m])),
    ]);
    bake(parts, high.nodes, 'Laminated windshield');
    for (const part of high.meshes[0]) {
      if (part.ao) part.ao = Array.from(part.ao, (x) => 0.55 + 0.45 * x);
    }
  }
  for (const [level, file] of car.files.entries()) {
    const bytes = build(car, high, level);
    const target = new URL(file, dir);
    if (check) {
      if (!bytes.equals(readFileSync(target))) {
        console.error(
          `${file}: результат сборки отличается от сохранённого файла`
        );
        process.exitCode = 1;
      }
    } else writeFileSync(target, bytes);
    console.log(file, bytes.length);
  }
}
