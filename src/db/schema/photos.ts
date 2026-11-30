import { sql } from "drizzle-orm";
import { boolean, index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { gameweeks } from "./calendar";
import { bytea, createdAt, id, timestamptz } from "./columns";
import { players, users } from "./people";

// Game-day photos, stored in the database like profile pictures (re-encoded as WebP, so
// metadata such as GPS is gone). Each has a full-size copy (long side at most 1600px) and
// a thumbnail for the photo wall. Removed softly, by the uploader or an organizer.
export const gameweekPhotos = pgTable(
  "gameweek_photos",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    uploaderId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    image: bytea().notNull(),
    thumbnail: bytea().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    caption: text(),
    // The gameweek's group photo, picked by an organizer: shown at the top of the gameweek
    // and behind its results. At most one per gameweek (partial unique index).
    isGroupPhoto: boolean().notNull().default(false),
    createdAt: createdAt(),
    removedAt: timestamptz(),
    removedById: uuid().references(() => users.id),
  },
  (t) => [
    index().on(t.gameweekId, t.createdAt),
    index().on(t.createdAt),
    uniqueIndex("gameweek_photos_one_group_photo").on(t.gameweekId).where(sql`${t.isGroupPhoto}`),
  ],
);

/** Who is in a photo. */
export const photoTags = pgTable(
  "photo_tags",
  {
    photoId: uuid()
      .notNull()
      .references(() => gameweekPhotos.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.photoId, t.playerId] })],
);
