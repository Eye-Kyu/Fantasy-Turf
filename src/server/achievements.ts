/**
 * Achievements: gathers a gameweek's figures, asks src/lib/achievements.ts what they earn,
 * and stores the badges (once each). Lock-time badges are awarded inside lockGameweek and
 * re-awarded after a post-lock correction; player of the week once its vote has closed.
 * Social only: badges never change points, ratings or bets.
 */
import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { achievements, attendances, gameweeks, matchEvents, matchPredictions, matches, playerOfWeekVotes, players } from "@/db/schema";
import { ACHIEVEMENT_INFO, type AchievementKind, achievementsForGameweek, type EarnedAchievement, LOCK_KINDS, type PlayerGameweekFigures } from "@/lib/achievements";
import { SOCIAL } from "@/lib/constants";
import { voteClosesAt, voteWinners } from "@/lib/social";
import { NotFoundError } from "./errors";
import { notifyPlayers } from "./notifications";
import { matchScores } from "./predictions";

/** Live goal or assist counts per player over the given matches. */
async function eventCounts(db: DbExecutor, type: "GOAL" | "ASSIST", matchIds: string[]) {
  if (matchIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ playerId: matchEvents.playerId, n: sql<number>`count(*)::int` })
    .from(matchEvents)
    .where(and(inArray(matchEvents.matchId, matchIds), eq(matchEvents.type, type), isNull(matchEvents.voidedAt)))
    .groupBy(matchEvents.playerId);
  return new Map(rows.map((r) => [r.playerId, r.n]));
}

const matchIdsOf = async (db: DbExecutor, gameweekIds: string[]) =>
  gameweekIds.length === 0 ? [] : (await db.select({ id: matches.id }).from(matches).where(inArray(matches.gameweekId, gameweekIds))).map((m) => m.id);

/** Stores badges, skipping ones already held; returns the new ones. */
async function store(db: DbExecutor, earned: EarnedAchievement[], gameweekId: string, at: Date) {
  if (earned.length === 0) return [];
  return db
    .insert(achievements)
    .values(earned.map((e) => ({ ...e, gameweekId, earnedAt: at })))
    .onConflictDoNothing()
    .returning({ id: achievements.id, playerId: achievements.playerId, kind: achievements.kind, key: achievements.key });
}

/** Tells each player about their new badge. */
async function announce(db: DbExecutor, fresh: { id: string; playerId: string; kind: string }[]) {
  for (const badge of fresh) {
    const info = ACHIEVEMENT_INFO[badge.kind as AchievementKind];
    await notifyPlayers(db, [badge.playerId], { kind: "achievement", text: `New badge: ${info.emoji} ${info.label}. ${info.description}.`, href: `/talk/achievement/${badge.id}` });
  }
}

/**
 * Awards the badges a gameweek's lock earns. With `replace`, the gameweek's lock badges
 * are recomputed from scratch (after a correction) and only genuinely new ones announced.
 */
export async function awardGameweekAchievements(db: DbExecutor, gameweekId: string, now = new Date(), options: { replace?: boolean } = {}): Promise<number> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");

  let before = new Set<string>();
  if (options.replace) {
    const old = await db
      .delete(achievements)
      .where(and(eq(achievements.gameweekId, gameweekId), inArray(achievements.kind, [...LOCK_KINDS])))
      .returning({ playerId: achievements.playerId, kind: achievements.kind, key: achievements.key });
    before = new Set(old.map((o) => `${o.playerId}:${o.kind}:${o.key}`));
  }

  const seasonWeeks = await db
    .select({ id: gameweeks.id, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(eq(gameweeks.seasonId, gameweek.seasonId), lte(gameweeks.kickoffAt, gameweek.kickoffAt)))
    .orderBy(asc(gameweeks.kickoffAt));
  const earlier = await db.select({ id: gameweeks.id }).from(gameweeks).where(sql`${gameweeks.kickoffAt} < ${gameweek.kickoffAt}`);
  const thisMatches = await db.select({ id: matches.id, motm: matches.motmPlayerId }).from(matches).where(eq(matches.gameweekId, gameweekId));
  const thisMatchIds = thisMatches.map((m) => m.id);
  const seasonMatchIds = await matchIdsOf(db, seasonWeeks.map((w) => w.id));

  const careerBefore = await eventCounts(db, "GOAL", await matchIdsOf(db, earlier.map((w) => w.id)));
  const seasonGoals = await eventCounts(db, "GOAL", seasonMatchIds);
  const seasonAssists = await eventCounts(db, "ASSIST", seasonMatchIds);
  const goalRows = thisMatchIds.length === 0 ? [] : await db
    .select({ playerId: matchEvents.playerId, matchId: matchEvents.matchId, n: sql<number>`count(*)::int` })
    .from(matchEvents)
    .where(and(inArray(matchEvents.matchId, thisMatchIds), eq(matchEvents.type, "GOAL"), isNull(matchEvents.voidedAt)))
    .groupBy(matchEvents.playerId, matchEvents.matchId);
  const attended = await db
    .select({ playerId: attendances.playerId, gameweekId: attendances.gameweekId })
    .from(attendances)
    .where(and(inArray(attendances.gameweekId, seasonWeeks.map((w) => w.id)), eq(attendances.attended, true)));
  const playedIn = (playerId: string) => new Set(attended.filter((a) => a.playerId === playerId).map((a) => a.gameweekId));

  const involved = new Set([...attended.filter((a) => a.gameweekId === gameweekId).map((a) => a.playerId), ...goalRows.map((g) => g.playerId)]);
  const figures: PlayerGameweekFigures[] = [...involved].map((playerId) => {
    const weeks = playedIn(playerId);
    let streak = 0;
    for (const week of [...seasonWeeks].reverse()) {
      if (!weeks.has(week.id)) break;
      streak += 1;
    }
    return {
      playerId,
      goalsByMatch: Object.fromEntries(goalRows.filter((g) => g.playerId === playerId).map((g) => [g.matchId, g.n])),
      careerGoalsBefore: careerBefore.get(playerId) ?? 0,
      seasonGoals: seasonGoals.get(playerId) ?? 0,
      seasonAssists: seasonAssists.get(playerId) ?? 0,
      seasonAppearances: weeks.size,
      streak,
    };
  });

  const here = new Set(attended.filter((a) => a.gameweekId === gameweekId).map((a) => a.playerId));
  const menOfTheMatch = thisMatches.filter((m) => m.motm && here.has(m.motm)).map((m) => ({ matchId: m.id, playerId: m.motm! }));
  const perfectPredictors = await perfectPredictorsOf(db, thisMatchIds);

  const earned = achievementsForGameweek({ seasonId: gameweek.seasonId, gameweekId, players: figures, menOfTheMatch, perfectPredictors });
  const fresh = await store(db, earned, gameweekId, now);
  await announce(db, fresh.filter((f) => !before.has(`${f.playerId}:${f.kind}:${f.key}`)));
  return fresh.length;
}

/** Players whose user predicted every match of the gameweek exactly. */
async function perfectPredictorsOf(db: DbExecutor, matchIds: string[]): Promise<string[]> {
  if (matchIds.length === 0) return [];
  const scores = await matchScores(db, matchIds);
  const rows = await db
    .select({ matchId: matchPredictions.matchId, side1: matchPredictions.side1Goals, side2: matchPredictions.side2Goals, playerId: players.id })
    .from(matchPredictions)
    .innerJoin(players, eq(players.userId, matchPredictions.userId))
    .where(inArray(matchPredictions.matchId, matchIds));
  const exact = new Map<string, number>();
  for (const row of rows) {
    const actual = scores.get(row.matchId)!.score;
    if (row.side1 === actual.side1 && row.side2 === actual.side2) exact.set(row.playerId, (exact.get(row.playerId) ?? 0) + 1);
  }
  return [...exact].filter(([, n]) => n === matchIds.length).map(([playerId]) => playerId);
}

/** How far back the player of the week badges are checked (older votes were handled already). */
const POTW_LOOKBACK_DAYS = 14;

/** Awards player of the week badges for votes that have closed. Safe to run as often as you like. */
export async function awardClosedVotes(db: DbExecutor, now = new Date()): Promise<number> {
  const closes = sql`${gameweeks.kickoffAt} + make_interval(hours => ${SOCIAL.VOTE_WINDOW_HOURS})`;
  const weeks = await db
    .select({ id: gameweeks.id, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(sql`${closes} <= ${now}`, sql`${closes} > ${new Date(now.getTime() - POTW_LOOKBACK_DAYS * 86_400_000)}`));
  let awarded = 0;
  for (const week of weeks) {
    const votes = await db.select({ playerId: playerOfWeekVotes.playerId }).from(playerOfWeekVotes).where(eq(playerOfWeekVotes.gameweekId, week.id));
    const result = voteWinners(votes);
    if (!result) continue;
    const fresh = await store(db, result.playerIds.map((playerId) => ({ playerId, kind: "POTW" as const, key: week.id })), week.id, voteClosesAt(week.kickoffAt));
    await announce(db, fresh);
    awarded += fresh.length;
  }
  return awarded;
}

export interface Badge {
  id: string;
  kind: AchievementKind;
  earnedAt: Date;
}

/** A player's badges, newest first. */
export async function getPlayerAchievements(db: DbExecutor, playerId: string): Promise<Badge[]> {
  const rows = await db
    .select({ id: achievements.id, kind: achievements.kind, earnedAt: achievements.earnedAt })
    .from(achievements)
    .where(eq(achievements.playerId, playerId))
    .orderBy(desc(achievements.earnedAt));
  return rows.map((r) => ({ ...r, kind: r.kind as AchievementKind }));
}
