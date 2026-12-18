import { statSync } from 'node:fs';
import {
  content,
  settings,
  type TrackConfig,
  type VehicleConfig,
} from '@game/content';
import { expect, test } from 'vitest';

test('ID уникальны внутри раздела и совпадают с ключами каталога', () => {
  for (const section of Object.values(content)) {
    for (const [key, config] of Object.entries(section)) {
      expect(config.id).toBe(key);
      expect(key).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
  }
});

test('трассы ссылаются на покрытия и вмещают всех игроков', () => {
  for (const track of Object.values(content.tracks)) {
    expect(Object.hasOwn(content.surfaces, track.surface)).toBe(true);
    expect(track.spawnPoints.length).toBeGreaterThanOrEqual(
      settings.maxPlayers
    );
    expect(track.checkpoints.length).toBeGreaterThan(0);
    for (const checkpoint of track.checkpoints)
      expect(checkpoint.radius).toBeGreaterThan(0);
  }
});

test('длительности погоды и времени суток положительны, дождь снижает сцепление', () => {
  const config = settings.environment;
  expect(config.initialHour).toBeGreaterThanOrEqual(0);
  expect(config.initialHour).toBeLessThan(24);
  expect(config.secondsPerHour).toBeGreaterThan(0);
  expect(config.minHoldSeconds).toBeGreaterThan(0);
  expect(config.maxHoldSeconds).toBeGreaterThanOrEqual(config.minHoldSeconds);
  expect(config.transitionSeconds).toBeGreaterThan(0);
  expect(config.rainGrip).toBeGreaterThan(0);
  expect(config.rainGrip).toBeLessThan(1);
});

test('физические параметры машин и покрытий положительны', () => {
  for (const vehicle of Object.values(content.vehicles)) {
    for (const value of Object.values(vehicle.physics)) {
      expect(Number.isFinite(value) && value > 0).toBe(true);
    }
  }
  for (const surface of Object.values(content.surfaces))
    expect(surface.grip).toBeGreaterThan(0);
});

test('полигоны имеют замкнутую ось дороги, покрытие и ограждения', () => {
  for (const area of Object.values(content.drivingAreas)) {
    expect(Object.hasOwn(content.surfaces, area.surface)).toBe(true);
    expect(area.roadWidth).toBeGreaterThan(content.vehicles.mx5.physics.width);
    expect(area.road.length).toBeGreaterThanOrEqual(3);
    expect(area.barriers.length).toBeGreaterThan(0);
    for (const [index, [x, y, z]] of area.road.entries()) {
      const [nextX, nextY, nextZ] = area.road[(index + 1) % area.road.length]!;
      expect(y).toBe(nextY);
      expect((nextX === x) !== (nextZ === z)).toBe(true);
    }
  }
});

test('указанные модели существуют в public/assets', () => {
  const entries: (VehicleConfig | TrackConfig)[] = [
    ...Object.values(content.vehicles),
    ...Object.values(content.tracks),
  ];
  for (const { model } of entries) {
    if (!model) continue;
    const file = new URL(`../../apps/client/public${model}`, import.meta.url);
    expect(statSync(file).isFile(), model).toBe(true);
  }
});
