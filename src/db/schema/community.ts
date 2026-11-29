import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { gameweeks, seasons } from "./calendar";
import { createdAt, id, timestamptz } from "./columns";
import { duelStatus, propTag } from "./enums";
import { fantasySquads } from "./fantasy";
import { matchEvents, matches } from "./matches";
import { players, users } from "./people";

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

/** A goal of the week vote: one per voter per gameweek, for one goal, changeable while the vote is open. */
export const goalOfWeekVotes = pgTable(
  "goal_of_week_votes",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    voterId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    eventId: uuid()
      .notNull()
      .references(() => matchEvents.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.gameweekId, t.voterId)],
);

/**
 * Props: a player who played a match gives one teammate from the same side a tag
 * (PROP_TAGS). One per giver per match, changeable while the vote window is open.
 */
export const props = pgTable(
  "props",
  {
    id: id(),
    matchId: uuid()
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    giverId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    tag: propTag().notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.matchId, t.giverId), index().on(t.playerId)],
);

/**
 * A badge a player earned (ACHIEVEMENT_KINDS in src/lib/achievements.ts), once per player,
 * kind and key ("career", a season, a match or a gameweek). Awarded when a gameweek locks
 * (player of the week when its vote closes); a post-lock correction re-awards that gameweek.
 */
export const achievements = pgTable(
  "achievements",
  {
    id: id(),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    key: text().notNull(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    earnedAt: timestamptz().notNull(),
  },
  (t) => [unique().on(t.playerId, t.kind, t.key), index().on(t.earnedAt)],
);

/**
 * A fantasy duel: one manager challenges another for a gameweek; whoever's squad scores
 * more wins (computed from the fantasy points, nothing stored). Challenged and answered
 * before the gameweek's lineup deadline; one duel per pair per gameweek.
 */
export const duels = pgTable(
  "duels",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    challengerSquadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    opponentSquadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    status: duelStatus().notNull().default("PENDING"),
    createdAt: createdAt(),
    respondedAt: timestamptz(),
  },
  (t) => [
    unique().on(t.gameweekId, t.challengerSquadId, t.opponentSquadId),
    index().on(t.opponentSquadId),
    check("duels_two_squads", sql`${t.challengerSquadId} <> ${t.opponentSquadId}`),
  ],
);

/** A private fantasy table for a group of friends, joined with its code. */
export const miniLeagues = pgTable("mini_leagues", {
  id: id(),
  seasonId: uuid()
    .notNull()
    .references(() => seasons.id, { onDelete: "cascade" }),
  name: text().notNull(),
  code: text().notNull().unique(),
  ownerId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
});

export const miniLeagueMembers = pgTable(
  "mini_league_members",
  {
    leagueId: uuid()
      .notNull()
      .references(() => miniLeagues.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.leagueId, t.userId] }), index().on(t.userId)],
);
