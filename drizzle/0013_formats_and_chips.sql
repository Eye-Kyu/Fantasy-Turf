CREATE TYPE "public"."fantasy_chip" AS ENUM('TRIPLE_CAPTAIN', 'BENCH_BOOST', 'FREE_HIT');--> statement-breakpoint
CREATE TABLE "fantasy_chips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"squad_id" uuid NOT NULL,
	"gameweek_id" uuid NOT NULL,
	"chip" "fantasy_chip" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fantasy_chips_squadId_chip_unique" UNIQUE("squad_id","chip"),
	CONSTRAINT "fantasy_chips_squadId_gameweekId_unique" UNIQUE("squad_id","gameweek_id")
);
--> statement-breakpoint
ALTER TABLE "gameweeks" ADD COLUMN "players_per_side" integer DEFAULT 4 NOT NULL;--> statement-breakpoint
ALTER TABLE "fantasy_chips" ADD CONSTRAINT "fantasy_chips_squad_id_fantasy_squads_id_fk" FOREIGN KEY ("squad_id") REFERENCES "public"."fantasy_squads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fantasy_chips" ADD CONSTRAINT "fantasy_chips_gameweek_id_gameweeks_id_fk" FOREIGN KEY ("gameweek_id") REFERENCES "public"."gameweeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameweeks" ADD CONSTRAINT "gameweeks_players_per_side_range" CHECK ("gameweeks"."players_per_side" BETWEEN 4 AND 6);--> statement-breakpoint
-- Squads grew from 6 to 8 players and FANTASY_BUDGET from 50M to 67M: squads that already
-- exist get the extra 17M so they can buy their two missing players without a transfer.
UPDATE "fantasy_squads" SET "bank" = "bank" + 17;
