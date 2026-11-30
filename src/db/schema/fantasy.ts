import { sql } from "drizzle-orm";
import { boolean, check, integer, numeric, pgTable, primaryKey, text, unique, uuid } from "drizzle-orm/pg-core";
import { DEFAULT_KIT, SQUAD_NAME } from "../../lib/constants";
import { createdAt, id } from "./columns";
import { gameweeks, seasons } from "./calendar";
import { fantasyChip, kitPattern, lineupSlot } from "./enums";
import { players, users } from "./people";

// A manager's persistent roster for one season.
export const fantasySquads = pgTable(
  "fantasy_squads",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    seasonId: uuid()
      .notNull()
      .references(() => seasons.id, { onDelete: "cascade" }),
    // Money left to spend, in millions. Starts at FANTASY_BUDGET minus the squad's price;
    // a transfer sells at the current price and buys at the current price, so price
    // moves become spendable money only when a player is sold.
    bank: numeric({ precision: 5, scale: 1 }).notNull(),
    // The squad's name and kit, chosen by the manager (FPL-style). Migration 0024 named
    // existing squads after their manager.
    name: text().notNull(),
    kitPattern: kitPattern().notNull().default(DEFAULT_KIT.pattern),
    kitPrimary: text().notNull().default(DEFAULT_KIT.primary),
    kitSecondary: text().notNull().default(DEFAULT_KIT.secondary),
    // A squad never scores gameweeks that locked before it existed.
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.userId, t.seasonId),
    check(
      "fantasy_squads_name_length",
      sql`char_length(${t.name}) BETWEEN ${sql.raw(String(SQUAD_NAME.MIN))} AND ${sql.raw(String(SQUAD_NAME.MAX))}`,
    ),
    check("fantasy_squads_kit_primary_hex", sql`${t.kitPrimary} ~ '^#[0-9a-f]{6}$'`),
    check("fantasy_squads_kit_secondary_hex", sql`${t.kitSecondary} ~ '^#[0-9a-f]{6}$'`),
  ],
);

// Current roster membership (SQUAD.SIZE players; fewer while an old squad fills up). Starter/bench/captain live on the
// per-gameweek lineup so past gameweeks keep scoring from the lineup as it stood.
export const fantasySquadPlayers = pgTable(
  "fantasy_squad_players",
  {
    squadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id),
  },
  (t) => [primaryKey({ columns: [t.squadId, t.playerId] })],
);

// Snapshot of a squad's selection for one gameweek, frozen at the lineup deadline. With
// the Free Hit chip it may hold players who are not in the roster (that week only).
export const fantasyLineups = pgTable(
  "fantasy_lineups",
  {
    id: id(),
    squadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    // Cached when the gameweek locks.
    points: integer(),
  },
  (t) => [unique().on(t.squadId, t.gameweekId)],
);

export const fantasyLineupPlayers = pgTable(
  "fantasy_lineup_players",
  {
    lineupId: uuid()
      .notNull()
      .references(() => fantasyLineups.id, { onDelete: "cascade" }),
    playerId: uuid()
      .notNull()
      .references(() => players.id),
    slot: lineupSlot().notNull(),
    // Auto-sub priority for BENCH slots (1 = first sub); null for starters.
    benchOrder: integer(),
    isCaptain: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.lineupId, t.playerId] })],
);

export const transfers = pgTable(
  "transfers",
  {
    id: id(),
    squadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id),
    playerOutId: uuid()
      .notNull()
      .references(() => players.id),
    playerInId: uuid()
      .notNull()
      .references(() => players.id),
    createdAt: createdAt(),
  },
  // Enforces the 1-transfer-per-gameweek limit (TRANSFERS_PER_GAMEWEEK in
  // src/lib/constants.ts). Raising the limit means dropping this constraint.
  (t) => [unique().on(t.squadId, t.gameweekId)],
);

// A chip a squad played on a gameweek. Squads are per season, so the first unique makes
// each chip once per season and the second allows one chip per gameweek. Cancelling
// before the deadline deletes the row (nothing has been scored yet).
export const fantasyChips = pgTable(
  "fantasy_chips",
  {
    id: id(),
    squadId: uuid()
      .notNull()
      .references(() => fantasySquads.id, { onDelete: "cascade" }),
    gameweekId: uuid()
      .notNull()
      .references(() => gameweeks.id, { onDelete: "cascade" }),
    chip: fantasyChip().notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.squadId, t.chip), unique().on(t.squadId, t.gameweekId)],
);
