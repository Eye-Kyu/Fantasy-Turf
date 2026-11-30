/**
 * Fantasy points, computed on demand from frozen lineups and the real gameweek points.
 * Only gameweeks that have locked count toward the standings, so numbers never move
 * once published; the latest unlocked gameweek is shown separately as provisional.
 */
import { and, asc, desc, eq, inArray, isNotNull, lte } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fantasyChips, fantasyLineupPlayers, fantasyLineups, fantasySquads, gameweeks, players, seasons, users } from "@/db/schema";
import type { Chip, Kit, KitPattern } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { fitLineup, scoreLineup, type LineupMember, type LineupPlayerScore, type PlayerForm } from "@/lib/fantasy";
import { freezeLineups } from "./fantasy";
import { getGameweekPoints, getSeasonTotals } from "./points";

async function formsFor(db: DbExecutor, gameweekId: string): Promise<Map<string, PlayerForm>> {
  const { rows } = await getGameweekPoints(db, gameweekId);
  return new Map(rows.map((r) => [r.playerId, { total: r.total, finePoints: r.finePoints + r.dropoutPoints + r.noRsvpPoints, played: r.matchesPlayed > 0 }]));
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
  gameweekNumber: number;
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
      gameweekNumber: lineup.number,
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

export interface GameweekFantasyStats {
  /** Squads with a lineup that gameweek. */
  squads: number;
  /** Mean fantasy score, rounded; null without lineups. */
  average: number | null;
  highest: { squadId: string; points: number } | null;
}

/** Every squad's fantasy score for one gameweek, for the Points tab's average and highest. */
export async function getGameweekFantasyStats(db: DbExecutor, gameweekId: string): Promise<GameweekFantasyStats> {
  const lineups = await db
    .select({ id: fantasyLineups.id, squadId: fantasyLineups.squadId, playersPerSide: gameweeks.playersPerSide, chip: fantasyChips.chip })
    .from(fantasyLineups)
    .innerJoin(gameweeks, eq(gameweeks.id, fantasyLineups.gameweekId))
    .leftJoin(fantasyChips, and(eq(fantasyChips.squadId, fantasyLineups.squadId), eq(fantasyChips.gameweekId, fantasyLineups.gameweekId)))
    .where(eq(fantasyLineups.gameweekId, gameweekId));
  if (lineups.length === 0) return { squads: 0, average: null, highest: null };
  const forms = await formsFor(db, gameweekId);
  let sum = 0;
  let highest: { squadId: string; points: number } | null = null;
  for (const lineup of lineups) {
    const points = scoreLineup(await lineupMembers(db, lineup.id, lineup.playersPerSide), forms, lineup.chip).total;
    sum += points;
    if (!highest || points > highest.points) highest = { squadId: lineup.squadId, points };
  }
  return { squads: lineups.length, average: Math.round(sum / lineups.length), highest };
}

/** The columns that name and dress a squad, for selects joined to fantasy_squads. */
const squadIdentityColumns = {
  squadName: fantasySquads.name, kitPattern: fantasySquads.kitPattern, kitPrimary: fantasySquads.kitPrimary, kitSecondary: fantasySquads.kitSecondary,
};

function squadIdentity(row: { squadName: string; kitPattern: KitPattern; kitPrimary: string; kitSecondary: string }): { squadName: string; kit: Kit } {
  return { squadName: row.squadName, kit: { pattern: row.kitPattern, primary: row.kitPrimary, secondary: row.kitSecondary } };
}

export interface RevealedSquad {
  squadId: string;
  userId: string;
  manager: string;
  /** The squad's own name and kit, chosen by its manager. */
  squadName: string;
  kit: Kit;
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
    .select({ id: fantasySquads.id, userId: fantasySquads.userId, seasonId: fantasySquads.seasonId, email: users.email, displayName: players.displayName, ...squadIdentityColumns })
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
  return { squadId: squad.id, userId: squad.userId, manager: squad.displayName ?? squad.email, ...squadIdentity(squad), scores };
}

export interface FantasyStanding {
  squadId: string;
  userId: string;
  manager: string;
  /** The squad's own name and kit, chosen by its manager. */
  squadName: string;
  kit: Kit;
  total: number;
  lastGameweek: number | null;
  /** The chip played in the last locked gameweek, if any. */
  lastChip: Chip | null;
  /** Position before the last locked gameweek counted (1 is top), or null when there was none before it. */
  previousRank: number | null;
  /** The players who counted in the last locked gameweek (starters, subs who came on, boosted bench), best first. */
  lastPlayers: StandingPlayer[];
}

export interface StandingPlayer {
  playerId: string;
  name: string;
  /** Fantasy points this player gave the squad that gameweek. */
  points: number;
  captain: boolean;
  role: LineupPlayerScore["role"];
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
    .select({ id: fantasySquads.id, userId: fantasySquads.userId, email: users.email, displayName: players.displayName, ...squadIdentityColumns })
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
    let lastScores: LineupPlayerScore[] = [];
    for (const lineup of lineups) {
      if (!lockedIds.has(lineup.gameweekId)) continue;
      const scored = scoreLineup(await lineupMembers(db, lineup.id, lineup.playersPerSide), formCache.get(lineup.gameweekId)!, lineup.chip);
      total += scored.total;
      if (lineup.gameweekId === lastId) [lastGameweek, lastChip, lastScores] = [scored.total, lineup.chip, scored.players];
    }
    const counted = lastScores
      .filter((p) => p.role !== "unused")
      .map((p) => ({ playerId: p.playerId, name: "", points: p.points, captain: p.captain, role: p.role }));
    standings.push({ squadId: squad.id, userId: squad.userId, manager: squad.displayName ?? squad.email, ...squadIdentity(squad), total, lastGameweek, lastChip, previousRank: null, lastPlayers: counted });
  }
  // Name the players in one query rather than one per squad.
  const ids = [...new Set(standings.flatMap((s) => s.lastPlayers.map((p) => p.playerId)))];
  if (ids.length > 0) {
    const names = new Map(
      (await db.select({ id: players.id, name: players.displayName }).from(players).where(inArray(players.id, ids))).map((p) => [p.id, p.name]),
    );
    for (const s of standings) {
      for (const p of s.lastPlayers) p.name = names.get(p.playerId) ?? "Unknown player";
      s.lastPlayers.sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
    }
  }
  // Where everyone stood before the last gameweek counted, for the up and down arrows.
  if (locked.length > 1) {
    const before = [...standings].sort((a, b) => b.total - (b.lastGameweek ?? 0) - (a.total - (a.lastGameweek ?? 0)) || a.manager.localeCompare(b.manager));
    before.forEach((s, i) => { s.previousRank = i + 1; });
  }
  return standings.sort((a, b) => b.total - a.total || a.manager.localeCompare(b.manager));
}

export interface MyPointsSummary {
  gameweekId: string;
  gameweekNumber: number;
  /** True while the gameweek has kicked off but is not locked. */
  live: boolean;
  /** The squad's fantasy points that gameweek (null without a squad or lineup). */
  fantasyGameweek: number | null;
  /** Fantasy points over the season's locked gameweeks (null without a squad). */
  fantasySeason: number | null;
  /** The player's own matchday points that gameweek and over the season (null without a profile). */
  matchdayGameweek: number | null;
  matchdaySeason: number | null;
}

/**
 * The numbers the points strip under the masthead shows: the signed-in manager's fantasy
 * points and their own matchday points, for the latest gameweek that has kicked off and the
 * season. Null when the season has no gameweek under way or played yet.
 */
export async function getMyPointsSummary(db: DbExecutor, userId: string, playerId: string | null, now = new Date()): Promise<MyPointsSummary | null> {
  const [season] = await db.select({ id: seasons.id }).from(seasons).orderBy(desc(seasons.startsOn)).limit(1);
  if (!season) return null;
  const [gameweek] = await db
    .select({ id: gameweeks.id, number: gameweeks.number, lockedAt: gameweeks.lockedAt })
    .from(gameweeks)
    .where(and(eq(gameweeks.seasonId, season.id), lte(gameweeks.kickoffAt, now)))
    .orderBy(desc(gameweeks.kickoffAt))
    .limit(1);
  if (!gameweek) return null;

  const [squad] = await db.select({ id: fantasySquads.id }).from(fantasySquads).where(and(eq(fantasySquads.userId, userId), eq(fantasySquads.seasonId, season.id)));
  const scores = squad ? await getSquadScores(db, squad.id) : [];
  const own = (rows: { playerId: string; total: number }[]) => (playerId ? (rows.find((r) => r.playerId === playerId)?.total ?? 0) : null);
  const seasonRows = playerId ? await getSeasonTotals(db, season.id) : [];
  return {
    gameweekId: gameweek.id,
    gameweekNumber: gameweek.number,
    live: gameweek.lockedAt === null,
    fantasyGameweek: scores.find((s) => s.gameweekId === gameweek.id)?.total ?? null,
    fantasySeason: squad ? scores.filter((s) => s.final).reduce((sum, s) => sum + s.total, 0) : null,
    matchdayGameweek: own((await getGameweekPoints(db, gameweek.id, now)).rows),
    matchdaySeason: own(seasonRows),
  };
}
