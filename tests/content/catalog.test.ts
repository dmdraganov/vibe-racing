import { readFileSync, statSync } from 'node:fs';
import {
  content,
  defaultVehicleId,
  isVehicleId,
  playableVehicles,
  settings,
  type TestVehicleConfig,
  type TrackConfig,
  type VehicleConfig,
} from '@game/content';
import { expect, test } from 'vitest';

test('карты освещения содержат шесть граней на каждом уровне шероховатости', () => {
  for (const room of ['studio', 'garage', 'bay']) {
    const file = readFileSync(
      new URL(
        `../../apps/client/public/assets/textures/${room}.env`,
        import.meta.url
      )
    );
    expect(file.toString('hex', 0, 8), room).toBe('86168796f6d69636');
    const end = file.indexOf(0, 8);
    const { width, specular } = JSON.parse(file.toString('utf8', 8, end)) as {
      width: number;
      specular: { mipmaps: { position: number; length: number }[] };
    };
    expect(specular.mipmaps, room).toHaveLength(6 * (Math.log2(width) + 1));
    let offset = 0;
    for (const { position, length } of specular.mipmaps) {
      expect(position, room).toBe(offset);
      const start = end + 1 + position;
      expect(file.toString('hex', start, start + 8), room).toBe(
        '89504e470d0a1a0a'
      );
      offset += length;
    }
    expect(end + 1 + offset, room).toBe(file.length);
  }
});

test('игровые LOD обеих машин совпадают с проверенными GLB', () => {
  for (const id of ['mx5', '370z'] as const) {
    const base = `/assets/vehicles/${id}/${id}`;
    expect(playableVehicles[id].model).toBe(`${base}-lod0.glb`);
    for (let level = 0; level < 4; level++) {
      const path = `${base}-lod${level}.glb`;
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

test('ID уникальны внутри раздела и совпадают с ключами каталога', () => {
  for (const section of Object.values(content)) {
    for (const [key, config] of Object.entries(section)) {
      expect(config.id).toBe(key);
      expect(key).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
  }
});

test('выбор ограничен пятью игровыми машинами, стартовая MX-5 бесплатна', () => {
  expect(content.vehicles).toBe(playableVehicles);
  expect(defaultVehicleId).toBe('mx5');
  expect(playableVehicles[defaultVehicleId].price).toBe(0);
  expect(playableVehicles['m3-g80'].name).toBe('BMW M3 G80');
  expect(playableVehicles['370z'].name).toBe('Nissan 370Z');
  expect(playableVehicles['911-gt3-rs-992'].name).toBe(
    'Porsche 911 GT3 RS 992'
  );
  expect(playableVehicles['m3-g80']).toMatchObject({
    horsepower: 510,
    drivetrain: 'RWD',
    physics: { mass: 1730, topSpeed: 250 / 3.6 },
  });
  expect(playableVehicles['370z']).toMatchObject({
    horsepower: 328,
    drivetrain: 'RWD',
    physics: { mass: 1496, topSpeed: 250 / 3.6 },
  });
  expect(playableVehicles['911-gt3-rs-992']).toMatchObject({
    horsepower: 525,
    drivetrain: 'RWD',
    physics: { mass: 1450, topSpeed: 296 / 3.6 },
  });
  const classes = {
    mx5: 'C',
    'm3-g80': 'A',
    '370z': 'B',
    '911-gt3-rs-992': 'S',
    gtr: 'S',
  };
  expect(Object.keys(playableVehicles).sort()).toEqual(
    Object.keys(classes).sort()
  );
  for (const vehicle of Object.values(playableVehicles)) {
    expect(isVehicleId(vehicle.id)).toBe(true);
    expect(vehicle.class).toBe(classes[vehicle.id]);
    expect(vehicle.physics.handbrakeGrip).toBeLessThan(1);
  }
  const invalid = [
    'm3',
    '350z',
    'supra',
    'sport',
    'muscle',
    'constructor',
    '__proto__',
    'MX5',
    null,
    350,
    ['mx5'],
  ];
  for (const id of invalid) expect(isVehicleId(id)).toBe(false);
});

test('награды определены для всех мест и привязаны к игровой трассе', () => {
  const rules = settings.economy;
  expect(rules.initialVehicle).toBe(defaultVehicleId);
  expect(Object.hasOwn(content.circuits, rules.routeId)).toBe(true);
  expect(rules.prizes).toHaveLength(settings.maxPlayers);
  for (const credits of [
    rules.initialCredits,
    rules.timeTrial,
    ...rules.prizes,
  ]) {
    expect(Number.isSafeInteger(credits) && credits > 0).toBe(true);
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
  expect(config.weather[0]?.id).toBe('clear');
  expect(config.weather.length).toBeGreaterThan(1);
  expect(config.weather.length).toBeLessThanOrEqual(256);
  expect(new Set(config.weather.map(({ id }) => id)).size).toBe(
    config.weather.length
  );
  for (const profile of config.weather) {
    expect(profile.grip).toBeGreaterThan(0);
    expect(profile.grip).toBeLessThanOrEqual(1);
    for (const value of [
      profile.wetness,
      profile.clouds,
      profile.downpour,
      profile.storm,
    ]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  }
});

test('физические параметры машин и покрытий положительны', () => {
  const vehicles = { ...playableVehicles, ...content.testVehicles };
  for (const vehicle of Object.values(vehicles)) {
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
  for (const { serviceModels } of Object.values(content.worlds)) {
    expect(serviceModels).toHaveLength(3);
    for (const [level, model] of serviceModels.entries()) {
      expect(model.endsWith(`-lod${level}.glb`)).toBe(true);
      const file = new URL(`../../apps/client/public${model}`, import.meta.url);
      expect(statSync(file).size, model).toBeGreaterThan(0);
    }
  }
  const entries: (VehicleConfig | TestVehicleConfig | TrackConfig)[] = [
    ...Object.values(content.vehicles),
    ...Object.values(content.testVehicles),
    ...Object.values(content.tracks),
  ];
  for (const { model } of entries) {
    if (!model) continue;
    const file = new URL(`../../apps/client/public${model}`, import.meta.url);
    expect(statSync(file).isFile(), model).toBe(true);
  }
});
