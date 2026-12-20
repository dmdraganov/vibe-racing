import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sources = { '370z': 'Nissan-370Z', mx5: 'Mazda-MX5-ND' };
const limits = [40_000, 16_000, 6_000, 2_000];
const lights = ['headlights', 'taillights', 'brake_lights'];
const origin = [0, 0, 0];

function inspect(path) {
  const data = readFileSync(path);
  assert(
    data.toString('ascii', 0, 4) === 'glTF' && data.readUInt32LE(4) === 2,
    'Ожидается GLB 2.0'
  );
  assert.equal(data.readUInt32LE(8), data.length, 'Неверная длина GLB');
  assert.equal(data.toString('ascii', 16, 20), 'JSON', 'Нет блока JSON');
  const gltf = JSON.parse(
    data.toString('utf8', 20, 20 + data.readUInt32LE(12))
  );
  const nodes = new Map();
  const min = origin.map(() => Infinity);
  const max = origin.map(() => -Infinity);
  let triangles = 0;

  function visit(index, parent, offset) {
    const node = gltf.nodes[index];
    const {
      name,
      translation = origin,
      rotation = [0, 0, 0, 1],
      scale = [1, 1, 1],
    } = node;
    assert(
      name && !nodes.has(name),
      `Нет имени или повтор узла ${index}: ${name}`
    );
    // У исходных машин только переносы: границы POSITION сдвигаются вместе с узлом.
    assert(
      !node.matrix && rotation.join() === '0,0,0,1' && scale.join() === '1,1,1',
      `${name}: ожидается только translation`
    );
    const world = offset.map((value, i) => value + translation[i]);
    const materials = new Set();
    nodes.set(name, { parent, translation, materials });

    if (node.mesh !== undefined) {
      for (const primitive of gltf.meshes[node.mesh].primitives) {
        const position = gltf.accessors[primitive.attributes.POSITION];
        const count =
          gltf.accessors[primitive.indices ?? primitive.attributes.POSITION]
            .count;
        assert(
          (primitive.mode ?? 4) === 4 && count > 0 && count % 3 === 0,
          `${name}: ожидаются треугольники`
        );
        triangles += count / 3;
        materials.add(gltf.materials?.[primitive.material]?.name);
        for (const [i, shift] of world.entries()) {
          min[i] = Math.min(min[i], shift + position.min[i]);
          max[i] = Math.max(max[i], shift + position.max[i]);
        }
      }
    }
    for (const child of node.children ?? []) visit(child, name, world);
  }

  for (const root of gltf.scenes[gltf.scene ?? 0].nodes)
    visit(root, null, origin);
  assert(
    nodes.get('body')?.materials.has('body_paint'),
    'Нет body_paint на body'
  );
  for (const corner of ['fl', 'fr', 'rl', 'rr']) {
    const wheel = nodes.get(`wheel_${corner}`);
    assert(
      wheel?.materials.size && wheel.parent === `steer_${corner}`,
      `Нет колеса на ступице ${corner}`
    );
  }
  for (const light of lights) {
    assert(
      nodes.get(light)?.materials.has(light),
      `Нет геометрии с материалом ${light} на одноимённом узле`
    );
    for (const [name, node] of nodes) {
      assert(
        name === light || !node.materials.has(light),
        `${light} также назначен на ${name}`
      );
    }
  }
  return { nodes, triangles, size: max.map((value, i) => value - min[i]) };
}

function compare(model, source) {
  for (const [name, expected] of source.nodes) {
    const node = model.nodes.get(name);
    assert(node, `Нет узла ${name}`);
    assert.equal(node.parent, expected.parent, `${name}: изменён родитель`);
    assert(
      expected.translation.every(
        (v, i) => Math.abs(node.translation[i] - v) <= 1e-6
      ),
      `${name}: изменён translation`
    );
  }
  assert.equal(model.nodes.size, source.nodes.size, 'Лишние узлы в сцене');
  for (const [i, value] of model.size.entries()) {
    const delta = Math.abs(value - source.size[i]);
    assert(
      delta <= 0.01 + 1e-9,
      `Габарит по ${'XYZ'[i]} отличается на ${(delta * 100).toFixed(2)} см`
    );
  }
}

for (const [id, original] of Object.entries(sources)) {
  const dir = `assets/vehicles/${id}`;
  let source;
  try {
    source = inspect(`${dir}/${original}.glb`);
  } catch (error) {
    console.error(`${original}: ${error.message}`);
    process.exitCode = 1;
    continue;
  }
  let previous = source.triangles;
  for (const [level, limit] of limits.entries()) {
    const file = `${id}-lod${level}.glb`;
    try {
      const model = inspect(`${dir}/${file}`);
      const before = previous;
      previous = model.triangles;
      compare(model, source);
      assert(
        model.triangles <= limit,
        `${model.triangles} треугольников при лимите ${limit}`
      );
      assert(
        model.triangles < before,
        `Число треугольников не убывает: ${before} → ${model.triangles}`
      );
      const size = model.size.map((v) => v.toFixed(3)).join(' × ');
      console.log(`${file}: ${model.triangles}/${limit} треуг., XYZ ${size} м`);
    } catch (error) {
      console.error(`${file}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}
