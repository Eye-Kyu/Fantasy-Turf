/**
 * Form and the transfer market's movers: recent points per player and how prices moved at
 * the last lock. Read-only views over points and rating history, for picking transfers.
 */
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { gameweeks, playerRatings, players } from "@/db/schema";
import { priceFromRating } from "@/lib/rating";
import { getGameweekPoints } from "./points";

/** How many recent gameweeks a form line shows. */
export const FORM_LENGTH = 5;

/** The season's locked gameweeks, newest first, up to `limit`. */
async function lockedGameweeks(db: DbExecutor, seasonId: string, limit: number) {
  return db
    .select({ id: gameweeks.id, number: gameweeks.number, lockedAt: gameweeks.lockedAt })
    .from(gameweeks)
    .where(and(eq(gameweeks.seasonId, seasonId), isNotNull(gameweeks.lockedAt)))
    .orderBy(desc(gameweeks.number))
    .limit(limit);
}

/**
 * Each player's points in the last FORM_LENGTH locked gameweeks, oldest first; a gameweek
 * they had no part in counts as 0. Players with no points at all are left out.
 */
export async function getRecentForm(db: DbExecutor, seasonId: string): Promise<{ gameweeks: number[]; form: Map<string, number[]> }> {
  const recent = (await lockedGameweeks(db, seasonId, FORM_LENGTH)).reverse();
  const form = new Map<string, number[]>();
  for (const [i, gameweek] of recent.entries()) {
    for (const row of (await getGameweekPoints(db, gameweek.id)).rows) {
      const line = form.get(row.playerId) ?? Array<number>(recent.length).fill(0);
      line[i] = row.total;
      form.set(row.playerId, line);
    }
  }
  return { gameweeks: recent.map((g) => g.number), form };
}

export interface PriceMove {
  playerId: string;
  displayName: string;
  before: number;
  after: number;
}

/**
 * How prices moved when the latest gameweek locked: the biggest risers and fallers, from
 * the rating history (price follows rating, see priceFromRating). Unchanged prices are left out.
 */
export async function getPriceMoves(db: DbExecutor, seasonId: string, limit = 3): Promise<{ gameweekNumber: number | null; lockedAt: Date | null; risers: PriceMove[]; fallers: PriceMove[] }> {
  const [latest] = await lockedGameweeks(db, seasonId, 1);
  if (!latest) return { gameweekNumber: null, lockedAt: null, risers: [], fallers: [] };
  const rows = await db
    .select({ playerId: playerRatings.playerId, displayName: players.displayName, ratingBefore: playerRatings.ratingBefore, rating: playerRatings.rating })
    .from(playerRatings)
    .innerJoin(players, eq(players.id, playerRatings.playerId))
    .where(eq(playerRatings.gameweekId, latest.id))
    .orderBy(asc(players.displayName));
  const moves = rows
    .filter((r) => r.ratingBefore !== null)
    .map((r) => ({ playerId: r.playerId, displayName: r.displayName, before: priceFromRating(r.ratingBefore!), after: priceFromRating(r.rating) }))
    .filter((m) => m.before !== m.after);
  return {
    gameweekNumber: latest.number,
    lockedAt: latest.lockedAt,
    risers: moves.filter((m) => m.after > m.before).sort((a, b) => b.after - b.before - (a.after - a.before)).slice(0, limit),
    fallers: moves.filter((m) => m.after < m.before).sort((a, b) => a.after - a.before - (b.after - b.before)).slice(0, limit),
  };
}
