import type { EventReceipt } from '@game/core';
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
  },
  (table) => [
    primaryKey({ columns: [table.profileId, table.vehicleId] }),
    unique().on(table.profileId, table.position),
    check('vehicle_id_valid', sql`${table.vehicleId} ~ '^[a-z0-9][a-z0-9-]*$'`),
  ]
);

// Before purchases are enabled a driver can set a record in any playable car.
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
    receipt: jsonb('receipt').$type<EventReceipt>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.profileId, table.eventId] })]
);
