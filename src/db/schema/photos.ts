import { index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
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
    createdAt: createdAt(),
    removedAt: timestamptz(),
    removedById: uuid().references(() => users.id),
  },
  (t) => [index().on(t.gameweekId, t.createdAt), index().on(t.createdAt)],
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
