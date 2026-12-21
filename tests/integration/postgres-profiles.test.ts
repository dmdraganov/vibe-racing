import { createHash, randomUUID } from 'node:crypto';
import { settings } from '@game/content';
import {
  driftOutcome,
  pursuitOutcome,
  stockVehicle,
  type EventOutcome,
  type GarageCommand,
} from '@game/core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createProfiles } from '../../apps/server/src/modules/players/profiles.ts';
import { ProfileSession } from '../../apps/server/src/rooms/race-profiles.ts';
import { RaceSettlements } from '../../apps/server/src/rooms/race-settlements.ts';
import {
  enqueueProfileWrite,
  pendingProfileWrite,
  retryWrite,
} from '../../apps/server/src/rooms/profile-writes.ts';

const databaseUrl = process.env.TEST_DATABASE_URL ?? '';

function success<T extends object>(result: T | string): T {
  if (typeof result === 'string') throw new Error(`Операция вернула ${result}`);
  return result;
}

function raceOutcome(
  totalSeconds: number
): Extract<EventOutcome, { kind: 'race' }> {
  return {
    eventId: randomUUID(),
    kind: 'race',
    routeId: 'bay-circuit',
    vehicleId: 'mx5',
    setup: 'stock',
    nightAtStart: false,
    nightBonus: 0,
    place: 1,
    result: {
      status: 'finished',
      completedLaps: 2,
      elapsedSeconds: totalSeconds,
      penaltySeconds: 0,
      totalSeconds,
    },
    delta: 100,
  };
}

describe.skipIf(!databaseUrl)('Профили в PostgreSQL', () => {
  let schema: string;
  let connectionString: string;
  let database: Pool;
  let store: ReturnType<typeof createProfiles>;

  function applyMigrations() {
    return migrate(drizzle({ client: database }), {
      migrationsFolder: `${import.meta.dirname}/../../apps/server/src/database/migrations`,
      migrationsSchema: schema,
    });
  }

  beforeEach(async () => {
    schema = `afterlight_test_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(databaseUrl);
    const options = url.searchParams.get('options') ?? '';
    url.searchParams.set(
      'options',
      `${options} -c search_path=${schema}`.trim()
    );
    connectionString = url.toString();
    database = new Pool({ connectionString, connectionTimeoutMillis: 3_000 });
    store = createProfiles(connectionString);
    await database.query(`CREATE SCHEMA ${schema}`);
  });

  afterEach(async () => {
    try {
      await store.close();
      await database.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await database.end();
    }
  });

  test('вход не создаёт таблицы; после миграции вход доступен', async () => {
    expect(await store.login()).toBe('unavailable');
    const { rows } = await database.query<{ table_name: string | null }>(
      'SELECT tablename AS table_name FROM pg_tables WHERE schemaname = current_schema()'
    );
    expect(rows).toEqual([]);
    await applyMigrations();
    const history = 'SELECT * FROM __drizzle_migrations ORDER BY id';
    const before = (await database.query(history)).rows;
    expect(before).toHaveLength(5);
    await applyMigrations();
    expect((await database.query(history)).rows).toEqual(before);
    expect(success(await store.login()).profile.credits).toBe(3000);
  });

  const archivedRecords = {
    'bay-circuit:mx5-na:stock': 172.45,
    'bay-circuit:gtr:stock': 153.25,
    'bay-circuit:mx5-na:1000000': 154,
    'hill:mx5-na:0100001': 90,
  };

  async function legacyDatabase() {
    // Frozen P1.2 schema from before the migration ledger existed.
    await database.query(`
      CREATE TABLE afterlight_profiles (
        profile_id text PRIMARY KEY, token_hash text NOT NULL UNIQUE, profile jsonb NOT NULL
      );
      CREATE TABLE afterlight_event_receipts (
        profile_id text NOT NULL REFERENCES afterlight_profiles(profile_id),
        event_id text NOT NULL, receipt jsonb NOT NULL, PRIMARY KEY (profile_id, event_id)
      )
    `);
    const token = 'ab'.repeat(32);
    const profile = {
      profileId: randomUUID(),
      credits: 8400,
      ownedVehicles: ['mx5', '350z'],
      records: {
        'bay-circuit:mx5:stock': 172.45,
        'bay-circuit:gtr:stock': 153.25,
        'bay-circuit:mx5:1000000': 154,
        'hill:mx5:0100001': 90,
      },
    };
    const outcome = raceOutcome(172.45);
    const receipt = {
      outcome,
      delta: outcome.delta,
      balance: 3100,
      newRecord: true,
    };
    await database.query('INSERT INTO afterlight_profiles VALUES ($1,$2,$3)', [
      profile.profileId,
      createHash('sha256').update(token).digest('hex'),
      profile,
    ]);
    await database.query(
      'INSERT INTO afterlight_event_receipts VALUES ($1,$2,$3)',
      [profile.profileId, outcome.eventId, receipt]
    );
    return { profile, token, receipt };
  }

  test('переход с P1.2 сохраняет токен, баланс, порядок машин, рекорды и квитанции', async () => {
    const { profile: legacy, token, receipt } = await legacyDatabase();
    const profile = {
      ...legacy,
      records: archivedRecords,
      ownedVehicles: ['mx5', '370z'],
      garage: { mx5: stockVehicle(), '370z': stockVehicle() },
    };
    expect(await store.login(token)).toBe('unavailable');
    await applyMigrations();
    await applyMigrations();
    expect(await store.login(token)).toEqual({ profile, token });
    expect(await store.settle(profile.profileId, receipt.outcome)).toEqual({
      profile,
      receipt,
    });
    expect(await store.login(token)).toEqual({ profile, token });
    const next = success(
      await store.settle(profile.profileId, raceOutcome(180))
    );
    expect(next.receipt.newRecord).toBe(true);
    expect(next.profile.credits).toBe(8500);
    expect(next.profile.records).toEqual({
      ...profile.records,
      'bay-circuit:mx5:stock': 180,
    });
    await applyMigrations();
    expect(success(await store.login(token)).profile).toEqual(next.profile);
  });

  test('ошибка переноса откатывает DDL, данные и историю миграций', async () => {
    const { profile, token } = await legacyDatabase();
    const broken = { ...profile, credits: -1 };
    await database.query('UPDATE afterlight_profiles SET profile=$1', [broken]);
    await expect(applyMigrations()).rejects.toMatchObject({
      cause: { code: '23514' },
    });
    expect(
      (await database.query('SELECT profile FROM afterlight_profiles')).rows
    ).toEqual([{ profile: broken }]);
    expect(
      (await database.query('SELECT * FROM __drizzle_migrations')).rows
    ).toEqual([]);
    await database.query('UPDATE afterlight_profiles SET profile=$1', [
      profile,
    ]);
    await applyMigrations();
    expect(await store.login(token)).toEqual({
      profile: {
        ...profile,
        records: archivedRecords,
        ownedVehicles: ['mx5', '370z'],
        garage: { mx5: stockVehicle(), '370z': stockVehicle() },
      },
      token,
    });
  });

  test('Drizzle принимает уже обновлённую P1.2.1 без повторной выплаты', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const outcome = raceOutcome(160);
    const saved = success(await store.settle(profile.profileId, outcome));
    // Reproduce the pre-Drizzle installation with the same four game tables.
    await database.query(`
      ALTER TABLE afterlight_player_vehicles
        DROP COLUMN hp, DROP COLUMN engine, DROP COLUMN turbo, DROP COLUMN gear,
        DROP COLUMN brake, DROP COLUMN suspension, DROP COLUMN tire, DROP COLUMN nitro;
      DROP TABLE __drizzle_migrations;
      CREATE TABLE afterlight_migrations (
        version integer PRIMARY KEY, hash text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
      INSERT INTO afterlight_migrations (version, hash) VALUES (0,'first'), (1,'second')
    `);
    await applyMigrations();
    expect(
      (
        await database.query(
          "SELECT to_regclass('afterlight_migrations') AS old"
        )
      ).rows
    ).toEqual([{ old: null }]);
    const migrated = {
      ...saved.profile,
      records: { 'bay-circuit:mx5-na:stock': 160 },
    };
    expect(await store.login(token)).toEqual({ profile: migrated, token });
    expect(await store.settle(profile.profileId, outcome)).toEqual({
      ...saved,
      profile: migrated,
    });
  });

  test('смена ID сохраняет машины, HP, улучшения и идемпотентность, но не переносит рекорды', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const ids = ['m3', '350z', 'supra'];
    for (const [index, id] of ids.entries()) {
      await database.query(
        'INSERT INTO afterlight_player_vehicles (profile_id, vehicle_id, position, hp, engine) VALUES ($1,$2,$3,70,2)',
        [profile.profileId, id, index + 1]
      );
    }
    await database.query(
      'INSERT INTO afterlight_records VALUES ($1,$2,$3,$4,$5)',
      [profile.profileId, 'bay-circuit', 'supra', 'stock', 100]
    );
    const command = {
      eventId: randomUUID(),
      kind: 'buy',
      vehicleId: '350z',
    } as const;
    await database.query(
      'INSERT INTO afterlight_event_receipts VALUES ($1,$2,$3)',
      [
        profile.profileId,
        command.eventId,
        { command, delta: -10000, balance: profile.credits, evacuated: false },
      ]
    );
    // Reproduce a database after 0002_garage.
    await database.query('DELETE FROM __drizzle_migrations WHERE id > 3');
    await applyMigrations();
    await applyMigrations();
    const migrated = success(await store.login(token)).profile;
    expect(migrated.ownedVehicles).toEqual([
      'mx5',
      'm3-g80',
      '370z',
      '911-gt3-rs-992',
    ]);
    for (const id of migrated.ownedVehicles.slice(1)) {
      expect(migrated.garage[id]).toMatchObject({
        hp: 70,
        levels: { engine: 2 },
      });
    }
    expect(migrated.records).toEqual({ 'bay-circuit:supra:stock': 100 });
    expect(
      success(
        await store.garage(profile.profileId, { ...command, vehicleId: '370z' })
      ).profile
    ).toEqual(migrated);
  });

  test('покупка, тюнинг и урон сохраняются однократно вместе с балансом', async () => {
    await applyMigrations();
    const {
      profile: { profileId },
      token,
    } = success(await store.login());
    const vehicleId = '370z';
    const buy = { eventId: randomUUID(), kind: 'buy', vehicleId } as const;
    expect(await store.garage(profileId, buy)).toBe('insufficient');
    const race = { ...raceOutcome(90), delta: 20000 };
    const funded = success(await store.settle(profileId, race));
    expect(
      await store.garage(profileId, { ...buy, eventId: race.eventId })
    ).toBe('conflict');
    const [first, duplicate] = await Promise.all([
      store.garage(profileId, buy),
      store.garage(profileId, buy),
    ]);
    expect(duplicate).toEqual(first);
    const bought = success(first);
    expect(bought.profile.ownedVehicles).toEqual(['mx5', vehicleId]);
    expect(bought.profile.credits).toBe(funded.profile.credits - 10000);
    expect(
      await store.settle(profileId, { ...race, eventId: buy.eventId })
    ).toBe('conflict');
    const upgrade: GarageCommand = {
      eventId: randomUUID(),
      kind: 'upgrade',
      vehicleId,
      category: 'engine',
      level: 1,
    };
    const tuned = success(await store.garage(profileId, upgrade));
    expect(tuned.profile.credits).toBe(bought.profile.credits - 1500);
    expect(
      await store.garage(profileId, { ...upgrade, category: 'gear' })
    ).toBe('conflict');
    const damaged = success(
      await store.garage(profileId, {
        eventId: randomUUID(),
        kind: 'damage',
        vehicleId,
        damage: 20,
      })
    );
    expect(damaged.profile.garage[vehicleId]).toMatchObject({
      hp: 80,
      levels: { engine: 1 },
    });
    expect(damaged.profile.garage.mx5).toEqual(stockVehicle());
    expect(await store.login(token)).toEqual({
      profile: damaged.profile,
      token,
    });
    expect(await store.garage(profileId, buy)).toEqual({
      profile: damaged.profile,
      receipt: bought.receipt,
    });
    const repaired = success(
      await store.garage(profileId, {
        eventId: randomUUID(),
        kind: 'repair',
        vehicleId,
        hp: 80,
      })
    );
    expect(repaired.profile.garage[vehicleId]).toMatchObject({
      hp: 100,
      levels: { engine: 1 },
    });
    expect(await store.login(token)).toEqual({
      profile: repaired.profile,
      token,
    });
  });

  test('выплата из старой комнаты обновляет новую сессию и не заменяет её квитанцию', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const { profileId } = profile;
    const oldRoom = new RaceSettlements(() => {}, store);
    const currentRoom = new RaceSettlements(() => {}, store);
    const current = new ProfileSession(profile, token);
    try {
      await current.open(false);
      currentRoom.save(1, new Map([[profileId, raceOutcome(120)]]));
      await pendingProfileWrite(profileId);
      const currentReceipt = currentRoom.latestFor(profileId);
      expect(currentReceipt).toMatchObject({ status: 'saved', raceId: 1 });
      oldRoom.save(1, new Map([[profileId, raceOutcome(100)]]));
      await pendingProfileWrite(profileId);
      const latest = success(await store.login(token)).profile;
      expect(latest.credits).toBe(profile.credits + 200);
      expect(Object.values(latest.records)).toEqual([100]);
      expect(current.garage.profile).toEqual(latest);
      expect(currentRoom.latestFor(profileId)).toEqual(currentReceipt);
    } finally {
      current.close();
    }
  });

  test('повтор сетевого ремонта после входа и нового удара возвращает прежнюю квитанцию', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const { profileId } = profile;
    const vehicleId = settings.economy.initialVehicle;
    const impact = {
      kind: 'damage',
      vehicleId,
      damage: 20,
      eventId: randomUUID(),
    } as const;
    success(await store.garage(profileId, impact));
    const request = {
      kind: 'repair-request',
      eventId: randomUUID(),
      vehicleId,
      hp: 80,
      allowed: true,
    } as const;
    const repaired = success(await store.garage(profileId, request));
    const replay = { ...request, allowed: false, hp: 100 };
    expect(await store.garage(profileId, replay)).toEqual(repaired);
    const hit = success(
      await store.garage(profileId, {
        ...impact,
        damage: 10,
        eventId: randomUUID(),
      })
    );
    const current = success(await store.login(token)).profile;
    expect(await store.garage(profileId, { ...replay, hp: 90 })).toEqual({
      profile: current,
      receipt: repaired.receipt,
    });
    expect(current).toEqual(hit.profile);
    expect(current.credits).toBe(repaired.profile.credits);
    expect(current.garage[vehicleId]?.hp).toBe(90);
    expect(
      await store.garage(profileId, { ...replay, vehicleId: '370z' })
    ).toBe('conflict');
    expect(
      await store.garage(profileId, { ...replay, eventId: randomUUID() })
    ).toBe('invalid');
  });

  test('ошибка записи квитанции откатывает тюнинг и списание', async () => {
    await applyMigrations();
    const guest = success(await store.login());
    const command: GarageCommand = {
      eventId: randomUUID(),
      kind: 'upgrade',
      vehicleId: 'mx5',
      category: 'tire',
      level: 1,
    };
    await database.query(
      'ALTER TABLE afterlight_event_receipts ADD CONSTRAINT fail CHECK (false)'
    );
    expect(await store.garage(guest.profile.profileId, command)).toBe(
      'unavailable'
    );
    expect(await store.login(guest.token)).toEqual(guest);
    await database.query(
      'ALTER TABLE afterlight_event_receipts DROP CONSTRAINT fail'
    );
    const retry = success(await store.garage(guest.profile.profileId, command));
    expect(retry.profile.garage.mx5?.levels.tire).toBe(1);
    expect(await store.garage(guest.profile.profileId, command)).toEqual(retry);
  });

  test('очередь восстанавливает эвакуацию перед DNF после нескольких отказов БД', async () => {
    await applyMigrations();
    const { profile } = success(await store.login());
    const { profileId } = profile;
    const vehicleId = settings.economy.initialVehicle;
    const impact = {
      kind: 'damage',
      vehicleId,
      damage: 99,
      eventId: randomUUID(),
    } as const;
    success(await store.garage(profileId, impact));
    const tow = { ...impact, damage: 1, eventId: randomUUID() };
    const outcome: EventOutcome = {
      ...raceOutcome(100),
      place: null,
      delta: 0,
      result: {
        status: 'dnf',
        completedLaps: 0,
        elapsedSeconds: 1,
        penaltySeconds: 0,
        totalSeconds: null,
      },
    };
    await database.query(
      'ALTER TABLE afterlight_event_receipts ADD CONSTRAINT fail CHECK (false) NOT VALID'
    );
    const savedTow = enqueueProfileWrite(profileId, () =>
      retryWrite(
        () => store.garage(profileId, tow),
        undefined,
        async (ms) => {
          if (ms === 10_000) {
            await database.query(
              'ALTER TABLE afterlight_event_receipts DROP CONSTRAINT fail'
            );
          }
        }
      )
    );
    const savedDnf = enqueueProfileWrite(profileId, () =>
      store.settle(profileId, outcome)
    );
    const [first, second] = await Promise.all([savedTow, savedDnf]);
    const evacuation = success(first);
    const dnf = success(second);
    expect(evacuation.receipt).toMatchObject({ evacuated: true, delta: -800 });
    expect(dnf.profile).toEqual(evacuation.profile);
    expect(dnf.profile.garage[vehicleId]?.hp).toBe(100);
    expect(await store.garage(profileId, tow)).toEqual(evacuation);
  });

  test('гостевой токен выдаётся сервером, хранится только хеш, неверные токены не создают профиль', async () => {
    await applyMigrations();
    for (const token of ['', 'A'.repeat(64), '0'.repeat(64)]) {
      expect(await store.login(token)).toBe('invalid-token');
    }

    const guest = success(await store.login());
    expect(guest.token).toMatch(/^[0-9a-f]{64}$/);
    expect(guest.profile.ownedVehicles).toContain('mx5');
    expect(await store.login(guest.token)).toEqual(guest);
    expect(await store.login(`${guest.token}\n`)).toBe('invalid-token');

    const stored = await database.query<{ token_hash: string }>(
      'SELECT token_hash FROM afterlight_profiles'
    );
    expect(stored.rows).toEqual([
      { token_hash: createHash('sha256').update(guest.token).digest('hex') },
    ]);
  });

  test('ошибка чтения рекордов не приводит к выдаче нового профиля', async () => {
    await applyMigrations();
    const guest = success(await store.login());
    await database.query(
      'ALTER TABLE afterlight_records RENAME COLUMN seconds TO broken'
    );
    expect(await store.login(guest.token)).toBe('unavailable');
    await database.query(
      'ALTER TABLE afterlight_records RENAME COLUMN broken TO seconds'
    );
    expect(await store.login(guest.token)).toEqual(guest);
  });

  test('два пула одновременно проводят выплаты без дублей и потерь', async () => {
    await applyMigrations();
    const other = createProfiles(connectionString);
    try {
      const logins = await Promise.all([store.login(), other.login()]);
      const guest = success(logins[0]);
      const secondGuest = success(logins[1]);
      const { profileId, credits } = guest.profile;
      expect(secondGuest.profile.profileId).not.toBe(profileId);

      const shared = driftOutcome(
        randomUUID(),
        500,
        'finished',
        settings.economy
      );
      const [first, duplicate] = await Promise.all([
        store.settle(profileId, shared),
        other.settle(profileId, shared),
      ]);
      expect(success(first).receipt.balance).toBe(credits + 50);
      expect(duplicate).toEqual(first);
      expect(await store.settle(profileId, { ...shared, score: 501 })).toBe(
        'conflict'
      );

      const separate = success(
        await other.settle(secondGuest.profile.profileId, shared)
      );
      expect(separate.profile.credits).toBe(secondGuest.profile.credits + 50);
      const extraEvents = Array.from({ length: 6 }, (_, index) =>
        (index % 2 ? store : other).settle(profileId, {
          ...shared,
          eventId: randomUUID(),
        })
      );
      for (const result of await Promise.all(extraEvents)) {
        expect(success(result).receipt.delta).toBe(50);
      }
      expect(success(await other.login(guest.token)).profile.credits).toBe(
        credits + 350
      );
    } finally {
      await other.close();
    }
  });

  test('новое соединение возвращает сохранённую квитанцию и актуальный профиль с рекордом', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const first = raceOutcome(70);
    const firstSettlement = success(
      await store.settle(profile.profileId, first)
    );
    expect(firstSettlement.receipt).toMatchObject({
      outcome: first,
      delta: 100,
      balance: profile.credits + 100,
      newRecord: true,
    });

    const next = raceOutcome(69);
    const nextSettlement = success(await store.settle(profile.profileId, next));
    expect(nextSettlement.profile.credits).toBe(profile.credits + 200);
    expect(Object.values(nextSettlement.profile.records)).toEqual([69]);
    await store.close();

    const reopened = createProfiles(connectionString);
    try {
      expect(await reopened.login(token)).toEqual({
        profile: nextSettlement.profile,
        token,
      });
      expect(await reopened.settle(profile.profileId, first)).toEqual({
        profile: nextSettlement.profile,
        receipt: firstSettlement.receipt,
      });
      expect(
        await reopened.settle(profile.profileId, { ...first, delta: 101 })
      ).toBe('conflict');
    } finally {
      await reopened.close();
    }
  });

  test('нулевая выплата и списание сохраняются однократно; вид события входит в итог', async () => {
    await applyMigrations();
    const { profile, token } = success(await store.login());
    const { profileId, credits } = profile;
    const zero = driftOutcome(
      randomUUID(),
      100,
      'interrupted',
      settings.economy
    );
    const debit = pursuitOutcome(randomUUID(), 1, 'caught', settings.economy);
    const unpaid = success(await store.settle(profileId, zero));
    const charged = success(await store.settle(profileId, debit));
    expect(unpaid.receipt).toMatchObject({
      outcome: zero,
      delta: 0,
      balance: credits,
    });
    expect(charged.receipt).toMatchObject({
      outcome: debit,
      delta: debit.delta,
      balance: credits + debit.delta,
    });
    expect(await store.settle(profileId, zero)).toEqual({
      profile: charged.profile,
      receipt: unpaid.receipt,
    });
    expect(await store.settle(profileId, debit)).toEqual(charged);
    expect(
      await store.settle(profileId, { ...debit, eventId: zero.eventId })
    ).toBe('conflict');
    expect(success(await store.login(token)).profile.credits).toBe(
      credits + debit.delta
    );
  });

  test.each([
    ['ошибка при COMMIT', "RAISE EXCEPTION 'injected commit failure';"],
    [
      'обрыв соединения при COMMIT',
      'PERFORM pg_terminate_backend(pg_backend_pid());',
    ],
  ])(
    '%s откатывает и профиль, и квитанцию, затем повтор проходит',
    async (_title, failure) => {
      await applyMigrations();
      const { profile, token } = success(await store.login());
      const outcome = raceOutcome(67);
      await database.query(`
        CREATE FUNCTION fail_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          ${failure}
          RETURN NEW;
        END;
        $$;
        CREATE CONSTRAINT TRIGGER fail_settlement_at_commit
        AFTER INSERT ON afterlight_event_receipts
        DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION fail_settlement()
      `);

      expect(await store.settle(profile.profileId, outcome)).toBe(
        'unavailable'
      );
      expect(await store.login(token)).toEqual({ profile, token });
      expect(
        (await database.query('SELECT receipt FROM afterlight_event_receipts'))
          .rows
      ).toEqual([]);
      await database.query(
        'DROP TRIGGER fail_settlement_at_commit ON afterlight_event_receipts'
      );

      const retried = success(await store.settle(profile.profileId, outcome));
      expect(retried.profile.credits).toBe(profile.credits + 100);
      expect(Object.values(retried.profile.records)).toEqual([67]);
      expect(await store.settle(profile.profileId, outcome)).toEqual(retried);
    }
  );
});
