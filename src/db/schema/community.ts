import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./columns";
import { matches } from "./matches";
import { users } from "./people";

// Games people play alongside the football, for fun only: none of it changes points,
// ratings, bets or fantasy scores.

/**
 * A score prediction for one match: goals for its side 1 and side 2 team. One per person
 * per match, changeable until kick-off; scored once the match is reconciled
 * (PREDICTION in src/lib/constants.ts).
 */
export const matchPredictions = pgTable(
  "match_predictions",
  {
    id: id(),
    matchId: uuid()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    side1Goals: integer().notNull(),
    side2Goals: integer().notNull(),
    createdAt: createdAt(),
    updatedAt: timestamptz().notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.matchId, t.userId),
    index().on(t.userId),
    // Mirrors PREDICTION.MAX_GOALS.
    check("match_predictions_goals", sql`${t.side1Goals} between 0 and 30 and ${t.side2Goals} between 0 and 30`),
  ],
);
