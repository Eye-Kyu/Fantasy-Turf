import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./columns";
import { gameweeks } from "./calendar";
import { matchReaction, socialTarget } from "./enums";
import { players, users } from "./people";

// Social features: banter on a match and the player of the week vote. None of it
// changes points, ratings or bets.

/**
 * A short comment on any social target (a match, a goal, a transfer, ...). The target is
 * a type and an id rather than a foreign key, so one table serves them all; the service
 * checks the target exists. Removed by its author or an organizer (soft, never deleted).
 */
export const socialComments = pgTable(
  "social_comments",
  {
    id: id(),
    targetType: socialTarget().notNull(),
    targetId: uuid().notNull(),
    authorId: uuid()
      .notNull()
      .references(() => users.id),
    body: text().notNull(),
    createdAt: createdAt(),
    removedAt: timestamptz(),
    removedById: uuid().references(() => users.id),
  },
  (t) => [
    index().on(t.targetType, t.targetId, t.createdAt),
    // Mirrors SOCIAL.COMMENT_MAX_LENGTH in src/lib/constants.ts.
    check("social_comments_body_length", sql`char_length(${t.body}) between 1 and 280`),
  ],
);

/** One reaction of each kind per person per target; toggled on and off. */
export const socialReactions = pgTable(
  "social_reactions",
  {
    targetType: socialTarget().notNull(),
    targetId: uuid().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reaction: matchReaction().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.targetType, t.targetId, t.userId, t.reaction] })],
);

/** A player of the week vote: one per voter per gameweek, changeable while the vote is open. */
export const playerOfWeekVotes = pgTable(
  "player_of_week_votes",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    voterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.gameweekId, t.voterId)],
);
