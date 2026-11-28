/**
 * Manual season point adjustments: an organizer adds or takes away leaderboard points
 * for one or more players with a reason (e.g. a starting bonus, or a penalty that is not
 * a gameweek fine). They count only toward season totals (getSeasonTotals), never toward
 * a gameweek, so fantasy points, ratings and bets are unaffected. Voided, never deleted.
 */
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import { players, pointAdjustments, seasons, users } from "@/db/schema";
import { type Actor, assertCan } from "./actor";
import { NotFoundError } from "./errors";

/**
 * Gives every listed player the same adjustment, in one go. Unknown players or season
 * throw NotFoundError and nothing is written.
 *
 * @returns how many players were adjusted.
 */
export async function adjustSeasonPoints(
  db: DbExecutor,
  actor: Actor,
  input: { seasonId: string; playerIds: string[]; points: number; reason: string },
): Promise<number> {
  assertCan(actor, "adjustPoints");
  const [season] = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, input.seasonId));
  if (!season) throw new NotFoundError("Season");
  const playerIds = [...new Set(input.playerIds)];
  const found = await db.select({ id: players.id }).from(players).where(inArray(players.id, playerIds));
  if (found.length !== playerIds.length || playerIds.length === 0) throw new NotFoundError("Player");

  await db.insert(pointAdjustments).values(
    playerIds.map((playerId) => ({ playerId, seasonId: season.id, points: input.points, reason: input.reason, issuedById: actor.userId })),
  );
  return playerIds.length;
}

/** Voids an adjustment given by mistake. Voiding twice is harmless. */
export async function voidAdjustment(db: DbExecutor, actor: Actor, adjustmentId: string, now = new Date()): Promise<void> {
  assertCan(actor, "adjustPoints");
  const updated = await db
    .update(pointAdjustments)
    .set({ voidedAt: now, voidedById: actor.userId })
    .where(and(eq(pointAdjustments.id, adjustmentId), isNull(pointAdjustments.voidedAt)))
    .returning({ id: pointAdjustments.id });
  if (updated.length === 0) {
    const [exists] = await db.select({ id: pointAdjustments.id }).from(pointAdjustments).where(eq(pointAdjustments.id, adjustmentId));
    if (!exists) throw new NotFoundError("Adjustment");
  }
}

/** Live (not voided) adjustment totals per player for a season. */
export async function seasonAdjustmentTotals(db: DbExecutor, seasonId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({ playerId: pointAdjustments.playerId, points: pointAdjustments.points })
    .from(pointAdjustments)
    .where(and(eq(pointAdjustments.seasonId, seasonId), isNull(pointAdjustments.voidedAt)));
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.playerId, (totals.get(row.playerId) ?? 0) + row.points);
  return totals;
}

const issuer = alias(users, "issuer");
const issuerPlayer = alias(players, "issuer_player");

/** A season's adjustments with names for display, newest first (voided ones included). */
export async function listAdjustments(db: DbExecutor, seasonId: string) {
  return db
    .select({
      id: pointAdjustments.id,
      playerId: pointAdjustments.playerId,
      playerName: players.displayName,
      points: pointAdjustments.points,
      reason: pointAdjustments.reason,
      issuedBy: issuerPlayer.displayName,
      createdAt: pointAdjustments.createdAt,
      voidedAt: pointAdjustments.voidedAt,
    })
    .from(pointAdjustments)
    .innerJoin(players, eq(players.id, pointAdjustments.playerId))
    .innerJoin(issuer, eq(issuer.id, pointAdjustments.issuedById))
    .leftJoin(issuerPlayer, eq(issuerPlayer.userId, issuer.id))
    .where(eq(pointAdjustments.seasonId, seasonId))
    .orderBy(desc(pointAdjustments.createdAt), players.displayName);
}
