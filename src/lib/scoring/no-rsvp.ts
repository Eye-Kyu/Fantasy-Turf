/**
 * The no-RSVP deduction: answering is compulsory, so anyone with an account who had not
 * said Going, Coming late or Not going by the time RSVPs closed (the team lock) loses
 * -BONUS_POINTS.NO_RSVP points that gameweek. Pure, like engine.ts.
 */
import { BONUS_POINTS } from "@/lib/constants";
import type { RsvpStatus } from "@/lib/domain";

export interface RsvpCandidate {
  playerId: string;
  /** Players without an account cannot answer, so they are never charged. */
  hasAccount: boolean;
  /** Someone who joined after RSVPs closed could not have answered in time. */
  joinedAt: Date;
}

/**
 * Who is charged for not answering, with the points (positive) each loses. Empty before
 * the lock (`rsvpsClosed` false), because there is still time to answer.
 */
export function noRsvpDeductions(
  candidates: readonly RsvpCandidate[],
  rsvps: ReadonlyMap<string, RsvpStatus>,
  lockAt: Date,
  rsvpsClosed: boolean,
): Map<string, number> {
  const charged = new Map<string, number>();
  if (!rsvpsClosed) return charged;
  for (const c of candidates) {
    if (!c.hasAccount || c.joinedAt.getTime() >= lockAt.getTime()) continue;
    if ((rsvps.get(c.playerId) ?? "NO_RESPONSE") === "NO_RESPONSE") charged.set(c.playerId, -BONUS_POINTS.NO_RSVP);
  }
  return charged;
}
