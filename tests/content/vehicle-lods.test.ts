import { readFileSync, statSync } from 'node:fs';
import { playableVehicles } from '@game/content';
import { expect, test } from 'vitest';
import { vehicleIds, vehicleProfile } from '../../assets/vehicles/registry.mjs';
import {
  carThresholds,
  createVehicleLods,
  vehicleLodPath,
} from '../../apps/client/src/game/rendering/vehicle-lods.ts';

const imported = Object.values(playableVehicles).filter(
  (car) => 'model' in car
);

test('реестр профилей совпадает со списком машин с GLB в каталоге', () => {
  expect([...vehicleIds].sort()).toEqual(imported.map(({ id }) => id).sort());
  expect(() => vehicleProfile('unknown')).toThrow(/Unknown vehicle profile/);
  for (const id of vehicleIds) {
    const { source, wheel } = vehicleProfile(id);
    const original = new URL(
      `../../assets/vehicles/${id}/${source}`,
      import.meta.url
    );
    expect(statSync(original).isFile(), id).toBe(true);
    expect(wheel.scale, id).toBeGreaterThan(0);
    expect(wheel.count, id).toBeGreaterThan(0);
    expect(wheel.spoke(0, 0.5, 1).every(Number.isFinite), id).toBe(true);
  }
});

test('игровые LOD совпадают с проверенными GLB для каждой машины', () => {
  for (const { id, model } of imported) {
    const { files } = vehicleProfile(id);
    const base = `/assets/vehicles/${id}/`;
    expect(model).toBe(base + files[0]);
    expect(files).toHaveLength(carThresholds.length + 1);
    for (const [level, name] of files.entries()) {
      expect(name).toBe(`${id}-lod${level}.glb`);
      const path = base + name;
      expect(vehicleLodPath(model, level)).toBe(path);
      const file = readFileSync(
        new URL(`../../apps/client/public${path}`, import.meta.url)
      );
      expect(file.toString('ascii', 0, 4), path).toBe('glTF');
      expect(
        file.equals(readFileSync(new URL(`../..${path}`, import.meta.url))),
        path
      ).toBe(true);
    }
  }
});

test('после сбоя нужный LOD заменяет дальний без промежуточного исчезновения', async () => {
  let time = 0;
  const visible: (number | null)[] = [];
  const select = createVehicleLods<{ level: number }>(
    async (level) =>
      level === 0 && !time
        ? { status: 'unavailable' }
        : { status: 'loaded', model: { level } },
    (model) => visible.push(model?.level ?? null),
    () => time
  );
  await select(3);
  await select(0);
  time = 500;
  await select(0);
  expect(visible).toEqual([3]);
  time = 1000;
  await select(0);
  expect(visible).toEqual([3, 0]);
});

test('полный отказ загрузки сообщает об ошибке, повтор возвращает нужный LOD', async () => {
  let time = 0;
  const visible: (number | null)[] = [];
  const select = createVehicleLods<{ level: number }>(
    async (level) =>
      time === 0
        ? { status: 'unavailable' }
        : { status: 'loaded', model: { level } },
    (model) => visible.push(model?.level ?? null),
    () => time
  );
  await select(0);
  expect(visible).toEqual([null]);
  time = 1500;
  await select(2);
  expect(visible).toEqual([null, 2]);
});

test('повторы ограничены, неверная структура не вызывает повторную загрузку', async () => {
  let time = 0;
  const visible: (number | null)[] = [];
  const select = createVehicleLods<{ level: number }>(
    async (level) => {
      if (level === 1 || time > 5000)
        return { status: 'loaded', model: { level } };
      return { status: level === 2 ? 'invalid' : 'unavailable' };
    },
    (model) => visible.push(model?.level ?? null),
    () => time
  );
  await select(0);
  await select(2);
  time = 1000;
  await select(0);
  time = 5000;
  await select(0);
  time = 60000;
  await select(0);
  await select(2);
  expect(visible).toEqual([1]);
});
