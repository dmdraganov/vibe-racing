-- Adopt the P1.2 tables in place. A partial database needs operator review.
DO $$
BEGIN
  IF (to_regclass('afterlight_profiles') IS NULL) <>
     (to_regclass('afterlight_event_receipts') IS NULL) THEN
    RAISE EXCEPTION 'Incomplete P1.2 schema';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS afterlight_profiles (
  profile_id text PRIMARY KEY,
  token_hash text NOT NULL UNIQUE,
  profile jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS afterlight_event_receipts (
  profile_id text NOT NULL REFERENCES afterlight_profiles (profile_id),
  event_id text NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY (profile_id, event_id)
);
--> statement-breakpoint
DO $$
BEGIN
  IF to_regclass('afterlight_migrations') IS NULL THEN
    ALTER TABLE afterlight_profiles RENAME CONSTRAINT afterlight_profiles_token_hash_key TO afterlight_profiles_token_hash_unique;
    ALTER TABLE afterlight_event_receipts RENAME CONSTRAINT afterlight_event_receipts_pkey TO afterlight_event_receipts_profile_id_event_id_pk;
    ALTER TABLE afterlight_event_receipts RENAME CONSTRAINT afterlight_event_receipts_profile_id_fkey TO afterlight_event_receipts_profile_id_afterlight_profiles_profile_id_fk;
  END IF;
END $$;
