import { check, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createdAt, id, timestamptz } from "./columns";
import { seasons } from "./calendar";
import { players, users } from "./people";

// A manual change to a player's season leaderboard points, outside any gameweek
// (a starting bonus, a penalty). Positive adds, negative takes away. It moves only the
// season total: fantasy points, ratings and bets are untouched. Voided, never deleted.
export const pointAdjustments = pgTable(
  "point_adjustments",
  {
    id: id(),
    playerId: uuid()
      .notNull()
      .references(() => players.id),
    seasonId: uuid()
      .notNull()
      .references(() => seasons.id),
    points: integer().notNull(),
    reason: text().notNull(),
    issuedById: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    voidedAt: timestamptz(),
    voidedById: uuid().references(() => users.id),
  },
  (t) => [
    index().on(t.seasonId, t.playerId),
    check("point_adjustments_points_nonzero", sql`${t.points} <> 0`),
  ],
);
