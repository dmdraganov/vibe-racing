ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "hp" integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "engine" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "turbo" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "gear" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "brake" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "suspension" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "tire" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD COLUMN "nitro" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD CONSTRAINT "vehicle_hp_valid" CHECK ("afterlight_player_vehicles"."hp" between 1 and 100);--> statement-breakpoint
ALTER TABLE "afterlight_player_vehicles" ADD CONSTRAINT "vehicle_levels_valid" CHECK ("afterlight_player_vehicles"."engine" between 0 and 3 and "afterlight_player_vehicles"."turbo" between 0 and 3
          and "afterlight_player_vehicles"."gear" between 0 and 3 and "afterlight_player_vehicles"."brake" between 0 and 3
          and "afterlight_player_vehicles"."suspension" between 0 and 3 and "afterlight_player_vehicles"."tire" between 0 and 3
          and "afterlight_player_vehicles"."nitro" between 0 and 3);