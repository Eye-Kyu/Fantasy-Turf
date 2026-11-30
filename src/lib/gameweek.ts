/** Time rules for a gameweek. Pure functions: callers pass `now` so tests stay deterministic. */
import { TEAM_LOCK_HOURS_BEFORE_KICKOFF } from "@/lib/constants";
import { nairobiDate } from "@/lib/time";

const MS_PER_HOUR = 60 * 60 * 1000;

/** The moment game-day teams lock and RSVPs close. */
export function teamsLockAt(kickoffAt: Date): Date {
  return new Date(kickoffAt.getTime() - TEAM_LOCK_HOURS_BEFORE_KICKOFF * MS_PER_HOUR);
}

/** True once teams can no longer be changed (the lock moment itself counts as locked). */
export function areTeamsLocked(kickoffAt: Date, now: Date): boolean {
  return now.getTime() >= teamsLockAt(kickoffAt).getTime();
}

/** RSVPs (and team changes) are open until the lock moment. */
export function areRsvpsOpen(kickoffAt: Date, now: Date): boolean {
  return !areTeamsLocked(kickoffAt, now);
}

/**
 * Where the home screen's game-day card stands for a gameweek:
 * - "rsvp": answer and pick your team, until the lock;
 * - "locked": teams are out, predictions and bets are open, until kick-off;
 * - "live": the matches are on, for LIVE_HOURS from kick-off (or until the gameweek locks);
 * - "after": the results, the vote and kudos, for the rest of the vote window.
 */
export type HomePhase = "rsvp" | "locked" | "live" | "after";

/** How long after kick-off the home card shows the matches as live. */
export const LIVE_HOURS = 3;

export function homePhase(gameweek: { kickoffAt: Date; lockedAt: Date | null }, now: Date): HomePhase {
  const t = now.getTime();
  if (!areTeamsLocked(gameweek.kickoffAt, now)) return "rsvp";
  if (t < gameweek.kickoffAt.getTime()) return "locked";
  if (!gameweek.lockedAt && t < gameweek.kickoffAt.getTime() + LIVE_HOURS * MS_PER_HOUR) return "live";
  return "after";
}

/**
 * The gameweek the home screen is about: one that kicked off within the last
 * `recentHours` (its results and vote still matter), else the next one to kick off,
 * else none. Expects the gameweeks of one season in any order.
 */
export function pickHomeGameweek<T extends { kickoffAt: Date }>(gameweeks: readonly T[], now: Date, recentHours: number): T | null {
  const t = now.getTime();
  const byKickoff = [...gameweeks].sort((a, b) => a.kickoffAt.getTime() - b.kickoffAt.getTime());
  const recent = byKickoff.filter((g) => g.kickoffAt.getTime() <= t && t - g.kickoffAt.getTime() < recentHours * MS_PER_HOUR).at(-1);
  return recent ?? byKickoff.find((g) => g.kickoffAt.getTime() > t) ?? null;
}

/**
 * The gameweek that blocks the app until the player answers its RSVP, or null. RSVPs are
 * compulsory on match day: from midnight (Nairobi) of the kick-off date until RSVPs close,
 * someone who has not answered sees only the RSVP screen. After the close it is too late to
 * answer, so the gate lifts and the no-RSVP deduction applies instead.
 */
export function rsvpGateGameweek<T extends { id: string; kickoffAt: Date }>(
  gameweeks: readonly T[],
  answered: (gameweekId: string) => boolean,
  now: Date,
): T | null {
  const today = nairobiDate(now);
  return (
    gameweeks.find((g) => nairobiDate(g.kickoffAt) === today && areRsvpsOpen(g.kickoffAt, now) && !answered(g.id)) ?? null
  );
}
