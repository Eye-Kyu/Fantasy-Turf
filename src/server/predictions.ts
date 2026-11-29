/**
 * Score predictions: anyone signed in predicts each match's score until kick-off; exact
 * scores and right results earn points in a season table of their own. Others'
 * predictions stay hidden until kick-off. Nothing here touches fantasy, ratings or bets.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { gameDayTeams, gameweeks, matchEvents, matchPredictions, matches, players } from "@/db/schema";
import { PREDICTION } from "@/lib/constants";
import { predictionPoints, predictionsOpen, type Score } from "@/lib/predictions";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";

/**
 * Saves (or changes) the actor's prediction for a match.
 *
 * @throws SocialError("prediction-closed") from kick-off on.
 */
export async function savePrediction(db: DbExecutor, actor: Actor, input: { matchId: string; side1: number; side2: number }, now = new Date()): Promise<void> {
  const [match] = await db
    .select({ kickoffAt: gameweeks.kickoffAt })
    .from(matches)
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .where(eq(matches.id, input.matchId));
  if (!match) throw new NotFoundError("Match");
  if (!predictionsOpen(match.kickoffAt, now)) throw new SocialError("prediction-closed", "Predictions closed at kick-off");
  const goals = { side1Goals: clamp(input.side1), side2Goals: clamp(input.side2) };
  await db
    .insert(matchPredictions)
    .values({ matchId: input.matchId, userId: actor.userId, ...goals, updatedAt: now })
    .onConflictDoUpdate({ target: [matchPredictions.matchId, matchPredictions.userId], set: { ...goals, updatedAt: now } });
}

const clamp = (goals: number) => Math.max(0, Math.min(PREDICTION.MAX_GOALS, Math.trunc(goals)));

/** Each match's teams by side and its score so far (voided goals left out). */
export async function matchScores(db: DbExecutor, matchIds: readonly string[]) {
  const result = new Map<string, { names: [string, string]; score: Score }>();
  if (matchIds.length === 0) return result;
  const teams = await db
    .select({ id: gameDayTeams.id, matchId: gameDayTeams.matchId, name: gameDayTeams.name, side: gameDayTeams.side })
    .from(gameDayTeams)
    .where(inArray(gameDayTeams.matchId, [...matchIds]));
  const goals = await db
    .select({ teamId: matchEvents.gameDayTeamId, goals: sql<number>`count(*)::int` })
    .from(matchEvents)
    .where(and(inArray(matchEvents.matchId, [...matchIds]), eq(matchEvents.type, "GOAL"), isNull(matchEvents.voidedAt)))
    .groupBy(matchEvents.gameDayTeamId);
  const byTeam = new Map(goals.map((g) => [g.teamId, g.goals]));
  for (const matchId of matchIds) {
    const side = (n: number) => teams.find((t) => t.matchId === matchId && t.side === n);
    result.set(matchId, {
      names: [side(1)?.name ?? "Team A", side(2)?.name ?? "Team B"],
      score: { side1: byTeam.get(side(1)?.id ?? "") ?? 0, side2: byTeam.get(side(2)?.id ?? "") ?? 0 },
    });
  }
  return result;
}

export interface MatchPredictionView {
  matchId: string;
  number: number;
  names: [string, string];
  /** The real score so far, once the match has kicked off. */
  score: Score | null;
  reconciled: boolean;
  mine: (Score & { points: number | null }) | null;
  /** Everyone's predictions, revealed at kick-off; points once reconciled. */
  everyone: { userId: string; playerId: string | null; name: string; prediction: Score; points: number | null }[];
}

/** The gameweek's matches with the viewer's predictions, and everyone's once it has kicked off. */
export async function getGameweekPredictions(db: DbExecutor, gameweekId: string, viewer: Actor, now = new Date()) {
  const [gameweek] = await db.select({ kickoffAt: gameweeks.kickoffAt }).from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  const open = predictionsOpen(gameweek.kickoffAt, now);
  const matchRows = await db
    .select({ id: matches.id, number: matches.number, reconciledAt: matches.reconciledAt })
    .from(matches)
    .where(eq(matches.gameweekId, gameweekId))
    .orderBy(asc(matches.number));
  const ids = matchRows.map((m) => m.id);
  const scores = await matchScores(db, ids);
  const rows = ids.length === 0 ? [] : await db
    .select({ matchId: matchPredictions.matchId, userId: matchPredictions.userId, side1: matchPredictions.side1Goals, side2: matchPredictions.side2Goals, playerId: players.id, name: players.displayName })
    .from(matchPredictions)
    .leftJoin(players, eq(players.userId, matchPredictions.userId))
    .where(inArray(matchPredictions.matchId, ids))
    .orderBy(asc(players.displayName));

  const matchesView: MatchPredictionView[] = matchRows.map((m) => {
    const { names, score } = scores.get(m.id)!;
    const points = (p: Score) => (m.reconciledAt ? predictionPoints(p, score) : null);
    const forMatch = rows.filter((r) => r.matchId === m.id);
    const own = forMatch.find((r) => r.userId === viewer.userId);
    return {
      matchId: m.id, number: m.number, names, score: open ? null : score, reconciled: m.reconciledAt !== null,
      mine: own ? { side1: own.side1, side2: own.side2, points: points(own) } : null,
      everyone: open ? [] : forMatch.map((r) => ({
        userId: r.userId, playerId: r.playerId, name: r.name ?? "Someone",
        prediction: { side1: r.side1, side2: r.side2 }, points: points(r),
      })),
    };
  });
  return { open, kickoffAt: gameweek.kickoffAt, matches: matchesView };
}

export interface PredictionStanding {
  userId: string;
  playerId: string | null;
  name: string;
  points: number;
  exact: number;
  results: number;
  predicted: number;
}

/** The season's predictions table: points over reconciled matches, most first (then most exact scores). */
export async function getPredictionTable(db: DbExecutor, seasonId: string): Promise<PredictionStanding[]> {
  const rows = await db
    .select({ matchId: matchPredictions.matchId, userId: matchPredictions.userId, side1: matchPredictions.side1Goals, side2: matchPredictions.side2Goals, playerId: players.id, name: players.displayName })
    .from(matchPredictions)
    .innerJoin(matches, eq(matches.id, matchPredictions.matchId))
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .leftJoin(players, eq(players.userId, matchPredictions.userId))
    .where(and(eq(gameweeks.seasonId, seasonId), sql`${matches.reconciledAt} is not null`));
  const scores = await matchScores(db, [...new Set(rows.map((r) => r.matchId))]);
  const table = new Map<string, PredictionStanding>();
  for (const row of rows) {
    const entry = table.get(row.userId) ?? { userId: row.userId, playerId: row.playerId, name: row.name ?? "Someone", points: 0, exact: 0, results: 0, predicted: 0 };
    const points = predictionPoints({ side1: row.side1, side2: row.side2 }, scores.get(row.matchId)!.score);
    entry.points += points;
    entry.predicted += 1;
    if (points === PREDICTION.EXACT) entry.exact += 1;
    else if (points === PREDICTION.RESULT) entry.results += 1;
    table.set(row.userId, entry);
  }
  return [...table.values()].sort((a, b) => b.points - a.points || b.exact - a.exact || a.name.localeCompare(b.name));
}

/** Who predicted each match's exact score (for the feed's results), by match. */
export async function exactPredictors(db: DbExecutor, matchIds: readonly string[]): Promise<Map<string, { playerId: string; name: string }[]>> {
  const result = new Map<string, { playerId: string; name: string }[]>();
  if (matchIds.length === 0) return result;
  const scores = await matchScores(db, matchIds);
  const rows = await db
    .select({ matchId: matchPredictions.matchId, side1: matchPredictions.side1Goals, side2: matchPredictions.side2Goals, playerId: players.id, name: players.displayName })
    .from(matchPredictions)
    .innerJoin(players, eq(players.userId, matchPredictions.userId))
    .where(inArray(matchPredictions.matchId, [...matchIds]))
    .orderBy(asc(players.displayName));
  for (const row of rows) {
    const actual = scores.get(row.matchId)!.score;
    if (row.side1 === actual.side1 && row.side2 === actual.side2) {
      result.set(row.matchId, [...(result.get(row.matchId) ?? []), { playerId: row.playerId, name: row.name }]);
    }
  }
  return result;
}
