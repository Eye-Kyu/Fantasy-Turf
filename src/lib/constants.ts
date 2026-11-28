/**
 * Single source of truth for league rules. Import these everywhere; never hardcode
 * a point value, squad size or limit elsewhere (see CODING_STANDARDS.md).
 */
import type { EventType } from "@/lib/domain";

/** Fantasy squad shape: 4 starters + 2 bench. */
export const SQUAD = { STARTERS: 4, BENCH: 2 } as const;

/**
 * Transfers allowed per gameweek. Also enforced by the unique constraint on
 * `Transfer(squadId, gameweekId)`; raising this means dropping that constraint.
 */
export const TRANSFERS_PER_GAMEWEEK = 1;

/** The captain's points are multiplied by this. */
export const CAPTAIN_MULTIPLIER = 2;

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
 * TODO: values of 0 are undecided, see "Open items" in CLAUDE.md. Defenders are not
 * worth picking until SAVE / KEY_TACKLE (and a clean-sheet bonus) are set.
 */
export const EVENT_POINTS: Record<EventType, number> = {
  GOAL: 2,
  ASSIST: 1,
  SAVE: 0,
  KEY_TACKLE: 0,
};

/**
 * Extra points that are not live events. The man of the match is chosen by an organizer
 * for each match; a late drop-out is someone put on a team who then did not play.
 */
export const BONUS_POINTS = { MAN_OF_THE_MATCH: 5, LATE_DROPOUT: -7 } as const;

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

/** Money in the fantasy game is in millions (M). A squad's total price may not exceed this. */
export const FANTASY_BUDGET = 50;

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
