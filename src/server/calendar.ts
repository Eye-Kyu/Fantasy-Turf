/** Seasons, gameweeks, RSVPs and confirmed attendance. */
import { refreshAfterCorrection } from "./corrections";
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { alias } from "drizzle-orm/pg-core";
import { attendanceAuditLogs, attendances, gameDayTeamPlayers, gameweeks, matches, players, seasons, users } from "@/db/schema";
import { areRsvpsOpen, rsvpGateGameweek } from "@/lib/gameweek";
import type { RsvpStatus } from "@/lib/domain";
import { type Actor, assertCan } from "./actor";
import { isUniqueViolation } from "./db-errors";
import { NotFoundError, RsvpClosedError, SeasonExistsError } from "./errors";
import { syncLateArrivalFines } from "./fines";

export async function createSeason(db: DbExecutor, actor: Actor, input: { name: string; startsOn: string }) {
  assertCan(actor, "manageCalendar");
  try {
    const [season] = await db.insert(seasons).values(input).returning({ id: seasons.id });
    return season!;
  } catch (error) {
    if (isUniqueViolation(error)) throw new SeasonExistsError(input.name);
    throw error;
  }
}

/** Newest season first. */
export async function listSeasons(db: DbExecutor) {
  return db.select().from(seasons).orderBy(desc(seasons.startsOn));
}

/** True while one of the season's gameweeks has kicked off but is not locked yet, so its tables should follow live. */
export async function hasLiveGameweek(db: DbExecutor, seasonId: string, now = new Date()): Promise<boolean> {
  const [row] = await db
    .select({ id: gameweeks.id })
    .from(gameweeks)
    .where(and(eq(gameweeks.seasonId, seasonId), lt(gameweeks.kickoffAt, now), isNull(gameweeks.lockedAt)))
    .limit(1);
  return row !== undefined;
}

/** Adds the next numbered gameweek to a season. */
export async function createGameweek(db: DbExecutor, actor: Actor, input: { seasonId: string; kickoffAt: Date }) {
  assertCan(actor, "manageCalendar");
  const [season] = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, input.seasonId));
  if (!season) throw new NotFoundError("Season");

  const [latest] = await db
    .select({ number: sql<number>`coalesce(max(${gameweeks.number}), 0)::int` })
    .from(gameweeks)
    .where(eq(gameweeks.seasonId, input.seasonId));
  const [gameweek] = await db
    .insert(gameweeks)
    .values({
      seasonId: input.seasonId,
      number: latest!.number + 1,
      kickoffAt: input.kickoffAt,
    })
    .returning({ id: gameweeks.id });
  return gameweek!;
}

export async function listGameweeks(db: DbExecutor, seasonId: string) {
  return db.select().from(gameweeks).where(eq(gameweeks.seasonId, seasonId)).orderBy(asc(gameweeks.number));
}

export async function getGameweek(db: DbExecutor, gameweekId: string) {
  const [row] = await db
    .select({ gameweek: gameweeks, seasonName: seasons.name })
    .from(gameweeks)
    .innerJoin(seasons, eq(seasons.id, gameweeks.seasonId))
    .where(eq(gameweeks.id, gameweekId));
  return row ? { ...row.gameweek, seasonName: row.seasonName } : null;
}

/** The soonest gameweek that has not kicked off yet, or null. */
export async function getNextGameweek(db: DbExecutor, now = new Date()) {
  const [row] = await db
    .select({ id: gameweeks.id })
    .from(gameweeks)
    .where(gt(gameweeks.kickoffAt, now))
    .orderBy(asc(gameweeks.kickoffAt))
    .limit(1);
  return row ? getGameweek(db, row.id) : null;
}

/**
 * Sets a player's RSVP. Players change only their own, and only until the lock.
 * Organizers may set anyone's at any time (e.g. a late drop-out told to them on WhatsApp).
 *
 * @throws RsvpClosedError if a player tries after the lock.
 */
export async function setRsvp(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; playerId: string; status: Exclude<RsvpStatus, "NO_RESPONSE"> },
  now = new Date(),
): Promise<void> {
  const gameweek = await getGameweek(db, input.gameweekId);
  if (!gameweek) throw new NotFoundError("Gameweek");

  const [own] = await db.select({ id: players.id }).from(players).where(eq(players.userId, actor.userId));
  const isOwn = own?.id === input.playerId;
  if (!isOwn) assertCan(actor, "confirmAttendance");
  if (isOwn && !areRsvpsOpen(gameweek.kickoffAt, now)) throw new RsvpClosedError();

  await db.transaction(async (tx) => {
    const before = await currentAttendance(tx, input.gameweekId, input.playerId);
    if (!isOwn && before.rsvp !== input.status) {
      await tx.insert(attendanceAuditLogs).values({
        gameweekId: input.gameweekId, playerId: input.playerId, actorId: actor.userId, field: "RSVP", before: before.rsvp, after: input.status,
      });
    }
    await tx
      .insert(attendances)
      .values({ gameweekId: input.gameweekId, playerId: input.playerId, rsvp: input.status })
      .onConflictDoUpdate({ target: [attendances.gameweekId, attendances.playerId], set: { rsvp: input.status } });

    // Someone who is no longer coming must not stay on a team (teams only hold Going players).
    if (input.status === "NOT_GOING") {
      await tx.delete(gameDayTeamPlayers).where(
        and(
          eq(gameDayTeamPlayers.playerId, input.playerId),
          inArray(
            gameDayTeamPlayers.matchId,
            tx.select({ id: matches.id }).from(matches).where(eq(matches.gameweekId, input.gameweekId)),
          ),
        ),
      );
    }
  });
  // An organizer may switch someone to or from "Coming late" after they were marked here.
  if (!isOwn) {
    await syncLateArrivalFines(db, actor, input.gameweekId);
    // A changed RSVP after the lock moves the no-RSVP deduction, so settle again.
    await refreshAfterCorrection(db, input.gameweekId);
  }
}

/** Records on game day whether a player actually turned up. Organizers only. */
export async function confirmAttendance(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; playerId: string; attended: boolean },
): Promise<void> {
  assertCan(actor, "confirmAttendance");
  const gameweek = await getGameweek(db, input.gameweekId);
  if (!gameweek) throw new NotFoundError("Gameweek");

  await db.transaction(async (tx) => {
    const before = await currentAttendance(tx, input.gameweekId, input.playerId);
    if (before.attended !== input.attended) {
      await tx.insert(attendanceAuditLogs).values({
        gameweekId: input.gameweekId, playerId: input.playerId, actorId: actor.userId, field: "ATTENDED",
        before: before.attended ? "ATTENDED" : "ABSENT", after: input.attended ? "ATTENDED" : "ABSENT",
      });
    }
    await tx
      .insert(attendances)
      .values({ gameweekId: input.gameweekId, playerId: input.playerId, attended: input.attended })
      .onConflictDoUpdate({ target: [attendances.gameweekId, attendances.playerId], set: { attended: input.attended } });
  });
  await syncLateArrivalFines(db, actor, input.gameweekId);
  await refreshAfterCorrection(db, input.gameweekId);
}

/** A player's attendance row for a gameweek, or the defaults when there is none yet. */
async function currentAttendance(db: DbExecutor, gameweekId: string, playerId: string) {
  const [row] = await db
    .select({ rsvp: attendances.rsvp, attended: attendances.attended })
    .from(attendances)
    .where(and(eq(attendances.gameweekId, gameweekId), eq(attendances.playerId, playerId)));
  return row ?? { rsvp: "NO_RESPONSE" as const, attended: false };
}

/** Organizer changes to RSVPs and attendance for a gameweek, newest first, with names. */
export async function listAttendanceAudit(db: DbExecutor, gameweekId: string) {
  const actors = alias(players, "actor_player");
  return db
    .select({
      id: attendanceAuditLogs.id,
      playerName: players.displayName,
      actorName: sql<string>`coalesce(${actors.displayName}, ${users.email})`,
      field: attendanceAuditLogs.field,
      before: attendanceAuditLogs.before,
      after: attendanceAuditLogs.after,
      createdAt: attendanceAuditLogs.createdAt,
    })
    .from(attendanceAuditLogs)
    .innerJoin(players, eq(players.id, attendanceAuditLogs.playerId))
    .innerJoin(users, eq(users.id, attendanceAuditLogs.actorId))
    .leftJoin(actors, eq(actors.userId, attendanceAuditLogs.actorId))
    .where(eq(attendanceAuditLogs.gameweekId, gameweekId))
    .orderBy(desc(attendanceAuditLogs.createdAt));
}

/** Every player with their RSVP and attendance for a gameweek (no row means no response). */
export async function listAttendance(db: DbExecutor, gameweekId: string) {
  return db
    .select({
      playerId: players.id,
      displayName: players.displayName,
      rsvp: sql<RsvpStatus>`coalesce(${attendances.rsvp}, 'NO_RESPONSE')`,
      attended: sql<boolean>`coalesce(${attendances.attended}, false)`,
    })
    .from(players)
    .leftJoin(attendances, and(eq(attendances.playerId, players.id), eq(attendances.gameweekId, gameweekId)))
    .orderBy(asc(players.displayName));
}

/** The signed-in player's own RSVP for a gameweek. */
export async function getOwnRsvp(db: DbExecutor, userId: string, gameweekId: string) {
  const [row] = await db
    .select({ rsvp: attendances.rsvp })
    .from(attendances)
    .innerJoin(players, eq(players.id, attendances.playerId))
    .where(and(eq(players.userId, userId), eq(attendances.gameweekId, gameweekId)));
  return row?.rsvp ?? "NO_RESPONSE";
}

/**
 * The gameweek whose RSVP the signed-in player must answer before using the app (match day,
 * before RSVPs close; see rsvpGateGameweek), with their current answer, or null. Users
 * without a player profile are never gated.
 */
export async function getRsvpGate(db: DbExecutor, playerId: string | null, now = new Date()) {
  if (!playerId) return null;
  const day = 24 * 60 * 60 * 1000;
  const nearby = await db
    .select({ id: gameweeks.id, number: gameweeks.number, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(gt(gameweeks.kickoffAt, now), lt(gameweeks.kickoffAt, new Date(now.getTime() + day))));
  if (nearby.length === 0) return null;
  const answers = await db
    .select({ gameweekId: attendances.gameweekId, rsvp: attendances.rsvp })
    .from(attendances)
    .where(and(eq(attendances.playerId, playerId), inArray(attendances.gameweekId, nearby.map((g) => g.id))));
  const answered = new Set(answers.filter((a) => a.rsvp !== "NO_RESPONSE").map((a) => a.gameweekId));
  return rsvpGateGameweek(nearby, (id) => answered.has(id), now);
}
