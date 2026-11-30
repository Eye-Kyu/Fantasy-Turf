/**
 * The gameweek in review: results, top performers, the player of the week vote and the
 * best fantasy squad, gathered for the recap card and the WhatsApp summary. Computed on
 * demand from the same sources as the points pages, so it is provisional until the
 * gameweek locks.
 */
import { asc, eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fantasySquads, gameweeks, matches, playerOfWeekVotes, players, users } from "@/db/schema";
import { leaders } from "@/lib/awards";
import { tallyScore } from "@/lib/match-events";
import type { GameweekRecap, RecapLeader } from "@/lib/share";
import { votePhase, voteWinners } from "@/lib/social";
import { NotFoundError } from "./errors";
import { getSquadScores } from "./fantasy-points";
import { getGameweekPoints } from "./points";
import { getMatchView } from "./scoring";

/** Everyone tied for the top of `items` by `value`, by name; null if nobody scored. */
function top<T extends { displayName: string }>(items: readonly T[], value: (item: T) => number): RecapLeader | null {
  const result = leaders(items, value);
  return result ? { names: result.items.map((i) => i.displayName).sort(), value: result.value } : null;
}

/**
 * Best fantasy squad(s) of the gameweek. Only once the gameweek is locked: before that
 * lineup scores are still moving.
 */
async function bestFantasySquads(db: DbExecutor, seasonId: string, gameweekId: string): Promise<RecapLeader | null> {
  const squads = await db
    .select({ id: fantasySquads.id, email: users.email, name: players.displayName })
    .from(fantasySquads)
    .innerJoin(users, eq(users.id, fantasySquads.userId))
    .leftJoin(players, eq(players.userId, users.id))
    .where(eq(fantasySquads.seasonId, seasonId));
  const scored = [];
  for (const squad of squads) {
    const score = (await getSquadScores(db, squad.id)).find((s) => s.gameweekId === gameweekId);
    if (score) scored.push({ displayName: squad.name ?? squad.email, total: score.total });
  }
  return top(scored, (s) => s.total);
}

/** The recap for a gameweek. Throws NotFoundError for an unknown gameweek. */
export async function getGameweekRecap(db: DbExecutor, gameweekId: string, now = new Date()): Promise<GameweekRecap> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  const final = gameweek.lockedAt !== null;

  const matchIds = await db.select({ id: matches.id }).from(matches).where(eq(matches.gameweekId, gameweekId)).orderBy(asc(matches.number));
  const results = [];
  for (const { id } of matchIds) {
    const { match, teams, events } = await getMatchView(db, id);
    const score = tallyScore(events, teams.map((t) => t.id));
    results.push({ matchNumber: match.number, matchId: id, teams: teams.map((t) => ({ name: t.name, goals: score[t.id] ?? 0 })) });
  }

  const { rows } = await getGameweekPoints(db, gameweekId);
  const votes = votePhase(gameweek.kickoffAt, now) === "closed"
    ? voteWinners(await db.select({ playerId: playerOfWeekVotes.playerId }).from(playerOfWeekVotes).where(eq(playerOfWeekVotes.gameweekId, gameweekId)))
    : null;
  const nameOf = new Map(rows.map((r) => [r.playerId, r.displayName]));

  return {
    gameweekNumber: gameweek.number,
    final,
    results,
    topScorers: top(rows, (r) => r.goals),
    topAssisters: top(rows, (r) => r.assists),
    topPoints: top(rows, (r) => r.total),
    playerOfWeek: votes ? { names: votes.playerIds.map((id) => nameOf.get(id) ?? "?").sort(), value: votes.votes } : null,
    bestFantasy: final ? await bestFantasySquads(db, gameweek.seasonId, gameweekId) : null,
    finePoints: rows.reduce((sum, r) => sum + r.finePoints + r.dropoutPoints + r.noRsvpPoints, 0),
  };
}
