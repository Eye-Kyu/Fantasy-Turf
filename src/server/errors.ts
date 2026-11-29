/** Errors the UI turns into messages; anything else is an unexpected failure. */

export class ForbiddenError extends Error {
  constructor(action: string) {
    super(`Not allowed to ${action}`);
    this.name = "ForbiddenError";
  }
}

export class EmailTakenError extends Error {
  constructor() {
    super("An account with that email already exists");
    this.name = "EmailTakenError";
  }
}

export class PhoneTakenError extends Error {
  constructor() {
    super("An account with that phone number already exists");
    this.name = "PhoneTakenError";
  }
}

export class InvalidInviteError extends Error {
  constructor() {
    super("This invite is invalid, expired or already used");
    this.name = "InvalidInviteError";
  }
}

export class TooManyAttemptsError extends Error {
  constructor() {
    super("Too many failed sign-in attempts");
    this.name = "TooManyAttemptsError";
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = "NotFoundError";
  }
}

export class TraitExistsError extends Error {
  constructor(name: string) {
    super(`A trait named "${name}" already exists`);
    this.name = "TraitExistsError";
  }
}

export class RsvpClosedError extends Error {
  constructor() {
    super("RSVPs for this gameweek are closed");
    this.name = "RsvpClosedError";
  }
}

export class SeasonExistsError extends Error {
  constructor(name: string) {
    super(`A season named "${name}" already exists`);
    this.name = "SeasonExistsError";
  }
}

export class TeamsLockedError extends Error {
  constructor() {
    super("Teams are locked for this gameweek");
    this.name = "TeamsLockedError";
  }
}

/** A game-day team would go over the gameweek's format, or the format below a team's size. */
export class TeamSizeError extends Error {
  constructor(
    readonly code: "team-full" | "format-too-small" | "team-name-taken",
    message: string,
  ) {
    super(message);
    this.name = "TeamSizeError";
  }
}

export class PlayerNotGoingError extends Error {
  constructor() {
    super("Only players who RSVP'd Going can be put on a team");
    this.name = "PlayerNotGoingError";
  }
}

/** Why a scoring or reconciliation action was refused; the code picks the message shown. */
export type ScoringErrorCode =
  | "not-open" // teams are not locked yet, so the match cannot be scored
  | "playing" // the user plays in this match
  | "not-scorer" // someone else is the live scorer
  | "scorer-taken"
  | "locked" // the gameweek is locked and the user is not an organizer
  | "invalid-event"
  | "not-reconciled";

export class ScoringError extends Error {
  constructor(
    readonly code: ScoringErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ScoringError";
  }
}

export class ViolationExistsError extends Error {
  constructor(name: string) {
    super(`A violation named "${name}" already exists`);
    this.name = "ViolationExistsError";
  }
}

/** A fine that cannot be issued as asked (inactive violation, wrong match, bad amount). */
export class InvalidFineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidFineError";
  }
}

/** Why a fantasy action was refused; the code picks the message shown. */
export type FantasyErrorCode =
  | "squad-exists"
  | "squad-invalid" // wrong number of players, duplicates, unknown players
  | "lineup-invalid" // wrong number of starters for the format, players not in the lineup, captain on the bench
  | "squad-full" // adding a player to a squad that already has SQUAD.SIZE
  | "over-budget"
  | "lineup-locked"
  | "no-gameweek" // no upcoming gameweek to apply it to
  | "transfer-used"
  | "no-squad"
  | "chip-used" // that chip was already played this season
  | "chip-busy" // another chip is already played this gameweek
  | "no-chip"
  | "free-hit-active" // squad changes wait until the Free Hit week is over
  | "no-free-hit";

export class FantasyError extends Error {
  constructor(
    readonly code: FantasyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "FantasyError";
  }
}

/** A betting rule was broken; `code` becomes a URL notice (see messages.ts). */
export class BettingError extends Error {
  constructor(
    readonly code: "closed" | "own-match" | "invalid-pick" | "stake" | "balance" | "duplicate",
    message: string,
  ) {
    super(message);
    this.name = "BettingError";
  }
}

export class InvalidResetError extends Error {
  constructor() {
    super("This reset link is invalid, expired or already used");
    this.name = "InvalidResetError";
  }
}

/** A profile picture upload was refused; `code` becomes a URL notice. */
export class PictureError extends Error {
  constructor(readonly code: "invalid" | "too-large" | "not-yours") {
    super(`Picture refused: ${code}`);
    this.name = "PictureError";
  }
}

/** A social action (comment, vote) was refused; `code` becomes a URL notice (see messages.ts). */
export class SocialError extends Error {
  constructor(
    readonly code: "comment-not-yours" | "vote-closed" | "vote-self" | "vote-not-played" | "prediction-closed" | "vote-own-goal" | "vote-not-a-goal" | "props-closed" | "props-not-played" | "props-not-teammate"
      | "duel-closed" | "duel-invalid" | "duel-exists" | "duel-not-yours" | "league-not-found" | "league-limit" | "league-not-member"
      | "photo-closed" | "photo-limit" | "photo-not-yours",
    message: string,
  ) {
    super(message);
    this.name = "SocialError";
  }
}

/** A fine appeal was refused; `code` becomes a URL notice (see messages.ts). */
export class AppealError extends Error {
  constructor(
    readonly code: "appeal-not-yours" | "appeal-exists" | "appeal-closed" | "appeal-own-fine",
    message: string,
  ) {
    super(message);
    this.name = "AppealError";
  }
}
