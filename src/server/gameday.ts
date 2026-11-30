/**
 * The organizer's game day: a checklist of where a gameweek stands, and marking everyone
 * who said Going as here in one pass (then fixing the few who did not come).
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendanceAuditLogs, attendances, gameweeks, matchEvents, matches } from "@/db/schema";
import { GOING_STATUSES } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { type Actor, assertCan } from "./actor";
import { refreshAfterCorrection } from "./corrections";
import { NotFoundError } from "./errors";
import { syncLateArrivalFines } from "./fines";
import { getGameweekTeams } from "./teams";

export type StepState = "done" | "now" | "later";

export interface ChecklistStep {
  key: "rsvps" | "teams" | "lock" | "score" | "attendance" | "reconcile" | "locked";
  label: string;
  detail: string;
  state: StepState;
  /** Where the step is done, relative to the gameweek page. */
  /** Where the step is done, under the gameweek (the run page, or the teams page). */
  path: "/run#players" | "/run#matches" | "/teams";
}

/**
 * Where a gameweek stands, in game-day order. The first step not yet done is "now";
 * the ones after it are "later". Pure apart from the reads, so it is cheap to show.
 */
export async function getGameDayChecklist(db: DbExecutor, gameweekId: string, now = new Date()): Promise<ChecklistStep[]> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");

  const [counts] = await db
    .select({
      going: sql<number>`count(*) filter (where ${attendances.rsvp} in ('GOING', 'GOING_LATE'))::int`,
      attended: sql<number>`count(*) filter (where ${attendances.attended})::int`,
    })
    .from(attendances)
    .where(eq(attendances.gameweekId, gameweekId));
  const sorted = await getGameweekTeams(db, gameweekId);
  const matchRows = await db.select({ id: matches.id, reconciledAt: matches.reconciledAt }).from(matches).where(eq(matches.gameweekId, gameweekId));
  const scoredMatches = matchRows.length === 0 ? 0 : (await db
    .selectDistinct({ matchId: matchEvents.matchId })
    .from(matchEvents)
    .where(inArray(matchEvents.matchId, matchRows.map((m) => m.id)))).length;

  const locked = areTeamsLocked(gameweek.kickoffAt, now);
  const going = counts?.going ?? 0;
  const attended = counts?.attended ?? 0;
  const teamsFilled = sorted.length > 0 && sorted.every((m) => m.teams.every((t) => t.players.length > 0));
  const waiting = sorted.reduce((n, m) => n + m.unassigned.length, 0);
  const reconciled = matchRows.filter((m) => m.reconciledAt).length;

  const steps: Omit<ChecklistStep, "state">[] = [
    { key: "rsvps", label: "RSVPs in", detail: `${going} going`, path: "/run#players" },
    { key: "teams", label: "Teams sorted", detail: sorted.length === 0 ? "No matches yet" : waiting > 0 ? `${waiting} going, not on a team` : "Every match has its teams", path: "/teams" },
    { key: "lock", label: "Teams locked", detail: locked ? "Locked" : "Locks 3 hours before kick-off", path: "/teams" },
    { key: "score", label: "Matches scored", detail: `${scoredMatches} of ${matchRows.length} have events`, path: "/run#matches" },
    { key: "attendance", label: "Attendance confirmed", detail: `${attended} marked here`, path: "/run#players" },
    { key: "reconcile", label: "Matches reconciled", detail: `${reconciled} of ${matchRows.length}`, path: "/run#matches" },
    { key: "locked", label: "Gameweek locked", detail: gameweek.lockedAt ? "Points are final" : "Points still provisional", path: "/run#matches" },
  ];
  const done: Record<ChecklistStep["key"], boolean> = {
    rsvps: locked || going > 0,
    teams: teamsFilled && waiting === 0,
    lock: locked,
    score: matchRows.length > 0 && scoredMatches === matchRows.length,
    attendance: attended > 0,
    reconcile: matchRows.length > 0 && reconciled === matchRows.length,
    locked: gameweek.lockedAt !== null,
  };
  // Once the gameweek is locked every earlier step is history, whatever its numbers say.
  if (gameweek.lockedAt) for (const key of Object.keys(done) as ChecklistStep["key"][]) done[key] = true;

  let seenOpen = false;
  return steps.map((step) => {
    if (done[step.key]) return { ...step, state: "done" };
    const state: StepState = seenOpen ? "later" : "now";
    seenOpen = true;
    return { ...step, state };
  });
}

/**
 * Marks everyone who said Going as here, in one go; organizers then fix the exceptions.
 * Each change is audited like a single one. Returns how many players were marked.
 */
export async function markGoingAsAttended(db: DbExecutor, actor: Actor, gameweekId: string): Promise<number> {
  assertCan(actor, "confirmAttendance");
  const [gameweek] = await db.select({ id: gameweeks.id }).from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");

  const marked = await db.transaction(async (tx) => {
    const rows = await tx
      .update(attendances)
      .set({ attended: true })
      .where(and(eq(attendances.gameweekId, gameweekId), inArray(attendances.rsvp, [...GOING_STATUSES]), eq(attendances.attended, false)))
      .returning({ playerId: attendances.playerId });
    if (rows.length > 0) {
      await tx.insert(attendanceAuditLogs).values(rows.map((r) => ({
        gameweekId, playerId: r.playerId, actorId: actor.userId, field: "ATTENDED" as const, before: "ABSENT", after: "ATTENDED",
      })));
    }
    return rows.length;
  });
  if (marked > 0) {
    await syncLateArrivalFines(db, actor, gameweekId);
    await refreshAfterCorrection(db, gameweekId);
  }
  return marked;
}
