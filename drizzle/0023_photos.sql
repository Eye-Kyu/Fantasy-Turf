ALTER TYPE "public"."social_target" ADD VALUE 'PHOTO';--> statement-breakpoint
CREATE TABLE "gameweek_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gameweek_id" uuid NOT NULL,
	"uploader_id" uuid NOT NULL,
	"image" "bytea" NOT NULL,
	"thumbnail" "bytea" NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"caption" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by_id" uuid
);
--> statement-breakpoint
CREATE TABLE "photo_tags" (
	"photo_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	CONSTRAINT "photo_tags_photo_id_player_id_pk" PRIMARY KEY("photo_id","player_id")
);
--> statement-breakpoint
ALTER TABLE "gameweek_photos" ADD CONSTRAINT "gameweek_photos_gameweek_id_gameweeks_id_fk" FOREIGN KEY ("gameweek_id") REFERENCES "public"."gameweeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameweek_photos" ADD CONSTRAINT "gameweek_photos_uploader_id_users_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gameweek_photos" ADD CONSTRAINT "gameweek_photos_removed_by_id_users_id_fk" FOREIGN KEY ("removed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_tags" ADD CONSTRAINT "photo_tags_photo_id_gameweek_photos_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."gameweek_photos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_tags" ADD CONSTRAINT "photo_tags_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gameweek_photos_gameweek_id_created_at_index" ON "gameweek_photos" USING btree ("gameweek_id","created_at");--> statement-breakpoint
CREATE INDEX "gameweek_photos_created_at_index" ON "gameweek_photos" USING btree ("created_at");