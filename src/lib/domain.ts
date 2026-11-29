/**
 * Domain types shared by pure logic (scoring, balancing, ratings) and the database
 * schema. The `event_type` enum in src/db/schema/enums.ts is built from this list, so
 * the code and the database cannot drift apart.
 */
export const EVENT_TYPES = ["GOAL", "ASSIST", "SAVE", "KEY_TACKLE"] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/**
 * Reactions anyone can leave on a match or any other social target, one of each per
 * person. The `match_reaction` enum (named before reactions went beyond matches) is built
 * from this list; the emoji drawn for each is in src/lib/social.ts.
 */
export const REACTIONS = ["FIRE", "GOAT", "CLAP", "LAUGH", "SHOCK"] as const;

export type Reaction = (typeof REACTIONS)[number];

/**
 * Fantasy chips, each playable once per season and one per gameweek (see src/lib/fantasy.ts
 * for what each does). The `fantasy_chip` enum is built from this list.
 */
export const CHIPS = ["TRIPLE_CAPTAIN", "BENCH_BOOST", "FREE_HIT"] as const;

export type Chip = (typeof CHIPS)[number];

/**
 * What a comment or reaction can be attached to: a match, one match event (a goal), a
 * transfer, a fine, a whole gameweek, a player's achievement or a game-day photo. The `social_target` enum is built from this list;
 * which row each points at is checked in src/server/social.ts.
 */
export const SOCIAL_TARGETS = ["MATCH", "EVENT", "TRANSFER", "FINE", "GAMEWEEK", "ACHIEVEMENT", "PHOTO"] as const;

export type SocialTargetType = (typeof SOCIAL_TARGETS)[number];

/**
 * Props: after a match a player gives one teammate a tag for how they played. Social
 * only. The `prop_tag` enum is built from this list; labels are in src/lib/social.ts.
 */
export const PROP_TAGS = ["WALL", "ENGINE", "MAGIC", "LEADER", "SNIPER", "VISION"] as const;

export type PropTag = (typeof PROP_TAGS)[number];

/** A thing people can react to and talk about. */
export interface SocialTarget {
  type: SocialTargetType;
  id: string;
}
