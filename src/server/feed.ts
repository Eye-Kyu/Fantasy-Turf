/**
 * The home feed: league news newest first, each item with its reactions and comment count.
 * Every source below loads its newest items before a moment; `mergeFeed` (src/lib/feed.ts)
 * interleaves them into pages. Read-only and computed on demand, like the points.
 */
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import {
  achievements, bets, fantasySquads, fines, gameDayTeams, gameweeks, goalOfWeekVotes, matchEvents, matches, playerOfWeekVotes, players, transfers, violationTypes,
} from "@/db/schema";
import type { AchievementKind } from "@/lib/achievements";
import { FEED, SOCIAL } from "@/lib/constants";
import type { SocialTarget } from "@/lib/domain";
import { type FeedItem, mergeFeed } from "@/lib/feed";
import { voteClosesAt, voteWinners } from "@/lib/social";
import type { Actor } from "./actor";
import { getCurrentSeason } from "./fantasy";
import { getPriceMoves } from "./form";
import { listGameweekGoals } from "./social";
import { settledDuels } from "./duels";
import { listPhotos } from "./photos";
import { exactPredictors } from "./predictions";
import { getTalkSummaries, type ReactionSummary, targetKey } from "./talk";

/** Which items a source loads: those strictly before `before`, newest `limit`, or just the one with `id`. */
interface SourceQuery {
  before?: Date;
  limit: number;
  id?: string;
}

const scorer = alias(players, "scorer");
const assister = alias(players, "assister");
const assist = alias(matchEvents, "assist");

async function goals(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await db
    .select({
      id: matchEvents.id, at: matchEvents.occurredAt, matchId: matches.id, matchNumber: matches.number, gameweekNumber: gameweeks.number,
      scorerId: scorer.id, scorerName: scorer.displayName, assisterId: assister.id, assisterName: assister.displayName,
    })
    .from(matchEvents)
    .innerJoin(matches, eq(matches.id, matchEvents.matchId))
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .innerJoin(scorer, eq(scorer.id, matchEvents.playerId))
    .leftJoin(assist, and(eq(assist.relatedEventId, matchEvents.id), eq(assist.type, "ASSIST"), isNull(assist.voidedAt)))
    .leftJoin(assister, eq(assister.id, assist.playerId))
    .where(and(eq(matchEvents.type, "GOAL"), isNull(matchEvents.voidedAt), q.before ? lt(matchEvents.occurredAt, q.before) : undefined, q.id ? eq(matchEvents.id, q.id) : undefined))
    .orderBy(desc(matchEvents.occurredAt))
    .limit(q.limit);
  return rows.map((r) => ({
    kind: "goal", at: r.at, target: { type: "EVENT", id: r.id }, gameweekNumber: r.gameweekNumber, matchId: r.matchId, matchNumber: r.matchNumber,
    scorer: { playerId: r.scorerId, name: r.scorerName },
    assister: r.assisterId && r.assisterName ? { playerId: r.assisterId, name: r.assisterName } : null,
  }));
}

async function results(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await db
    .select({ id: matches.id, at: matches.reconciledAt, number: matches.number, gameweekNumber: gameweeks.number, motmId: players.id, motmName: players.displayName })
    .from(matches)
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .leftJoin(players, eq(players.id, matches.motmPlayerId))
    .where(and(isNotNull(matches.reconciledAt), q.before ? lt(matches.reconciledAt, q.before) : undefined, q.id ? eq(matches.id, q.id) : undefined))
    .orderBy(desc(matches.reconciledAt))
    .limit(q.limit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const teams = await db
    .select({ id: gameDayTeams.id, matchId: gameDayTeams.matchId, name: gameDayTeams.name })
    .from(gameDayTeams)
    .where(inArray(gameDayTeams.matchId, ids))
    .orderBy(gameDayTeams.side);
  const scored = await db
    .select({ teamId: matchEvents.gameDayTeamId, goals: sql<number>`count(*)::int` })
    .from(matchEvents)
    .where(and(inArray(matchEvents.matchId, ids), eq(matchEvents.type, "GOAL"), isNull(matchEvents.voidedAt)))
    .groupBy(matchEvents.gameDayTeamId);
  const goalsFor = new Map(scored.map((s) => [s.teamId, s.goals]));
  const called = await exactPredictors(db, ids);
  return rows.map((r) => ({
    kind: "result", at: r.at!, target: { type: "MATCH", id: r.id }, gameweekNumber: r.gameweekNumber, matchId: r.id, matchNumber: r.number,
    teams: teams.filter((t) => t.matchId === r.id).map((t) => ({ name: t.name, goals: goalsFor.get(t.id) ?? 0 })),
    motm: r.motmId && r.motmName ? { playerId: r.motmId, name: r.motmName } : null,
    calledIt: (called.get(r.id) ?? []).map((p) => ({ playerId: p.playerId, name: p.name })),
  }));
}

async function fineItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await db
    .select({ id: fines.id, at: fines.createdAt, points: fines.points, violation: violationTypes.name, gameweekNumber: gameweeks.number, playerId: players.id, name: players.displayName })
    .from(fines)
    .innerJoin(players, eq(players.id, fines.playerId))
    .innerJoin(violationTypes, eq(violationTypes.id, fines.violationTypeId))
    .innerJoin(gameweeks, eq(gameweeks.id, fines.gameweekId))
    .where(and(isNull(fines.voidedAt), q.before ? lt(fines.createdAt, q.before) : undefined, q.id ? eq(fines.id, q.id) : undefined))
    .orderBy(desc(fines.createdAt))
    .limit(q.limit);
  return rows.map((r) => ({
    kind: "fine", at: r.at, target: { type: "FINE", id: r.id }, gameweekNumber: r.gameweekNumber,
    player: { playerId: r.playerId, name: r.name }, violation: r.violation, points: r.points,
  }));
}

const manager = alias(players, "manager");
const playerOut = alias(players, "player_out");
const playerIn = alias(players, "player_in");

async function transferItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await db
    .select({
      id: transfers.id, at: transfers.createdAt, gameweekNumber: gameweeks.number,
      managerId: manager.id, managerName: manager.displayName, outId: playerOut.id, outName: playerOut.displayName, inId: playerIn.id, inName: playerIn.displayName,
    })
    .from(transfers)
    .innerJoin(fantasySquads, eq(fantasySquads.id, transfers.squadId))
    .innerJoin(manager, eq(manager.userId, fantasySquads.userId))
    .innerJoin(playerOut, eq(playerOut.id, transfers.playerOutId))
    .innerJoin(playerIn, eq(playerIn.id, transfers.playerInId))
    .innerJoin(gameweeks, eq(gameweeks.id, transfers.gameweekId))
    .where(and(q.before ? lt(transfers.createdAt, q.before) : undefined, q.id ? eq(transfers.id, q.id) : undefined))
    .orderBy(desc(transfers.createdAt))
    .limit(q.limit);
  return rows.map((r) => ({
    kind: "transfer", at: r.at, target: { type: "TRANSFER", id: r.id }, gameweekNumber: r.gameweekNumber,
    manager: { playerId: r.managerId, name: r.managerName }, out: { playerId: r.outId, name: r.outName }, in: { playerId: r.inId, name: r.inName },
  }));
}

/** Player of the week results, once each vote has closed (it closes VOTE_WINDOW_HOURS after kick-off). */
async function playerOfWeekItems(db: DbExecutor, q: SourceQuery, now: Date): Promise<FeedItem[]> {
  const closes = sql`${gameweeks.kickoffAt} + make_interval(hours => ${SOCIAL.VOTE_WINDOW_HOURS})`;
  const weeks = await db
    .select({ id: gameweeks.id, number: gameweeks.number, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(sql`${closes} <= ${now}`, q.before ? sql`${closes} < ${q.before}` : undefined, q.id ? eq(gameweeks.id, q.id) : undefined))
    .orderBy(desc(gameweeks.kickoffAt))
    .limit(q.limit);
  const items: FeedItem[] = [];
  for (const week of weeks) {
    const votes = await db.select({ playerId: playerOfWeekVotes.playerId }).from(playerOfWeekVotes).where(eq(playerOfWeekVotes.gameweekId, week.id));
    const result = voteWinners(votes);
    if (!result) continue;
    const names = await db.select({ playerId: players.id, name: players.displayName }).from(players).where(inArray(players.id, result.playerIds));
    items.push({
      kind: "potw", at: voteClosesAt(week.kickoffAt), target: { type: "GAMEWEEK", id: week.id }, gameweekNumber: week.number,
      gameweekId: week.id, winners: names, votes: result.votes,
    });
  }
  return items;
}

/** Goal of the week results, once each vote has closed; the item's talk is the winning goal's. */
async function goalOfWeekItems(db: DbExecutor, q: SourceQuery, now: Date): Promise<FeedItem[]> {
  const closes = sql`${gameweeks.kickoffAt} + make_interval(hours => ${SOCIAL.VOTE_WINDOW_HOURS})`;
  const weeks = await db
    .select({ id: gameweeks.id, number: gameweeks.number, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(sql`${closes} <= ${now}`, q.before ? sql`${closes} < ${q.before}` : undefined))
    .orderBy(desc(gameweeks.kickoffAt))
    .limit(q.limit);
  const items: FeedItem[] = [];
  for (const week of weeks) {
    const votes = await db.select({ eventId: goalOfWeekVotes.eventId }).from(goalOfWeekVotes).where(eq(goalOfWeekVotes.gameweekId, week.id));
    const result = voteWinners(votes.map((v) => ({ playerId: v.eventId })));
    if (!result) continue;
    const goals = (await listGameweekGoals(db, week.id)).filter((g) => result.playerIds.includes(g.eventId));
    if (goals.length === 0) continue;
    const matchIds = await db.select({ eventId: matchEvents.id, matchId: matchEvents.matchId }).from(matchEvents).where(inArray(matchEvents.id, goals.map((g) => g.eventId)));
    const matchOf = new Map(matchIds.map((m) => [m.eventId, m.matchId]));
    items.push({
      kind: "gotw", at: voteClosesAt(week.kickoffAt), target: { type: "EVENT", id: goals[0]!.eventId }, gameweekNumber: week.number, gameweekId: week.id, votes: result.votes,
      goals: goals.map((g) => ({
        matchId: matchOf.get(g.eventId)!, matchNumber: g.matchNumber,
        scorer: { playerId: g.scorer.playerId, name: g.scorer.name }, assister: g.assister,
      })),
    });
  }
  return items;
}

/** The biggest price moves at the season's latest lock, as one item. */
async function priceItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const season = await getCurrentSeason(db);
  if (!season) return [];
  const moves = await getPriceMoves(db, season.id);
  if (!moves.lockedAt || moves.gameweekNumber === null || (q.before && moves.lockedAt >= q.before)) return [];
  if (moves.risers.length + moves.fallers.length === 0) return [];
  const person = (m: (typeof moves.risers)[number]) => ({ playerId: m.playerId, name: m.displayName, change: Math.round((m.after - m.before) * 10) / 10 });
  return [{ kind: "prices", at: moves.lockedAt, target: null, gameweekNumber: moves.gameweekNumber, risers: moves.risers.map(person), fallers: moves.fallers.map(person) }];
}

/** How many winners a bets item names. */
const BET_WINNERS_SHOWN = 3;

/** Who won most from bets in each locked gameweek (net of their winning stakes), as one item per gameweek. */
async function betItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const weeks = await db
    .select({ id: gameweeks.id, number: gameweeks.number, lockedAt: gameweeks.lockedAt })
    .from(gameweeks)
    .where(and(isNotNull(gameweeks.lockedAt), q.before ? lt(gameweeks.lockedAt, q.before) : undefined))
    .orderBy(desc(gameweeks.lockedAt))
    .limit(q.limit);
  const items: FeedItem[] = [];
  for (const week of weeks) {
    const won = sql<number>`sum(${bets.payout} - ${bets.stake})::int`;
    const rows = await db
      .select({ playerId: players.id, name: players.displayName, won })
      .from(bets)
      .innerJoin(players, eq(players.userId, bets.userId))
      .where(and(eq(bets.gameweekId, week.id), eq(bets.status, "WON")))
      .groupBy(players.id, players.displayName)
      .having(gt(won, 0))
      .orderBy(desc(won))
      .limit(BET_WINNERS_SHOWN);
    if (rows.length > 0) items.push({ kind: "bets", at: week.lockedAt!, target: null, gameweekNumber: week.number, winners: rows });
  }
  return items;
}

/** Badges players earned. */
async function achievementItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await db
    .select({ id: achievements.id, at: achievements.earnedAt, kind: achievements.kind, gameweekNumber: gameweeks.number, playerId: players.id, name: players.displayName })
    .from(achievements)
    .innerJoin(players, eq(players.id, achievements.playerId))
    .innerJoin(gameweeks, eq(gameweeks.id, achievements.gameweekId))
    .where(and(q.before ? lt(achievements.earnedAt, q.before) : undefined, q.id ? eq(achievements.id, q.id) : undefined))
    .orderBy(desc(achievements.earnedAt))
    .limit(q.limit);
  return rows.map((r) => ({
    kind: "achievement", at: r.at, target: { type: "ACHIEVEMENT", id: r.id }, gameweekNumber: r.gameweekNumber,
    player: { playerId: r.playerId, name: r.name }, achievement: r.kind as AchievementKind,
  }));
}

/** Game-day photos, one item each. */
async function photoItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const photos = await listPhotos(db, { before: q.before, id: q.id, limit: q.limit });
  return photos.map((p) => ({
    kind: "photo", at: p.createdAt, target: { type: "PHOTO", id: p.id }, gameweekNumber: p.gameweekNumber,
    uploader: { playerId: p.uploader.playerId ?? "", name: p.uploader.name }, uploaderUserId: p.uploader.userId, isGroupPhoto: p.isGroupPhoto,
    caption: p.caption, tagged: p.tagged, width: p.width, height: p.height,
  }));
}

/** Duels decided when their gameweek locked. */
async function duelItems(db: DbExecutor, q: SourceQuery): Promise<FeedItem[]> {
  const rows = await settledDuels(db, { before: q.before, limit: q.limit });
  return rows.map((d) => ({ kind: "duel", id: d.id, at: d.at, target: null, gameweekNumber: d.gameweekNumber, challenger: d.challenger, opponent: d.opponent }));
}

/** A feed item with what people made of it. */
export type FeedEntry = FeedItem & { talk: { reactions: ReactionSummary; comments: number } | null };

async function withTalk(db: DbExecutor, items: FeedItem[], viewer: Actor): Promise<FeedEntry[]> {
  const targets = items.flatMap((item) => (item.target ? [item.target] : []));
  const summaries = await getTalkSummaries(db, targets, viewer);
  return items.map((item) => ({ ...item, talk: item.target ? (summaries.get(targetKey(item.target)) ?? null) : null }));
}

/**
 * One page of the feed for the viewer: the newest FEED.PAGE_SIZE items before `before`
 * (default now), and where the next page starts (null at the end).
 */
export async function getFeed(db: DbExecutor, viewer: Actor, options: { before?: Date; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const q = { before: options.before ?? now, limit: FEED.PAGE_SIZE };
  // One source after the other: inside a transaction they share a single connection.
  const sources = [
    await goals(db, q), await results(db, q), await fineItems(db, q), await transferItems(db, q),
    await playerOfWeekItems(db, q, now), await goalOfWeekItems(db, q, now), await priceItems(db, q), await betItems(db, q), await achievementItems(db, q), await duelItems(db, q), await photoItems(db, q),
  ];
  const page = mergeFeed(sources, FEED.PAGE_SIZE);
  return { items: await withTalk(db, page.items, viewer), nextBefore: page.nextBefore };
}

/**
 * The feed item behind a social target that has its own page (`/talk/...`): a goal, a
 * transfer, a fine, a badge or a photo. Null if there is no such item (or the goal was voided).
 */
export async function getFeedItem(db: DbExecutor, target: SocialTarget, viewer: Actor): Promise<FeedEntry | null> {
  const q = { limit: 1, id: target.id };
  const loaders: Partial<Record<SocialTarget["type"], () => Promise<FeedItem[]>>> = {
    EVENT: () => goals(db, q), TRANSFER: () => transferItems(db, q), FINE: () => fineItems(db, q), ACHIEVEMENT: () => achievementItems(db, q), PHOTO: () => photoItems(db, q),
  };
  const items = (await loaders[target.type]?.()) ?? [];
  return items[0] ? (await withTalk(db, items, viewer))[0]! : null;
}
