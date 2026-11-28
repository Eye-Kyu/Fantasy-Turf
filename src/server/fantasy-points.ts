/**
 * Fantasy points, computed on demand from frozen lineups and the real gameweek points.
 * Only gameweeks that have locked count toward the standings, so numbers never move
 * once published; the latest unlocked gameweek is shown separately as provisional.
 */
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fantasyChips, fantasyLineupPlayers, fantasyLineups, fantasySquads, gameweeks, players, users } from "@/db/schema";
import type { Chip } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { fitLineup, scoreLineup, type LineupMember, type LineupPlayerScore, type PlayerForm } from "@/lib/fantasy";
import { freezeLineups } from "./fantasy";
import { getGameweekPoints } from "./points";

async function formsFor(db: DbExecutor, gameweekId: string): Promise<Map<string, PlayerForm>> {
  const { rows } = await getGameweekPoints(db, gameweekId);
  return new Map(rows.map((r) => [r.playerId, { total: r.total, finePoints: r.finePoints + r.dropoutPoints, played: r.matchesPlayed > 0 }]));
}

/** A stored lineup, fitted to its gameweek's format so scoring never depends on a freeze having run. */
async function lineupMembers(db: DbExecutor, lineupId: string, playersPerSide: number): Promise<LineupMember[]> {
  const members = await db
    .select({
      playerId: fantasyLineupPlayers.playerId,
      slot: fantasyLineupPlayers.slot,
      benchOrder: fantasyLineupPlayers.benchOrder,
      isCaptain: fantasyLineupPlayers.isCaptain,
    })
    .from(fantasyLineupPlayers)
    .where(eq(fantasyLineupPlayers.lineupId, lineupId));
  return fitLineup(members, playersPerSide);
}

/** A squad's lineups with each gameweek's format and the chip played, oldest first. */
function lineupsOf(db: DbExecutor, squadId: string) {
  return db
    .select({
      id: fantasyLineups.id,
      gameweekId: gameweeks.id,
      number: gameweeks.number,
      kickoffAt: gameweeks.kickoffAt,
      lockedAt: gameweeks.lockedAt,
      playersPerSide: gameweeks.playersPerSide,
      chip: fantasyChips.chip,
    })
    .from(fantasyLineups)
    .innerJoin(gameweeks, eq(gameweeks.id, fantasyLineups.gameweekId))
    .leftJoin(fantasyChips, and(eq(fantasyChips.squadId, fantasyLineups.squadId), eq(fantasyChips.gameweekId, fantasyLineups.gameweekId)))
    .where(eq(fantasyLineups.squadId, squadId))
    .orderBy(asc(gameweeks.kickoffAt));
}

export interface SquadGameweekScore {
  gameweekId: string;
  gameweekName: string;
  kickoffAt: Date;
  final: boolean;
  /** The chip played that gameweek, if any. */
  chip: Chip | null;
  total: number;
  players: (LineupPlayerScore & { displayName: string })[];
}

/** One squad's score for each gameweek it has a lineup for, oldest first. */
export async function getSquadScores(db: DbExecutor, squadId: string): Promise<SquadGameweekScore[]> {
  const lineups = await lineupsOf(db, squadId);
  const names = new Map((await db.select({ id: players.id, name: players.displayName }).from(players)).map((p) => [p.id, p.name]));

  const scores: SquadGameweekScore[] = [];
  for (const lineup of lineups) {
    const scored = scoreLineup(await lineupMembers(db, lineup.id, lineup.playersPerSide), await formsFor(db, lineup.gameweekId), lineup.chip);
    scores.push({
      gameweekId: lineup.gameweekId,
      gameweekName: `Gameweek ${lineup.number}`,
      kickoffAt: lineup.kickoffAt,
      final: lineup.lockedAt !== null,
      chip: lineup.chip,
      total: scored.total,
      players: scored.players.map((p) => ({ ...p, displayName: names.get(p.playerId) ?? "?" })),
    });
  }
  return scores;
}

export interface RevealedSquad {
  squadId: string;
  userId: string;
  manager: string;
  /** Only gameweeks whose lineup deadline has passed, oldest first. */
  scores: SquadGameweekScore[];
}

/**
 * Another manager's squad as anyone may see it: the lineups of gameweeks whose deadline
 * (the team lock) has passed, never the one still open, so nobody can copy picks before
 * the deadline. Lineups that were never saved are frozen first so they show up.
 * Returns null for an unknown squad.
 */
export async function getRevealedSquad(db: DbExecutor, squadId: string, now = new Date()): Promise<RevealedSquad | null> {
  const [squad] = await db
    .select({ id: fantasySquads.id, userId: fantasySquads.userId, seasonId: fantasySquads.seasonId, email: users.email, displayName: players.displayName })
    .from(fantasySquads)
    .innerJoin(users, eq(users.id, fantasySquads.userId))
    .leftJoin(players, eq(players.userId, users.id))
    .where(eq(fantasySquads.id, squadId));
  if (!squad) return null;

  const seasonGameweeks = await db.select({ id: gameweeks.id, kickoffAt: gameweeks.kickoffAt }).from(gameweeks).where(eq(gameweeks.seasonId, squad.seasonId));
  for (const gameweek of seasonGameweeks) {
    if (areTeamsLocked(gameweek.kickoffAt, now)) await freezeLineups(db, gameweek.id);
  }
  const scores = (await getSquadScores(db, squadId)).filter((s) => areTeamsLocked(s.kickoffAt, now));
  return { squadId: squad.id, userId: squad.userId, manager: squad.displayName ?? squad.email, scores };
}

export interface FantasyStanding {
  squadId: string;
  userId: string;
  manager: string;
  total: number;
  lastGameweek: number | null;
  /** The chip played in the last locked gameweek, if any. */
  lastChip: Chip | null;
  /** Position before the last locked gameweek counted (1 is top), or null when there was none before it. */
  previousRank: number | null;
}

/** Season standings over locked gameweeks, best first. Managers are named by their player profile or email. */
export async function getFantasyLeaderboard(db: DbExecutor, seasonId: string): Promise<FantasyStanding[]> {
  const locked = await db
    .select({ id: gameweeks.id })
    .from(gameweeks)
    .where(and(eq(gameweeks.seasonId, seasonId), isNotNull(gameweeks.lockedAt)))
    .orderBy(asc(gameweeks.kickoffAt));
  for (const gameweek of locked) await freezeLineups(db, gameweek.id);

  const squads = await db
    .select({ id: fantasySquads.id, userId: fantasySquads.userId, email: users.email, displayName: players.displayName })
    .from(fantasySquads)
    .innerJoin(users, eq(users.id, fantasySquads.userId))
    .leftJoin(players, eq(players.userId, users.id))
    .where(eq(fantasySquads.seasonId, seasonId));

  const lockedIds = new Set(locked.map((g) => g.id));
  const lastId = locked.at(-1)?.id;
  const formCache = new Map<string, Map<string, PlayerForm>>();
  for (const gameweek of locked) formCache.set(gameweek.id, await formsFor(db, gameweek.id));

  const standings: FantasyStanding[] = [];
  for (const squad of squads) {
    const lineups = await lineupsOf(db, squad.id);
    let total = 0;
    let lastGameweek: number | null = null;
    let lastChip: Chip | null = null;
    for (const lineup of lineups) {
      if (!lockedIds.has(lineup.gameweekId)) continue;
      const points = scoreLineup(await lineupMembers(db, lineup.id, lineup.playersPerSide), formCache.get(lineup.gameweekId)!, lineup.chip).total;
      total += points;
      if (lineup.gameweekId === lastId) [lastGameweek, lastChip] = [points, lineup.chip];
    }
    standings.push({ squadId: squad.id, userId: squad.userId, manager: squad.displayName ?? squad.email, total, lastGameweek, lastChip, previousRank: null });
  }
  // Where everyone stood before the last gameweek counted, for the up and down arrows.
  if (locked.length > 1) {
    const before = [...standings].sort((a, b) => b.total - (b.lastGameweek ?? 0) - (a.total - (a.lastGameweek ?? 0)) || a.manager.localeCompare(b.manager));
    before.forEach((s, i) => { s.previousRank = i + 1; });
  }
  return standings.sort((a, b) => b.total - a.total || a.manager.localeCompare(b.manager));
}
