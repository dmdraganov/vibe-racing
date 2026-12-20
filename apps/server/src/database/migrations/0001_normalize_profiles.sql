DO $$
BEGIN
  -- The initial P1.2.1 build already applied both changes outside Drizzle.
  IF to_regclass('afterlight_migrations') IS NOT NULL THEN
    IF (SELECT array_agg(version ORDER BY version) FROM afterlight_migrations)
       IS DISTINCT FROM ARRAY[0, 1] THEN
      RAISE EXCEPTION 'Unknown pre-Drizzle schema';
    END IF;
    PERFORM profile_id, token_hash, credits FROM afterlight_profiles LIMIT 0;
    PERFORM profile_id, event_id, receipt FROM afterlight_event_receipts LIMIT 0;
    PERFORM profile_id, vehicle_id, position FROM afterlight_player_vehicles LIMIT 0;
    PERFORM profile_id, route_id, vehicle_id, setup, seconds FROM afterlight_records LIMIT 0;
    DROP TABLE afterlight_migrations;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT FROM afterlight_profiles
    WHERE profile->'profileId' IS DISTINCT FROM to_jsonb(profile_id)
       OR jsonb_typeof(profile->'credits') IS DISTINCT FROM 'number'
       OR jsonb_typeof(profile->'ownedVehicles') IS DISTINCT FROM 'array'
       OR jsonb_typeof(profile->'records') IS DISTINCT FROM 'object'
       OR profile - ARRAY['profileId','credits','ownedVehicles','records'] <> '{}'::jsonb
       OR EXISTS (SELECT FROM jsonb_array_elements(profile->'ownedVehicles') WHERE jsonb_typeof(value) <> 'string')
       OR EXISTS (SELECT FROM jsonb_each(profile->'records') WHERE jsonb_typeof(value) <> 'number' OR key !~ '^[^:]+:[^:]+:.+$')
  ) THEN
    RAISE EXCEPTION 'Incompatible P1.2 profile';
  END IF;

  CREATE TABLE afterlight_records (
    profile_id text NOT NULL,
    route_id text NOT NULL,
    vehicle_id text NOT NULL,
    setup text NOT NULL,
    seconds double precision NOT NULL,
    CONSTRAINT afterlight_records_profile_id_route_id_vehicle_id_setup_pk PRIMARY KEY (profile_id, route_id, vehicle_id, setup),
    CONSTRAINT afterlight_records_profile_id_afterlight_profiles_profile_id_fk FOREIGN KEY (profile_id) REFERENCES afterlight_profiles (profile_id),
    CONSTRAINT record_time_valid CHECK (seconds > 0 AND seconds < 'Infinity'::float8),
    CONSTRAINT record_key_valid CHECK (route_id <> '' AND vehicle_id <> '' AND setup <> '')
  );
  CREATE TABLE afterlight_player_vehicles (
    profile_id text NOT NULL,
    vehicle_id text NOT NULL,
    position integer NOT NULL,
    CONSTRAINT afterlight_player_vehicles_profile_id_vehicle_id_pk PRIMARY KEY (profile_id, vehicle_id),
    CONSTRAINT afterlight_player_vehicles_profile_id_afterlight_profiles_profile_id_fk FOREIGN KEY (profile_id) REFERENCES afterlight_profiles (profile_id),
    CONSTRAINT afterlight_player_vehicles_profile_id_position_unique UNIQUE (profile_id, position),
    CONSTRAINT vehicle_id_valid CHECK (vehicle_id ~ '^[a-z0-9][a-z0-9-]*$')
  );

  ALTER TABLE afterlight_profiles ADD COLUMN credits bigint;
  UPDATE afterlight_profiles SET credits = (profile->>'credits')::bigint;
  ALTER TABLE afterlight_profiles ALTER COLUMN credits SET NOT NULL,
    ADD CONSTRAINT credits_safe CHECK (credits BETWEEN 0 AND 9007199254740991);

  INSERT INTO afterlight_player_vehicles (profile_id, vehicle_id, position)
  SELECT profile_id, value, ordinality - 1
  FROM afterlight_profiles, LATERAL jsonb_array_elements_text(profile->'ownedVehicles') WITH ORDINALITY;

  INSERT INTO afterlight_records (profile_id, route_id, vehicle_id, setup, seconds)
  SELECT profile_id, split_part(key, ':', 1), split_part(key, ':', 2),
         regexp_replace(key, '^[^:]+:[^:]+:', ''), value::double precision
  FROM afterlight_profiles, LATERAL jsonb_each_text(profile->'records');

  ALTER TABLE afterlight_profiles DROP COLUMN profile;
END $$;
