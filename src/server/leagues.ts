/**
 * Mini-leagues: private fantasy tables for groups of friends. Anyone creates one and
 * shares its code (or join link); the table is the season's fantasy standings, cut to the
 * members. Leaving hands ownership to the longest-standing member; the last one out
 * closes the league.
 */
import { randomInt } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { miniLeagueMembers, miniLeagues } from "@/db/schema";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { getCurrentSeason } from "./fantasy";
import { type FantasyStanding, getFantasyLeaderboard } from "./fantasy-points";

/** How many leagues one person can be in; also caps how many they can create. */
export const MAX_LEAGUES_PER_USER = 20;
// No 0/O or 1/I: codes get read out loud and typed on phones.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

async function assertRoom(db: DbExecutor, userId: string) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(miniLeagueMembers).where(eq(miniLeagueMembers.userId, userId));
  if ((row?.n ?? 0) >= MAX_LEAGUES_PER_USER) throw new SocialError("league-limit", `You can be in at most ${MAX_LEAGUES_PER_USER} leagues`);
}

/** Creates a league for the current season with the actor as owner and first member. */
export async function createLeague(db: DbExecutor, actor: Actor, input: { name: string }): Promise<{ id: string; code: string }> {
  const season = await getCurrentSeason(db);
  if (!season) throw new SocialError("league-not-found", "There is no season");
  await assertRoom(db, actor.userId);
  for (let attempt = 0; attempt < 5; attempt++) {
    const [league] = await db
      .insert(miniLeagues)
      .values({ seasonId: season.id, name: input.name, code: newCode(), ownerId: actor.userId })
      .onConflictDoNothing({ target: miniLeagues.code })
      .returning({ id: miniLeagues.id, code: miniLeagues.code });
    if (league) {
      await db.insert(miniLeagueMembers).values({ leagueId: league.id, userId: actor.userId });
      return league;
    }
  }
  throw new Error("Could not find a free league code");
}

/** Joins the league with this code (any case); joining twice is harmless. */
export async function joinLeague(db: DbExecutor, actor: Actor, input: { code: string }): Promise<string> {
  const league = await findLeagueByCode(db, input.code);
  if (!league) throw new SocialError("league-not-found", "No league has that code");
  const [already] = await db.select().from(miniLeagueMembers).where(and(eq(miniLeagueMembers.leagueId, league.id), eq(miniLeagueMembers.userId, actor.userId)));
  if (!already) {
    await assertRoom(db, actor.userId);
    await db.insert(miniLeagueMembers).values({ leagueId: league.id, userId: actor.userId }).onConflictDoNothing();
  }
  return league.id;
}

/** The current season's league with a code, or null. */
export async function findLeagueByCode(db: DbExecutor, code: string) {
  const season = await getCurrentSeason(db);
  if (!season) return null;
  const [league] = await db
    .select()
    .from(miniLeagues)
    .where(and(eq(miniLeagues.code, code.trim().toUpperCase()), eq(miniLeagues.seasonId, season.id)));
  return league ?? null;
}

/** Leaves a league; an owner leaving hands it on, the last member out closes it. */
export async function leaveLeague(db: DbExecutor, actor: Actor, input: { leagueId: string }): Promise<void> {
  const [league] = await db.select().from(miniLeagues).where(eq(miniLeagues.id, input.leagueId));
  if (!league) throw new NotFoundError("League");
  await db.delete(miniLeagueMembers).where(and(eq(miniLeagueMembers.leagueId, league.id), eq(miniLeagueMembers.userId, actor.userId)));
  const [next] = await db.select().from(miniLeagueMembers).where(eq(miniLeagueMembers.leagueId, league.id)).orderBy(asc(miniLeagueMembers.joinedAt)).limit(1);
  if (!next) await db.delete(miniLeagues).where(eq(miniLeagues.id, league.id));
  else if (league.ownerId === actor.userId) await db.update(miniLeagues).set({ ownerId: next.userId }).where(eq(miniLeagues.id, league.id));
}

/** The leagues the user is in this season, with their position in each. */
export async function listMyLeagues(db: DbExecutor, userId: string, seasonId: string) {
  const rows = await db
    .select({ id: miniLeagues.id, name: miniLeagues.name, code: miniLeagues.code })
    .from(miniLeagueMembers)
    .innerJoin(miniLeagues, eq(miniLeagues.id, miniLeagueMembers.leagueId))
    .where(and(eq(miniLeagueMembers.userId, userId), eq(miniLeagues.seasonId, seasonId)))
    .orderBy(asc(miniLeagues.name));
  if (rows.length === 0) return [];
  const standings = await getFantasyLeaderboard(db, seasonId);
  const result = [];
  for (const league of rows) {
    const members = new Set((await db.select({ userId: miniLeagueMembers.userId }).from(miniLeagueMembers).where(eq(miniLeagueMembers.leagueId, league.id))).map((m) => m.userId));
    const table = standings.filter((s) => members.has(s.userId));
    const rank = table.findIndex((s) => s.userId === userId);
    result.push({ ...league, members: members.size, rank: rank >= 0 ? rank + 1 : null });
  }
  return result;
}

/**
 * A league's table for one of its members.
 *
 * @throws SocialError("league-not-member") for anyone else: leagues are private.
 */
export async function getLeagueTable(db: DbExecutor, viewer: Actor, leagueId: string): Promise<{ league: typeof miniLeagues.$inferSelect; table: FantasyStanding[]; members: number }> {
  const [league] = await db.select().from(miniLeagues).where(eq(miniLeagues.id, leagueId));
  if (!league) throw new NotFoundError("League");
  const members = new Set((await db.select({ userId: miniLeagueMembers.userId }).from(miniLeagueMembers).where(eq(miniLeagueMembers.leagueId, leagueId))).map((m) => m.userId));
  if (!members.has(viewer.userId)) throw new SocialError("league-not-member", "Join the league to see its table");
  const table = (await getFantasyLeaderboard(db, league.seasonId)).filter((s) => members.has(s.userId));
  return { league, table, members: members.size };
}
