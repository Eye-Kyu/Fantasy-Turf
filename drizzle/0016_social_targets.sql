CREATE TYPE "public"."social_target" AS ENUM('MATCH', 'EVENT', 'TRANSFER', 'FINE', 'GAMEWEEK');--> statement-breakpoint
CREATE TABLE "social_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"target_type" "social_target" NOT NULL,
	"target_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by_id" uuid,
	CONSTRAINT "social_comments_body_length" CHECK (char_length("social_comments"."body") between 1 and 280)
);
--> statement-breakpoint
CREATE TABLE "social_reactions" (
	"target_type" "social_target" NOT NULL,
	"target_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reaction" "match_reaction" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_reactions_target_type_target_id_user_id_reaction_pk" PRIMARY KEY("target_type","target_id","user_id","reaction")
);
--> statement-breakpoint
ALTER TABLE "social_comments" ADD CONSTRAINT "social_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_comments" ADD CONSTRAINT "social_comments_removed_by_id_users_id_fk" FOREIGN KEY ("removed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_reactions" ADD CONSTRAINT "social_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_comments_target_type_target_id_created_at_index" ON "social_comments" USING btree ("target_type","target_id","created_at");--> statement-breakpoint
-- Match banter moves into the shared tables; the old ones are dropped in the next migration.
INSERT INTO "social_comments" ("id", "target_type", "target_id", "author_id", "body", "created_at", "removed_at", "removed_by_id")
SELECT "id", 'MATCH', "match_id", "author_id", "body", "created_at", "removed_at", "removed_by_id" FROM "match_comments";--> statement-breakpoint
INSERT INTO "social_reactions" ("target_type", "target_id", "user_id", "reaction", "created_at")
SELECT 'MATCH', "match_id", "user_id", "reaction", "created_at" FROM "match_reactions";
