/**
 * Manual sorting of the players who are going into game-day teams, match by match.
 * Organizers only, and only until the lock (3 hours before kick-off). The database
 * already guarantees one team per player per match; this adds who may sort, when, that
 * only players who RSVP'd Going are picked, and that no team goes over the gameweek's
 * format (playersPerSide). A team under it is allowed: people drop out.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendances, gameDayTeamPlayers, gameDayTeams, gameweeks, matches, players } from "@/db/schema";
import { GOING_STATUSES } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { type Actor, assertCan } from "./actor";
import { deleteTalkFor } from "./talk";
import { isUniqueViolation } from "./db-errors";
import { NotFoundError, PlayerNotGoingError, TeamSizeError, TeamsLockedError } from "./errors";

const DEFAULT_TEAM_NAMES = ["Team A", "Team B"] as const;

/** Throws unless the actor may sort and the gameweek's teams are still open. */
function assertCanSort(actor: Actor, kickoffAt: Date, now: Date): void {
  assertCan(actor, "sortTeams");
  if (areTeamsLocked(kickoffAt, now)) throw new TeamsLockedError();
}

async function loadGameweek(db: DbExecutor, gameweekId: string) {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  return gameweek;
}

/** The match and its gameweek's kick-off, for rules that depend on the lock. */
async function loadMatch(db: DbExecutor, matchId: string) {
  const [row] = await db
    .select({ id: matches.id, gameweekId: matches.gameweekId, kickoffAt: gameweeks.kickoffAt, playersPerSide: gameweeks.playersPerSide })
    .from(matches)
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .where(eq(matches.id, matchId));
  if (!row) throw new NotFoundError("Match");
  return row;
}

/** Adds the next numbered match to a gameweek, with two empty teams. */
export async function createMatch(db: DbExecutor, actor: Actor, gameweekId: string, now = new Date()) {
  const gameweek = await loadGameweek(db, gameweekId);
  assertCanSort(actor, gameweek.kickoffAt, now);

  return db.transaction(async (tx) => {
    const [latest] = await tx
      .select({ number: sql<number>`coalesce(max(${matches.number}), 0)::int` })
      .from(matches)
      .where(eq(matches.gameweekId, gameweekId));
    const [match] = await tx
      .insert(matches)
      .values({ gameweekId, number: latest!.number + 1 })
      .returning({ id: matches.id });
    await tx.insert(gameDayTeams).values(DEFAULT_TEAM_NAMES.map((name, i) => ({ matchId: match!.id, name, side: i + 1 })));
    return match!;
  });
}

export async function deleteMatch(db: DbExecutor, actor: Actor, matchId: string, now = new Date()) {
  const match = await loadMatch(db, matchId);
  assertCanSort(actor, match.kickoffAt, now);
  // Comments and reactions point at the match by id, not by foreign key, so they go first.
  await db.transaction(async (tx) => {
    await deleteTalkFor(tx, { type: "MATCH", id: matchId });
    await tx.delete(matches).where(eq(matches.id, matchId));
  });
}

/**
 * Puts a player on a team, moving them if they are already on the other team of that
 * match.
 *
 * @throws PlayerNotGoingError unless the player RSVP'd Going.
 * @throws TeamSizeError if the team already has the gameweek's playersPerSide.
 */
export async function assignPlayer(
  db: DbExecutor,
  actor: Actor,
  input: { teamId: string; playerId: string },
  now = new Date(),
): Promise<void> {
  const [team] = await db
    .select({ matchId: gameDayTeams.matchId })
    .from(gameDayTeams)
    .where(eq(gameDayTeams.id, input.teamId));
  if (!team) throw new NotFoundError("Team");
  const match = await loadMatch(db, team.matchId);
  assertCanSort(actor, match.kickoffAt, now);

  const [going] = await db
    .select({ id: attendances.id })
    .from(attendances)
    .where(
      and(
        eq(attendances.gameweekId, match.gameweekId),
        eq(attendances.playerId, input.playerId),
        inArray(attendances.rsvp, [...GOING_STATUSES]),
      ),
    );
  if (!going) throw new PlayerNotGoingError();

  const [{ size }] = (await db
    .select({ size: sql<number>`count(*)::int` })
    .from(gameDayTeamPlayers)
    .where(and(eq(gameDayTeamPlayers.gameDayTeamId, input.teamId), sql`${gameDayTeamPlayers.playerId} <> ${input.playerId}`))) as [{ size: number }];
  if (size >= match.playersPerSide) throw new TeamSizeError("team-full", `This gameweek is ${match.playersPerSide}-a-side and that team is full`);

  await db
    .insert(gameDayTeamPlayers)
    .values({ gameDayTeamId: input.teamId, playerId: input.playerId, matchId: team.matchId })
    .onConflictDoUpdate({
      target: [gameDayTeamPlayers.matchId, gameDayTeamPlayers.playerId],
      set: { gameDayTeamId: input.teamId },
    });
}

/**
 * Sets the gameweek's format: how many players each game-day team may have, and how many
 * every fantasy lineup starts (lineups are refitted when read, see fitLineup). Organizers,
 * until the lock. The 4-6 range is checked by the form schema and the database.
 *
 * @throws TeamSizeError if a team already has more players than the new format.
 */
export async function setPlayersPerSide(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; playersPerSide: number },
  now = new Date(),
): Promise<void> {
  const gameweek = await loadGameweek(db, input.gameweekId);
  assertCanSort(actor, gameweek.kickoffAt, now);

  const [largest] = await db
    .select({ size: sql<number>`count(*)::int` })
    .from(gameDayTeamPlayers)
    .innerJoin(matches, eq(matches.id, gameDayTeamPlayers.matchId))
    .where(eq(matches.gameweekId, input.gameweekId))
    .groupBy(gameDayTeamPlayers.gameDayTeamId)
    .orderBy(sql`count(*) desc`)
    .limit(1);
  if (largest && largest.size > input.playersPerSide) {
    throw new TeamSizeError("format-too-small", `A team already has ${largest.size} players; move some off first`);
  }
  await db.update(gameweeks).set({ playersPerSide: input.playersPerSide }).where(eq(gameweeks.id, input.gameweekId));
}

/**
 * Renames a game-day team ("Team A" to "Bibs"). Organizers, until the lock. Its side, and
 * so its kit colour, stays the same.
 *
 * @throws TeamSizeError("team-name-taken") if the other team in the match has that name.
 */
export async function renameTeam(db: DbExecutor, actor: Actor, input: { teamId: string; name: string }, now = new Date()): Promise<void> {
  const [team] = await db.select({ matchId: gameDayTeams.matchId }).from(gameDayTeams).where(eq(gameDayTeams.id, input.teamId));
  if (!team) throw new NotFoundError("Team");
  const match = await loadMatch(db, team.matchId);
  assertCanSort(actor, match.kickoffAt, now);
  try {
    await db.update(gameDayTeams).set({ name: input.name }).where(eq(gameDayTeams.id, input.teamId));
  } catch (error) {
    if (isUniqueViolation(error)) throw new TeamSizeError("team-name-taken", "The other team already has that name");
    throw error;
  }
}

/**
 * Copies one match's teams onto another match of the same gameweek, side by side:
 * whoever was on side 1 goes to side 1, and so on. The target match's teams are cleared
 * first. Organizers, until the lock.
 */
export async function copyTeams(db: DbExecutor, actor: Actor, input: { fromMatchId: string; toMatchId: string }, now = new Date()): Promise<void> {
  const from = await loadMatch(db, input.fromMatchId);
  const to = await loadMatch(db, input.toMatchId);
  if (from.gameweekId !== to.gameweekId || from.id === to.id) throw new NotFoundError("Match");
  assertCanSort(actor, to.kickoffAt, now);

  await db.transaction(async (tx) => {
    const source = await tx
      .select({ playerId: gameDayTeamPlayers.playerId, side: gameDayTeams.side })
      .from(gameDayTeamPlayers)
      .innerJoin(gameDayTeams, eq(gameDayTeams.id, gameDayTeamPlayers.gameDayTeamId))
      .where(eq(gameDayTeamPlayers.matchId, from.id));
    const targetTeams = await tx.select({ id: gameDayTeams.id, side: gameDayTeams.side }).from(gameDayTeams).where(eq(gameDayTeams.matchId, to.id));
    const teamOfSide = new Map(targetTeams.map((t) => [t.side, t.id]));
    await tx.delete(gameDayTeamPlayers).where(eq(gameDayTeamPlayers.matchId, to.id));
    const rows = source.flatMap((s) => {
      const teamId = teamOfSide.get(s.side);
      return teamId ? [{ gameDayTeamId: teamId, playerId: s.playerId, matchId: to.id }] : [];
    });
    if (rows.length > 0) await tx.insert(gameDayTeamPlayers).values(rows);
  });
}

/** Takes a player off whichever team they are on in this match. */
export async function unassignPlayer(
  db: DbExecutor,
  actor: Actor,
  input: { matchId: string; playerId: string },
  now = new Date(),
): Promise<void> {
  const match = await loadMatch(db, input.matchId);
  assertCanSort(actor, match.kickoffAt, now);
  await db
    .delete(gameDayTeamPlayers)
    .where(and(eq(gameDayTeamPlayers.matchId, input.matchId), eq(gameDayTeamPlayers.playerId, input.playerId)));
}

/**
 * Everything the teams page needs: each match with its teams and members, plus the
 * players who are going but not yet on a team in that match.
 */
export async function getGameweekTeams(db: DbExecutor, gameweekId: string) {
  const matchRows = await db.select().from(matches).where(eq(matches.gameweekId, gameweekId)).orderBy(asc(matches.number));
  const teamRows = await db
    .select({ id: gameDayTeams.id, matchId: gameDayTeams.matchId, name: gameDayTeams.name, side: gameDayTeams.side })
    .from(gameDayTeams)
    .innerJoin(matches, eq(matches.id, gameDayTeams.matchId))
    .where(eq(matches.gameweekId, gameweekId))
    .orderBy(asc(gameDayTeams.side));
  const memberRows = await db
    .select({ teamId: gameDayTeamPlayers.gameDayTeamId, playerId: players.id, displayName: players.displayName, rating: players.rating })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .innerJoin(matches, eq(matches.id, gameDayTeamPlayers.matchId))
    .where(eq(matches.gameweekId, gameweekId))
    .orderBy(asc(players.displayName));
  const goingRows = await db
    .select({ playerId: players.id, displayName: players.displayName, rating: players.rating, late: sql<boolean>`${attendances.rsvp} = 'GOING_LATE'` })
    .from(attendances)
    .innerJoin(players, eq(players.id, attendances.playerId))
    .where(and(eq(attendances.gameweekId, gameweekId), inArray(attendances.rsvp, [...GOING_STATUSES])))
    .orderBy(asc(players.displayName));

  return matchRows.map((match) => {
    const teams = teamRows
      .filter((team) => team.matchId === match.id)
      .map((team) => ({ ...team, players: memberRows.filter((m) => m.teamId === team.id) }));
    const assigned = new Set(teams.flatMap((team) => team.players.map((p) => p.playerId)));
    return { id: match.id, number: match.number, teams, unassigned: goingRows.filter((p) => !assigned.has(p.playerId)) };
  });
}
