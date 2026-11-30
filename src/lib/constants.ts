/**
 * Single source of truth for league rules. Import these everywhere; never hardcode
 * a point value, squad size or limit elsewhere (see CODING_STANDARDS.md).
 */
import type { EventType, Kit } from "@/lib/domain";

/**
 * Players per game-day team. An organizer sets each gameweek's format (4- to 6-a-side)
 * until the lock; a team may not go over it, and fantasy lineups start that many players.
 */
export const PLAYERS_PER_SIDE = { MIN: 4, MAX: 6, DEFAULT: 4 } as const;

/**
 * Fantasy squad size: enough for the biggest format plus a bench of two, so the bench is
 * 4 at 4-a-side, 3 at 5-a-side and 2 at 6-a-side.
 */
export const SQUAD = { SIZE: PLAYERS_PER_SIDE.MAX + 2 } as const;

/**
 * Transfers allowed per gameweek. Also enforced by the unique constraint on
 * `Transfer(squadId, gameweekId)`; raising this means dropping that constraint.
 */
export const TRANSFERS_PER_GAMEWEEK = 1;

/** The captain's points are multiplied by this; by TRIPLE_CAPTAIN_MULTIPLIER with that chip. */
export const CAPTAIN_MULTIPLIER = 2;
export const TRIPLE_CAPTAIN_MULTIPLIER = 3;

/** A team earns the goal-difference bonus once it leads by this many goals. */
export const GOAL_DIFF_BONUS_THRESHOLD = 2;

/** Points given to every player on a team that earns the goal-difference bonus. */
export const GOAL_DIFF_BONUS_POINTS = 1;

/**
 * Points per individual event. `Record<EventType, number>` makes the compiler flag
 * any new event type that has no value here.
 *
 * Rule breaking is not an event: deductions are issued manually as fines (see
 * src/lib/scoring/fines.ts).
 *
 * Saves and key tackles score so defenders and keepers are worth picking (decided).
 */
export const EVENT_POINTS: Record<EventType, number> = {
  GOAL: 2,
  ASSIST: 1,
  SAVE: 1,
  KEY_TACKLE: 1,
};

/**
 * Low-concede band, the street version of a clean sheet: every player on a team that
 * concedes at most MAX_CONCEDED goals in a match gets POINTS (decided).
 */
export const LOW_CONCEDE = { MAX_CONCEDED: 2, POINTS: 2 } as const;

/**
 * Extra points that are not live events. The man of the match is chosen by an organizer
 * for each match; a late drop-out is someone put on a team who then did not play; no RSVP
 * is a player who had not answered by the time RSVPs closed (the lock).
 */
export const BONUS_POINTS = { MAN_OF_THE_MATCH: 5, LATE_DROPOUT: -7, NO_RSVP: -10 } as const;

/**
 * The catalog violation issued automatically when someone who answered "Coming late" is
 * marked attended (must match a name in DEFAULT_VIOLATIONS, src/lib/violations.ts).
 */
export const LATE_ARRIVAL_VIOLATION = "Late arrival";

/** Fantasy squad name length (database check on fantasy_squads.name). */
export const SQUAD_NAME = { MIN: 3, MAX: 24 } as const;

/** A new squad's kit until the manager picks one: white with a dark green trim. */
export const DEFAULT_KIT: Kit = { pattern: "PLAIN", primary: "#f7f7f2", secondary: "#123b2c" };

/**
 * Colours a manager can pick for their kit. A fixed palette keeps every kit readable on
 * the pitch and in both themes (no near-pitch greens).
 */
export const KIT_COLOURS = [
  "#f7f7f2", "#111111", "#c8102e", "#ff6b00", "#ffd200", "#1e5bc6",
  "#6cabdd", "#5b2a86", "#a7194b", "#00a3a3", "#123b2c", "#8a8d91",
] as const;

/**
 * Game-day teams lock, and RSVPs close, this many hours before kick-off. Sorting
 * into teams happens before this moment; nobody is moved after it.
 */
export const TEAM_LOCK_HOURS_BEFORE_KICKOFF = 3;

/** Upper bound for one fine's deduction, to catch typos (e.g. 30 instead of 3). */
export const MAX_FINE_POINTS = 20;
/** Largest manual season adjustment, either way, per player in one go (see src/server/adjustments.ts). */
export const MAX_ADJUSTMENT_POINTS = 100;

/**
 * Social features (src/lib/social.ts). The player of the week vote opens at kick-off and
 * stays open this long; it is for bragging rights only and changes no points.
 */
export const SOCIAL = { COMMENT_MAX_LENGTH: 280, VOTE_WINDOW_HOURS: 48 } as const;

/**
 * Score predictions (src/lib/predictions.ts): free for everyone, open until kick-off,
 * scored when the match is reconciled. Points here are for the predictions table only.
 */
export const PREDICTION = { EXACT: 3, RESULT: 1, MAX_GOALS: 30 } as const;

/**
 * Game-day photos (src/server/photos.ts): the upload limit (phones shrink photos before
 * sending, see photo-upload.tsx), sizes kept, and how many each person may add per gameweek.
 */
export const PHOTOS = { MAX_UPLOAD_BYTES: 2.5 * 1024 * 1024, FULL_SIZE: 1600, THUMB_SIZE: 480, PER_USER_PER_GAMEWEEK: 10, MAX_TAGS: 12, CAPTION_MAX_LENGTH: 140 } as const;

/** The home feed (src/lib/feed.ts): how many items one page shows before "Show more". */
export const FEED = { PAGE_SIZE: 20 } as const;

/**
 * Money in the fantasy game is in millions (M). A squad's total price may not exceed this.
 * It was 50M for 6 players; migration 0013 gave existing squads the extra 17M in the bank.
 */
export const FANTASY_BUDGET = 67;

/**
 * Player price follows rating: BASE at BASE_RATING, one more million per
 * RATING_PER_MILLION points of rating, kept between MIN and MAX. Tunable; not validated
 * against real games yet.
 */
export const PRICE = { BASE: 8, MIN: 4, MAX: 15, BASE_RATING: 1000, RATING_PER_MILLION: 50 } as const;

/**
 * Rating changes once per locked gameweek from form (not Elo): it rises for goals,
 * assists, turning up and turning up week after week; it falls for missing a game and
 * for fines. Tunable.
 */
export const RATING = {
  START: 1000,
  MIN: 600,
  MAX: 1500,
  GOAL: 10,
  ASSIST: 6,
  PLAYED: 4,
  /** Per consecutive gameweek attended before this one, up to STREAK_CAP in total. */
  STREAK_PER_GAMEWEEK: 2,
  STREAK_CAP: 8,
  /** Said they were going and did not turn up. */
  NO_SHOW_AFTER_GOING: -12,
  /** Did not turn up and had not said they were going. */
  ABSENT: -4,
  PER_FINE_POINT: -5,
} as const;

/**
 * Betting uses virtual points only (never money). Each season everyone starts with
 * START points and earns ALLOWANCE more for every gameweek that locks, so nobody is
 * stuck broke. Bets on a match are pooled: winners share all stakes in proportion.
 */
export const BETTING = { START: 100, ALLOWANCE: 10, MIN_STAKE: 1, MAX_STAKE: 50 } as const;
