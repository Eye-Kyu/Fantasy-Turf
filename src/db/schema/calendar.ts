import { sql } from "drizzle-orm";
import { boolean, check, date, doublePrecision, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { PLAYERS_PER_SIDE } from "../../lib/constants";
import { createdAt, id, timestamptz } from "./columns";
import { attendanceField, rsvpStatus } from "./enums";
import { players, users } from "./people";

export const seasons = pgTable("seasons", {
  id: id(),
  name: text().notNull().unique(),
  startsOn: date().notNull(),
  endsOn: date(),
});

export const gameweeks = pgTable(
  "gameweeks",
  {
    id: id(),
    seasonId: uuid()
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    // Kick-off of the first match. Game-day teams lock, RSVPs close and fantasy lineups
    // freeze at kickoffAt minus TEAM_LOCK_HOURS_BEFORE_KICKOFF (derived in
    // src/lib/gameweek.ts, not stored).
    kickoffAt: timestamptz().notNull(),
    // Set when reconciliation is confirmed; later edits need an OVERRIDE audit.
    lockedAt: timestamptz(),
    // The format (4- to 6-a-side), set by an organizer until the lock. Caps each game-day
    // team's size and sets how many players every fantasy lineup starts that week.
    playersPerSide: integer().notNull().default(PLAYERS_PER_SIDE.DEFAULT),
  },
  (t) => [
    unique().on(t.seasonId, t.number),
    check(
      "gameweeks_players_per_side_range",
      sql`${t.playersPerSide} BETWEEN ${sql.raw(String(PLAYERS_PER_SIDE.MIN))} AND ${sql.raw(String(PLAYERS_PER_SIDE.MAX))}`,
    ),
  ],
);

export const attendances = pgTable(
  "attendances",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    rsvp: rsvpStatus().notNull().default("NO_RESPONSE"),
    // Confirmed by the organizer on game day; only attended players can score.
    attended: boolean().notNull().default(false),
  },
  (t) => [unique().on(t.gameweekId, t.playerId)],
);

// Every change an organizer makes to someone else's RSVP or attendance (a player's own
// RSVP is not logged): who, when, and the value before and after, as text.
export const attendanceAuditLogs = pgTable(
  "attendance_audit_logs",
  {
    id: id(),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    actorId: uuid()
      .notNull()
      .references(() => users.id),
    field: attendanceField().notNull(),
    before: text().notNull(),
    after: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.gameweekId)],
);

export const playerRatings = pgTable(
  "player_ratings",
  {
    id: id(),
    playerId: uuid()
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    rating: doublePrecision().notNull(),
    delta: doublePrecision().notNull(),
    // What the rating and streak were before this gameweek, so it can be recalculated
    // if a correction changes the result after the lock.
    ratingBefore: doublePrecision(),
    streakBefore: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.playerId, t.gameweekId)],
);
