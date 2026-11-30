import { pgEnum } from "drizzle-orm/pg-core";
import { USER_ROLES } from "../../lib/auth/roles";
import { CHIPS, EVENT_TYPES, KIT_PATTERNS, PROP_TAGS, REACTIONS, RSVP_STATUSES, SOCIAL_TARGETS } from "../../lib/domain";

// Values come from src/lib/auth/roles.ts (see there for what each role may do).
export const userRole = pgEnum("user_role", USER_ROLES);

// Values come from src/lib/domain.ts (GOING_LATE counts as going).
export const rsvpStatus = pgEnum("rsvp_status", RSVP_STATUSES);

// Fantasy squad kit patterns (src/lib/domain.ts).
export const kitPattern = pgEnum("kit_pattern", KIT_PATTERNS);

// Values come from src/lib/domain.ts so scoring logic and the database share one list.
export const eventType = pgEnum("event_type", EVENT_TYPES);

export const auditAction = pgEnum("audit_action", [
  "CREATE",
  "VOID",
  "EDIT",
  "OVERRIDE", // organizer change after the gameweek was locked
]);

export const lineupSlot = pgEnum("lineup_slot", ["STARTER", "BENCH"]);

export const betType = pgEnum("bet_type", ["TOP_SCORER", "TOP_ASSISTS", "MATCH_WINNER"]);

export const betStatus = pgEnum("bet_status", ["OPEN", "WON", "LOST", "VOID"]);

// Values come from src/lib/domain.ts (see there; the emoji live in src/lib/social.ts).
export const matchReaction = pgEnum("match_reaction", REACTIONS);

// What a comment or reaction is attached to (src/lib/domain.ts).
export const socialTarget = pgEnum("social_target", SOCIAL_TARGETS);

// Values come from src/lib/domain.ts (what each chip does is in src/lib/fantasy.ts).
export const fantasyChip = pgEnum("fantasy_chip", CHIPS);

// What an organizer changed on someone's attendance row.
export const attendanceField = pgEnum("attendance_field", ["RSVP", "ATTENDED"]);

export const appealStatus = pgEnum("appeal_status", ["OPEN", "UPHELD", "REJECTED"]);

// Values come from src/lib/domain.ts (labels in src/lib/social.ts).
export const propTag = pgEnum("prop_tag", PROP_TAGS);

export const duelStatus = pgEnum("duel_status", ["PENDING", "ACCEPTED", "DECLINED"]);
