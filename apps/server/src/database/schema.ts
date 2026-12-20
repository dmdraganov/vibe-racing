import type { EventReceipt, GarageReceipt } from '@game/core';
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'afterlight_profiles',
  {
    id: text('profile_id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    credits: bigint('credits', { mode: 'number' }).notNull(),
  },
  (table) => [
    check('credits_safe', sql`${table.credits} between 0 and 9007199254740991`),
  ]
);

export const vehicles = pgTable(
  'afterlight_player_vehicles',
  {
    profileId: text('profile_id')
      .notNull()
      .references(() => profiles.id),
    vehicleId: text('vehicle_id').notNull(),
    position: integer('position').notNull(),
    hp: integer('hp').notNull().default(100),
    engine: integer('engine').notNull().default(0),
    turbo: integer('turbo').notNull().default(0),
    gear: integer('gear').notNull().default(0),
    brake: integer('brake').notNull().default(0),
    suspension: integer('suspension').notNull().default(0),
    tire: integer('tire').notNull().default(0),
    nitro: integer('nitro').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.vehicleId] }),
    unique().on(table.profileId, table.position),
    check('vehicle_id_valid', sql`${table.vehicleId} ~ '^[a-z0-9][a-z0-9-]*$'`),
    check('vehicle_hp_valid', sql`${table.hp} between 1 and 100`),
    check(
      'vehicle_levels_valid',
      sql`${table.engine} between 0 and 3 and ${table.turbo} between 0 and 3
          and ${table.gear} between 0 and 3 and ${table.brake} between 0 and 3
          and ${table.suspension} between 0 and 3 and ${table.tire} between 0 and 3
          and ${table.nitro} between 0 and 3`
    ),
  ]
);

// Legacy records may reference vehicles outside the garage.
export const records = pgTable(
  'afterlight_records',
  {
    profileId: text('profile_id')
      .notNull()
      .references(() => profiles.id),
    routeId: text('route_id').notNull(),
    vehicleId: text('vehicle_id').notNull(),
    setup: text('setup').notNull(),
    seconds: doublePrecision('seconds').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.profileId, table.routeId, table.vehicleId, table.setup],
    }),
    check(
      'record_time_valid',
      sql`${table.seconds} > 0 and ${table.seconds} < 'Infinity'::float8`
    ),
    check(
      'record_key_valid',
      sql`${table.routeId} <> '' and ${table.vehicleId} <> '' and ${table.setup} <> ''`
    ),
  ]
);

export const receipts = pgTable(
  'afterlight_event_receipts',
  {
    profileId: text('profile_id')
      .notNull()
      .references(() => profiles.id),
    eventId: text('event_id').notNull(),
    receipt: jsonb('receipt').$type<EventReceipt | GarageReceipt>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.profileId, table.eventId] })]
);
