/**
 * Manual fines and the violation catalog. A fine is a deduction in points issued by an
 * organizer; it is voided, never deleted, and the points are copied from the catalog at
 * issue time so editing the catalog never rewrites past scores.
 */
import { refreshAfterCorrection } from "./corrections";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import { attendances, fineAppeals, fines, gameweeks, matches, players, users, violationTypes } from "@/db/schema";
import { LATE_ARRIVAL_VIOLATION } from "@/lib/constants";
import type { FineView } from "@/lib/match-events";
import { DEFAULT_VIOLATIONS } from "@/lib/violations";
import { type Actor, assertCan } from "./actor";
import { isUniqueViolation } from "./db-errors";
import { InvalidFineError, NotFoundError, ViolationExistsError } from "./errors";
import { notifyPlayers } from "./notifications";

/** Adds any default violation that is not in the catalog yet; existing ones are untouched. */
export async function seedDefaultViolations(db: DbExecutor, actor: Actor): Promise<number> {
  assertCan(actor, "manageViolations");
  const inserted = await db
    .insert(violationTypes)
    .values(DEFAULT_VIOLATIONS.map((v) => ({ name: v.name, description: v.description, defaultPoints: v.defaultPoints })))
    .onConflictDoNothing({ target: violationTypes.name })
    .returning({ id: violationTypes.id });
  return inserted.length;
}

export async function listViolations(db: DbExecutor, options: { activeOnly?: boolean } = {}) {
  const query = db.select().from(violationTypes);
  const rows = options.activeOnly ? query.where(eq(violationTypes.isActive, true)) : query;
  return rows.orderBy(asc(violationTypes.defaultPoints), asc(violationTypes.name));
}

export async function createViolation(
  db: DbExecutor,
  actor: Actor,
  input: { name: string; description?: string; defaultPoints: number },
): Promise<void> {
  assertCan(actor, "manageViolations");
  try {
    // In its own (nested) transaction so a duplicate rolls back cleanly to a savepoint.
    await db.transaction((tx) => tx.insert(violationTypes).values(input));
  } catch (error) {
    if (isUniqueViolation(error)) throw new ViolationExistsError(input.name);
    throw error;
  }
}

/** Changes the suggested deduction or retires/restores a violation. Past fines keep their points. */
export async function updateViolation(
  db: DbExecutor,
  actor: Actor,
  input: { violationTypeId: string; defaultPoints: number; isActive: boolean },
): Promise<void> {
  assertCan(actor, "manageViolations");
  const updated = await db
    .update(violationTypes)
    .set({ defaultPoints: input.defaultPoints, isActive: input.isActive })
    .where(eq(violationTypes.id, input.violationTypeId))
    .returning({ id: violationTypes.id });
  if (updated.length === 0) throw new NotFoundError("Violation");
}

/**
 * Fines a player for a violation in a gameweek. `points` overrides the catalog amount.
 *
 * @throws InvalidFineError for a retired violation, or a match from another gameweek.
 */
export async function issueFine(
  db: DbExecutor,
  actor: Actor,
  input: {
    gameweekId: string;
    playerId: string;
    violationTypeId: string;
    points?: number;
    matchId?: string;
    note?: string;
    /** From the offline scoring screen: a resent fine with the same id is ignored. */
    clientId?: string;
  },
): Promise<void> {
  assertCan(actor, "issueFines");
  if (input.clientId) {
    const [already] = await db.select({ id: fines.id }).from(fines).where(eq(fines.clientId, input.clientId));
    if (already) return;
  }

  const [violation] = await db.select().from(violationTypes).where(eq(violationTypes.id, input.violationTypeId));
  if (!violation) throw new NotFoundError("Violation");
  if (!violation.isActive) throw new InvalidFineError("That violation is no longer in use");

  const [gameweek] = await db.select({ id: gameweeks.id, number: gameweeks.number }).from(gameweeks).where(eq(gameweeks.id, input.gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  const [player] = await db.select({ id: players.id }).from(players).where(eq(players.id, input.playerId));
  if (!player) throw new NotFoundError("Player");

  if (input.matchId) {
    const [match] = await db
      .select({ id: matches.id })
      .from(matches)
      .where(and(eq(matches.id, input.matchId), eq(matches.gameweekId, input.gameweekId)));
    if (!match) throw new InvalidFineError("That match is not part of this gameweek");
  }

  const points = input.points ?? violation.defaultPoints;
  const inserted = await db
    .insert(fines)
    .values({
      playerId: input.playerId,
      gameweekId: input.gameweekId,
      matchId: input.matchId ?? null,
      violationTypeId: violation.id,
      points,
      note: input.note ?? null,
      clientId: input.clientId ?? null,
      issuedById: actor.userId,
    })
    // Two copies of one queued fine racing each other: the second is a no-op.
    .onConflictDoNothing({ target: fines.clientId })
    .returning({ id: fines.id });
  if (inserted.length === 0) return;
  await notifyPlayers(db, [input.playerId], {
    kind: "fined", text: `Fined ${points} point${points === 1 ? "" : "s"} in Gameweek ${gameweek.number}: ${violation.name}`, href: `/gameweeks/${input.gameweekId}/fines`,
  });
  await refreshAfterCorrection(db, input.gameweekId);
}

/** Voids a fine (issued by mistake, or overturned). Voiding twice is harmless. */
export async function voidFine(db: DbExecutor, actor: Actor, fineId: string, now = new Date()): Promise<void> {
  assertCan(actor, "issueFines");
  const [fine] = await db.select({ voidedAt: fines.voidedAt, gameweekId: fines.gameweekId, playerId: fines.playerId, points: fines.points }).from(fines).where(eq(fines.id, fineId));
  if (!fine) throw new NotFoundError("Fine");
  if (fine.voidedAt) return;
  await db.update(fines).set({ voidedAt: now, voidedById: actor.userId }).where(eq(fines.id, fineId));
  await notifyPlayers(db, [fine.playerId], { kind: "fine-voided", text: `A fine of ${fine.points} was voided: the points are back`, href: `/gameweeks/${fine.gameweekId}/fines` });
  await refreshAfterCorrection(db, fine.gameweekId);
}

/** Note on fines issued automatically for "Coming late"; also how they are found again to void. */
export const AUTO_LATE_NOTE = "Automatic: said they were coming late";

/**
 * Keeps the automatic Late arrival fines of a gameweek in step with attendance: everyone who
 * answered "Coming late" and is marked attended has one (issued by `actor`), and an automatic
 * one is voided again when that stops being true (unmarked, or the RSVP changed). Fines an
 * organizer issued by hand are never touched. Does nothing if the violation was retired.
 */
export async function syncLateArrivalFines(db: DbExecutor, actor: Actor, gameweekId: string): Promise<void> {
  assertCan(actor, "issueFines");
  const preset = DEFAULT_VIOLATIONS.find((v) => v.name === LATE_ARRIVAL_VIOLATION)!;
  // The catalog may not have been loaded yet; this one violation is needed regardless.
  await db.insert(violationTypes).values({ name: preset.name, description: preset.description, defaultPoints: preset.defaultPoints }).onConflictDoNothing({ target: violationTypes.name });
  const [violation] = await db.select().from(violationTypes).where(eq(violationTypes.name, LATE_ARRIVAL_VIOLATION));
  if (!violation?.isActive) return;

  const late = await db
    .select({ playerId: attendances.playerId })
    .from(attendances)
    .where(and(eq(attendances.gameweekId, gameweekId), eq(attendances.rsvp, "GOING_LATE"), eq(attendances.attended, true)));
  const auto = await db
    .select({ id: fines.id, playerId: fines.playerId })
    .from(fines)
    .where(and(eq(fines.gameweekId, gameweekId), eq(fines.violationTypeId, violation.id), eq(fines.note, AUTO_LATE_NOTE), isNull(fines.voidedAt)));

  const shouldHave = new Set(late.map((r) => r.playerId));
  const has = new Set(auto.map((r) => r.playerId));
  for (const playerId of shouldHave) {
    if (!has.has(playerId)) await issueFine(db, actor, { gameweekId, playerId, violationTypeId: violation.id, note: AUTO_LATE_NOTE });
  }
  for (const fine of auto) {
    if (!shouldHave.has(fine.playerId)) await voidFine(db, actor, fine.id);
  }
}

/**
 * A match's fines as the scoring screen shows them, oldest first, voided ones included so a
 * phone's saved copy learns about a removal. Fines issued from the fines page have no client
 * id; their own id stands in for it.
 */
export async function listMatchFines(db: DbExecutor, matchId: string): Promise<FineView[]> {
  const rows = await db
    .select({ id: fines.id, clientId: fines.clientId, playerId: fines.playerId, violation: violationTypes.name, points: fines.points, voidedAt: fines.voidedAt, createdAt: fines.createdAt })
    .from(fines)
    .innerJoin(violationTypes, eq(violationTypes.id, fines.violationTypeId))
    .where(eq(fines.matchId, matchId))
    .orderBy(asc(fines.createdAt));
  return rows.map((r) => ({
    clientId: r.clientId ?? r.id, playerId: r.playerId, violation: r.violation, points: r.points, voided: r.voidedAt !== null, occurredAt: r.createdAt.toISOString(),
  }));
}

/** Voids a fine of this match by the id the scoring screen knows it by (client id, else fine id); unknown ids are ignored. */
export async function voidMatchFine(db: DbExecutor, actor: Actor, matchId: string, clientId: string): Promise<void> {
  assertCan(actor, "issueFines");
  const [fine] = await db
    .select({ id: fines.id })
    .from(fines)
    .where(and(eq(fines.matchId, matchId), or(eq(fines.clientId, clientId), eq(fines.id, clientId))));
  if (fine) await voidFine(db, actor, fine.id);
}

const issuer = alias(users, "issuer");
const issuerPlayer = alias(players, "issuer_player");

/** Fines with the names needed to display them, newest first. */
async function listFinesWhere(db: DbExecutor, where: ReturnType<typeof eq>) {
  return db
    .select({
      id: fines.id,
      playerId: fines.playerId,
      playerName: players.displayName,
      playerUserId: players.userId,
      issuedById: fines.issuedById,
      appealId: fineAppeals.id,
      appealStatus: fineAppeals.status,
      appealReason: fineAppeals.reason,
      appealResponse: fineAppeals.response,
      gameweekId: fines.gameweekId,
      gameweekNumber: gameweeks.number,
      violation: violationTypes.name,
      points: fines.points,
      note: fines.note,
      issuedBy: issuerPlayer.displayName,
      createdAt: fines.createdAt,
      voidedAt: fines.voidedAt,
    })
    .from(fines)
    .innerJoin(players, eq(players.id, fines.playerId))
    .innerJoin(gameweeks, eq(gameweeks.id, fines.gameweekId))
    .innerJoin(violationTypes, eq(violationTypes.id, fines.violationTypeId))
    .innerJoin(issuer, eq(issuer.id, fines.issuedById))
    .leftJoin(issuerPlayer, eq(issuerPlayer.userId, issuer.id))
    .leftJoin(fineAppeals, eq(fineAppeals.fineId, fines.id))
    .where(where)
    .orderBy(desc(fines.createdAt));
}

export const listGameweekFines = (db: DbExecutor, gameweekId: string) => listFinesWhere(db, eq(fines.gameweekId, gameweekId));
export const listPlayerFines = (db: DbExecutor, playerId: string) => listFinesWhere(db, eq(fines.playerId, playerId));
