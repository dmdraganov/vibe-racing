import { statSync } from 'node:fs';
import { content, settings, type TrackConfig, type VehicleConfig } from '@game/content';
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
    expect(track.spawnPoints.length).toBeGreaterThanOrEqual(settings.maxPlayers);
    expect(track.checkpoints.length).toBeGreaterThan(0);
    for (const checkpoint of track.checkpoints) expect(checkpoint.radius).toBeGreaterThan(0);
  }
});

test('физические параметры машин и покрытий положительны', () => {
  for (const vehicle of Object.values(content.vehicles)) {
    for (const value of Object.values(vehicle.physics)) {
      expect(Number.isFinite(value) && value > 0).toBe(true);
    }
  }
  for (const surface of Object.values(content.surfaces)) expect(surface.grip).toBeGreaterThan(0);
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
