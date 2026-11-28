/**
 * Domain types shared by pure logic (scoring, balancing, ratings) and the database
 * schema. The `event_type` enum in src/db/schema/enums.ts is built from this list, so
 * the code and the database cannot drift apart.
 */
export const EVENT_TYPES = ["GOAL", "ASSIST", "SAVE", "KEY_TACKLE"] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/**
 * Reactions anyone can leave on a match, one of each per person. The `match_reaction`
 * enum is built from this list; the emoji drawn for each is in src/lib/social.ts.
 */
export const REACTIONS = ["FIRE", "GOAT", "CLAP", "LAUGH", "SHOCK"] as const;

export type Reaction = (typeof REACTIONS)[number];

/**
 * Fantasy chips, each playable once per season and one per gameweek (see src/lib/fantasy.ts
 * for what each does). The `fantasy_chip` enum is built from this list.
 */
export const CHIPS = ["TRIPLE_CAPTAIN", "BENCH_BOOST", "FREE_HIT"] as const;

export type Chip = (typeof CHIPS)[number];
