CREATE TYPE "public"."duel_status" AS ENUM('PENDING', 'ACCEPTED', 'DECLINED');--> statement-breakpoint
CREATE TABLE "duels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gameweek_id" uuid NOT NULL,
	"challenger_squad_id" uuid NOT NULL,
	"opponent_squad_id" uuid NOT NULL,
	"status" "duel_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	CONSTRAINT "duels_gameweekId_challengerSquadId_opponentSquadId_unique" UNIQUE("gameweek_id","challenger_squad_id","opponent_squad_id"),
	CONSTRAINT "duels_two_squads" CHECK ("duels"."challenger_squad_id" <> "duels"."opponent_squad_id")
);
--> statement-breakpoint
CREATE TABLE "mini_league_members" (
	"league_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mini_league_members_league_id_user_id_pk" PRIMARY KEY("league_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "mini_leagues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mini_leagues_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_gameweek_id_gameweeks_id_fk" FOREIGN KEY ("gameweek_id") REFERENCES "public"."gameweeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_challenger_squad_id_fantasy_squads_id_fk" FOREIGN KEY ("challenger_squad_id") REFERENCES "public"."fantasy_squads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duels" ADD CONSTRAINT "duels_opponent_squad_id_fantasy_squads_id_fk" FOREIGN KEY ("opponent_squad_id") REFERENCES "public"."fantasy_squads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mini_league_members" ADD CONSTRAINT "mini_league_members_league_id_mini_leagues_id_fk" FOREIGN KEY ("league_id") REFERENCES "public"."mini_leagues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mini_league_members" ADD CONSTRAINT "mini_league_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mini_leagues" ADD CONSTRAINT "mini_leagues_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mini_leagues" ADD CONSTRAINT "mini_leagues_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "duels_opponent_squad_id_index" ON "duels" USING btree ("opponent_squad_id");--> statement-breakpoint
CREATE INDEX "mini_league_members_user_id_index" ON "mini_league_members" USING btree ("user_id");