ALTER TABLE "game_day_teams" ADD COLUMN "side" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- Existing teams keep the order they were shown in (by name): the first is side 1, the next side 2.
UPDATE "game_day_teams" t SET "side" = ranked.n FROM (
  SELECT "id", row_number() OVER (PARTITION BY "match_id" ORDER BY "name") AS n FROM "game_day_teams"
) ranked WHERE ranked."id" = t."id";--> statement-breakpoint
ALTER TABLE "game_day_teams" ADD CONSTRAINT "game_day_teams_matchId_side_unique" UNIQUE("match_id","side");
