CREATE TYPE "public"."kit_pattern" AS ENUM('PLAIN', 'STRIPES', 'HOOPS', 'HALVES', 'SASH');--> statement-breakpoint
ALTER TYPE "public"."rsvp_status" ADD VALUE 'GOING_LATE' BEFORE 'NOT_GOING';--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD COLUMN "name" text;--> statement-breakpoint
-- Existing squads are named after their manager ("<first 21 chars> XI"); managers rename them on /fantasy.
UPDATE "fantasy_squads" s SET "name" = left(coalesce(p."display_name", 'My'), 21) || ' XI'
  FROM "users" u LEFT JOIN "players" p ON p."user_id" = u."id"
  WHERE u."id" = s."user_id";--> statement-breakpoint
UPDATE "fantasy_squads" SET "name" = 'My XI' WHERE "name" IS NULL OR char_length("name") < 3;--> statement-breakpoint
ALTER TABLE "fantasy_squads" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD COLUMN "kit_pattern" "kit_pattern" DEFAULT 'PLAIN' NOT NULL;--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD COLUMN "kit_primary" text DEFAULT '#f7f7f2' NOT NULL;--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD COLUMN "kit_secondary" text DEFAULT '#123b2c' NOT NULL;--> statement-breakpoint
ALTER TABLE "fines" ADD COLUMN "client_id" uuid;--> statement-breakpoint
ALTER TABLE "gameweek_photos" ADD COLUMN "is_group_photo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "gameweek_photos_one_group_photo" ON "gameweek_photos" USING btree ("gameweek_id") WHERE "gameweek_photos"."is_group_photo";--> statement-breakpoint
ALTER TABLE "fines" ADD CONSTRAINT "fines_clientId_unique" UNIQUE("client_id");--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD CONSTRAINT "fantasy_squads_name_length" CHECK (char_length("fantasy_squads"."name") BETWEEN 3 AND 24);--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD CONSTRAINT "fantasy_squads_kit_primary_hex" CHECK ("fantasy_squads"."kit_primary" ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
ALTER TABLE "fantasy_squads" ADD CONSTRAINT "fantasy_squads_kit_secondary_hex" CHECK ("fantasy_squads"."kit_secondary" ~ '^#[0-9a-f]{6}$');