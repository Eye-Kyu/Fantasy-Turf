/**
 * Fantasy duels: challenge another manager for the open gameweek; they accept or decline
 * before the lineup deadline; once the gameweek is locked the higher fantasy score wins.
 * Results are computed from the fantasy points, never stored. Just for bragging rights.
 */
import { and, eq, inArray, isNotNull, lt, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import { duels, fantasySquads, gameweeks, players } from "@/db/schema";
import { areTeamsLocked } from "@/lib/gameweek";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { getCurrentSeason, getOpenGameweek } from "./fantasy";
import { getSquadScores, type SquadGameweekScore } from "./fantasy-points";
import { notify } from "./notifications";

async function ownSquad(db: DbExecutor, userId: string, seasonId: string) {
  const [squad] = await db.select({ id: fantasySquads.id }).from(fantasySquads).where(and(eq(fantasySquads.userId, userId), eq(fantasySquads.seasonId, seasonId)));
  return squad ?? null;
}

const managerName = async (db: DbExecutor, userId: string) =>
  (await db.select({ name: players.displayName }).from(players).where(eq(players.userId, userId)))[0]?.name ?? "Someone";

/**
 * Challenges the manager of `opponentSquadId` for the open gameweek.
 *
 * @throws SocialError "duel-closed" when no gameweek is open, "duel-invalid" without a squad
 *   of your own or for your own squad, "duel-exists" if the two already have a duel that week.
 */
export async function challengeDuel(db: DbExecutor, actor: Actor, input: { opponentSquadId: string }, now = new Date()): Promise<string> {
  const season = await getCurrentSeason(db);
  if (!season) throw new SocialError("duel-closed", "There is no season");
  const open = await getOpenGameweek(db, season.id, now);
  if (!open) throw new SocialError("duel-closed", "No gameweek is open for duels");
  const mine = await ownSquad(db, actor.userId, season.id);
  const [opponent] = await db.select().from(fantasySquads).where(eq(fantasySquads.id, input.opponentSquadId));
  if (!mine || !opponent || opponent.seasonId !== season.id || opponent.id === mine.id) throw new SocialError("duel-invalid", "Pick another manager's squad");

  if (await duelBetween(db, open.id, mine.id, opponent.id)) throw new SocialError("duel-exists", "You already have a duel with them this gameweek");

  const [duel] = await db.insert(duels).values({ gameweekId: open.id, challengerSquadId: mine.id, opponentSquadId: opponent.id, createdAt: now }).returning({ id: duels.id });
  await notify(db, [opponent.userId], {
    kind: "duel", text: `${await managerName(db, actor.userId)} challenged you to a duel for Gameweek ${open.number}`, href: "/fantasy?tab=points#duels",
  });
  return duel!.id;
}

/** The duel two squads have for a gameweek (either way round), or null. */
export async function duelBetween(db: DbExecutor, gameweekId: string, squadA: string, squadB: string) {
  const [duel] = await db
    .select({ id: duels.id, status: duels.status })
    .from(duels)
    .where(and(
      eq(duels.gameweekId, gameweekId),
      or(and(eq(duels.challengerSquadId, squadA), eq(duels.opponentSquadId, squadB)), and(eq(duels.challengerSquadId, squadB), eq(duels.opponentSquadId, squadA))),
    ));
  return duel ?? null;
}

/**
 * Accepts or declines a duel the actor was challenged to, before the deadline.
 *
 * @throws SocialError "duel-not-yours" for a duel they were not challenged to (or already
 *   answered), "duel-closed" after the deadline.
 */
export async function respondToDuel(db: DbExecutor, actor: Actor, input: { duelId: string; accept: boolean }, now = new Date()): Promise<void> {
  const [duel] = await db
    .select({ id: duels.id, status: duels.status, opponentUserId: fantasySquads.userId, challengerSquadId: duels.challengerSquadId, kickoffAt: gameweeks.kickoffAt, number: gameweeks.number })
    .from(duels)
    .innerJoin(fantasySquads, eq(fantasySquads.id, duels.opponentSquadId))
    .innerJoin(gameweeks, eq(gameweeks.id, duels.gameweekId))
    .where(eq(duels.id, input.duelId));
  if (!duel) throw new NotFoundError("Duel");
  if (duel.opponentUserId !== actor.userId || duel.status !== "PENDING") throw new SocialError("duel-not-yours", "That duel isn't waiting for you");
  if (areTeamsLocked(duel.kickoffAt, now)) throw new SocialError("duel-closed", "The deadline has passed");
  await db.update(duels).set({ status: input.accept ? "ACCEPTED" : "DECLINED", respondedAt: now }).where(eq(duels.id, duel.id));
  const [challenger] = await db.select({ userId: fantasySquads.userId }).from(fantasySquads).where(eq(fantasySquads.id, duel.challengerSquadId));
  await notify(db, [challenger?.userId], {
    kind: "duel", text: `${await managerName(db, actor.userId)} ${input.accept ? "accepted" : "declined"} your duel for Gameweek ${duel.number}`, href: "/fantasy?tab=points#duels",
  });
}

export interface DuelView {
  id: string;
  gameweekId: string;
  gameweekNumber: number;
  status: "PENDING" | "ACCEPTED" | "DECLINED";
  /** True when the viewer was challenged (and so answers a pending one). */
  challenged: boolean;
  opponent: { squadId: string; name: string; playerId: string | null };
  /** Once the gameweek has points: the viewer's and the opponent's, and whether they are final. */
  score: { mine: number; theirs: number; final: boolean } | null;
  /** Whether answering is still possible (before the deadline). */
  open: boolean;
}

const challengerSquad = alias(fantasySquads, "challenger_squad");
const opponentSquad = alias(fantasySquads, "opponent_squad");

/** Duels between squads, with names, for the given squads (or one gameweek). */
async function loadDuels(db: DbExecutor, where: ReturnType<typeof and>) {
  return db
    .select({
      id: duels.id, status: duels.status, gameweekId: duels.gameweekId, number: gameweeks.number, kickoffAt: gameweeks.kickoffAt, lockedAt: gameweeks.lockedAt,
      challengerSquadId: duels.challengerSquadId, opponentSquadId: duels.opponentSquadId,
      challengerUserId: challengerSquad.userId, opponentUserId: opponentSquad.userId,
    })
    .from(duels)
    .innerJoin(gameweeks, eq(gameweeks.id, duels.gameweekId))
    .innerJoin(challengerSquad, eq(challengerSquad.id, duels.challengerSquadId))
    .innerJoin(opponentSquad, eq(opponentSquad.id, duels.opponentSquadId))
    .where(where);
}

/** The viewer's duels this season, newest gameweek first. */
export async function listMyDuels(db: DbExecutor, viewer: Actor, seasonId: string, now = new Date()): Promise<DuelView[]> {
  const mine = await ownSquad(db, viewer.userId, seasonId);
  if (!mine) return [];
  const rows = await loadDuels(db, and(eq(gameweeks.seasonId, seasonId), or(eq(duels.challengerSquadId, mine.id), eq(duels.opponentSquadId, mine.id))));
  const people = await db.select({ userId: players.userId, playerId: players.id, name: players.displayName }).from(players).where(inArray(players.userId, rows.flatMap((r) => [r.challengerUserId, r.opponentUserId])));
  const scores = new Map<string, SquadGameweekScore[]>();
  const scoresOf = async (squadId: string) => scores.get(squadId) ?? (scores.set(squadId, await getSquadScores(db, squadId)), scores.get(squadId)!);
  const views: DuelView[] = [];
  for (const row of rows.sort((a, b) => b.number - a.number)) {
    const challenged = row.opponentSquadId === mine.id;
    const otherSquad = challenged ? row.challengerSquadId : row.opponentSquadId;
    const otherUser = challenged ? row.challengerUserId : row.opponentUserId;
    const person = people.find((p) => p.userId === otherUser);
    let score: DuelView["score"] = null;
    if (row.status === "ACCEPTED" && areTeamsLocked(row.kickoffAt, now)) {
      const a = (await scoresOf(mine.id)).find((s) => s.gameweekId === row.gameweekId);
      const b = (await scoresOf(otherSquad)).find((s) => s.gameweekId === row.gameweekId);
      score = { mine: a?.total ?? 0, theirs: b?.total ?? 0, final: row.lockedAt !== null };
    }
    views.push({
      id: row.id, gameweekId: row.gameweekId, gameweekNumber: row.number, status: row.status, challenged,
      opponent: { squadId: otherSquad, name: person?.name ?? "Someone", playerId: person?.playerId ?? null },
      score, open: !areTeamsLocked(row.kickoffAt, now),
    });
  }
  return views;
}

/** Accepted duels of locked gameweeks, with both scores: the feed's duel results. */
export async function settledDuels(db: DbExecutor, options: { before?: Date; limit: number }) {
  const rows = await loadDuels(db, and(eq(duels.status, "ACCEPTED"), isNotNull(gameweeks.lockedAt), options.before ? lt(gameweeks.lockedAt, options.before) : undefined));
  const done = rows.sort((a, b) => b.lockedAt!.getTime() - a.lockedAt!.getTime()).slice(0, options.limit);
  const people = await db.select({ userId: players.userId, playerId: players.id, name: players.displayName }).from(players).where(inArray(players.userId, done.flatMap((r) => [r.challengerUserId, r.opponentUserId])));
  const result = [];
  for (const row of done) {
    const total = async (squadId: string) => (await getSquadScores(db, squadId)).find((s) => s.gameweekId === row.gameweekId)?.total ?? 0;
    const person = (userId: string) => {
      const p = people.find((x) => x.userId === userId);
      return { playerId: p?.playerId ?? "", name: p?.name ?? "Someone" };
    };
    result.push({
      id: row.id, at: row.lockedAt!, gameweekNumber: row.number,
      challenger: { ...person(row.challengerUserId), points: await total(row.challengerSquadId) },
      opponent: { ...person(row.opponentUserId), points: await total(row.opponentSquadId) },
    });
  }
  return result;
}
