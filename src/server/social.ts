/**
 * Social features: the player of the week and goal of the week votes (comments and
 * reactions are in talk.ts, props in props.ts).
 * Any signed-in user may take part; none of it changes points, ratings or bets.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbExecutor } from "@/db/client";
import { gameweeks, goalOfWeekVotes, matchEvents, matches, playerOfWeekVotes, players } from "@/db/schema";
import { voteClosesAt, votePhase, voteWinners } from "@/lib/social";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { getGameweekPoints } from "./points";

async function getVoteGameweek(db: DbExecutor, gameweekId: string) {
  const [gameweek] = await db.select({ id: gameweeks.id, kickoffAt: gameweeks.kickoffAt }).from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  return gameweek;
}

/** Players who played in the gameweek (the same rule the points use), by name. These are the vote's candidates. */
async function voteCandidates(db: DbExecutor, gameweekId: string) {
  const { rows } = await getGameweekPoints(db, gameweekId);
  return rows
    .filter((row) => row.matchesPlayed > 0)
    .map((row) => ({ playerId: row.playerId, displayName: row.displayName }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/**
 * Records (or changes) the actor's player of the week vote.
 *
 * @throws SocialError "vote-closed" outside the vote window, "vote-self" for your own
 *   player, "vote-not-played" for someone who did not play that gameweek.
 */
export async function castVote(db: DbExecutor, actor: Actor, input: { gameweekId: string; playerId: string }, now = new Date()): Promise<void> {
  const gameweek = await getVoteGameweek(db, input.gameweekId);
  if (votePhase(gameweek.kickoffAt, now) !== "open") throw new SocialError("vote-closed", "Voting is not open");
  const [own] = await db.select({ id: players.id }).from(players).where(eq(players.userId, actor.userId));
  if (own?.id === input.playerId) throw new SocialError("vote-self", "You can't vote for yourself");
  const candidates = await voteCandidates(db, input.gameweekId);
  if (!candidates.some((c) => c.playerId === input.playerId)) throw new SocialError("vote-not-played", "That player did not play this gameweek");

  await db
    .insert(playerOfWeekVotes)
    .values({ gameweekId: input.gameweekId, voterId: actor.userId, playerId: input.playerId, createdAt: now })
    .onConflictDoUpdate({ target: [playerOfWeekVotes.gameweekId, playerOfWeekVotes.voterId], set: { playerId: input.playerId, createdAt: now } });
}

export interface VoteView {
  phase: "before" | "open" | "closed";
  closesAt: Date;
  candidates: { playerId: string; displayName: string }[];
  /** The player the viewer voted for, or null. */
  myVote: string | null;
  totalVotes: number;
  /**
   * Only once the vote has closed, so a running count can't sway late voters.
   * Null while open, or if nobody voted.
   */
  winners: { names: string[]; votes: number } | null;
}

/** A gameweek's player of the week vote as the viewer sees it. */
export async function getVoteView(db: DbExecutor, gameweekId: string, viewer: Actor, now = new Date()): Promise<VoteView> {
  const gameweek = await getVoteGameweek(db, gameweekId);
  const phase = votePhase(gameweek.kickoffAt, now);
  const votes = await db
    .select({ voterId: playerOfWeekVotes.voterId, playerId: playerOfWeekVotes.playerId })
    .from(playerOfWeekVotes)
    .where(eq(playerOfWeekVotes.gameweekId, gameweekId));
  const candidates = phase === "before" ? [] : await voteCandidates(db, gameweekId);
  const result = phase === "closed" ? voteWinners(votes) : null;
  const names = new Map(candidates.map((c) => [c.playerId, c.displayName]));
  return {
    phase,
    closesAt: voteClosesAt(gameweek.kickoffAt),
    candidates,
    myVote: votes.find((v) => v.voterId === viewer.userId)?.playerId ?? null,
    totalVotes: votes.length,
    winners: result ? { names: result.playerIds.map((id) => names.get(id) ?? "?"), votes: result.votes } : null,
  };
}

const scorer = alias(players, "gotw_scorer");
const assister = alias(players, "gotw_assister");
const assist = alias(matchEvents, "gotw_assist");

export interface GoalCandidate {
  eventId: string;
  matchNumber: number;
  scorer: { playerId: string; name: string; userId: string | null };
  assister: { playerId: string; name: string } | null;
}

/** The gameweek's goals (voided ones left out), in the order they went in: the goal of the week candidates. */
export async function listGameweekGoals(db: DbExecutor, gameweekId: string): Promise<GoalCandidate[]> {
  const rows = await db
    .select({
      eventId: matchEvents.id, matchNumber: matches.number, scorerId: scorer.id, scorerName: scorer.displayName, scorerUserId: scorer.userId,
      assisterId: assister.id, assisterName: assister.displayName,
    })
    .from(matchEvents)
    .innerJoin(matches, eq(matches.id, matchEvents.matchId))
    .innerJoin(scorer, eq(scorer.id, matchEvents.playerId))
    .leftJoin(assist, and(eq(assist.relatedEventId, matchEvents.id), eq(assist.type, "ASSIST"), isNull(assist.voidedAt)))
    .leftJoin(assister, eq(assister.id, assist.playerId))
    .where(and(eq(matches.gameweekId, gameweekId), eq(matchEvents.type, "GOAL"), isNull(matchEvents.voidedAt)))
    .orderBy(asc(matches.number), asc(matchEvents.occurredAt));
  return rows.map((r) => ({
    eventId: r.eventId, matchNumber: r.matchNumber,
    scorer: { playerId: r.scorerId, name: r.scorerName, userId: r.scorerUserId },
    assister: r.assisterId && r.assisterName ? { playerId: r.assisterId, name: r.assisterName } : null,
  }));
}

/**
 * Records (or changes) the actor's goal of the week vote, in the same window as player
 * of the week.
 *
 * @throws SocialError "vote-closed" outside the window, "vote-not-a-goal" for anything but
 *   a live goal of that gameweek, "vote-own-goal" for your own goal.
 */
export async function castGoalVote(db: DbExecutor, actor: Actor, input: { gameweekId: string; eventId: string }, now = new Date()): Promise<void> {
  const gameweek = await getVoteGameweek(db, input.gameweekId);
  if (votePhase(gameweek.kickoffAt, now) !== "open") throw new SocialError("vote-closed", "Voting is not open");
  const goal = (await listGameweekGoals(db, input.gameweekId)).find((g) => g.eventId === input.eventId);
  if (!goal) throw new SocialError("vote-not-a-goal", "That isn't a goal from this gameweek");
  if (goal.scorer.userId === actor.userId) throw new SocialError("vote-own-goal", "You can't vote for your own goal");
  await db
    .insert(goalOfWeekVotes)
    .values({ gameweekId: input.gameweekId, voterId: actor.userId, eventId: input.eventId, createdAt: now })
    .onConflictDoUpdate({ target: [goalOfWeekVotes.gameweekId, goalOfWeekVotes.voterId], set: { eventId: input.eventId, createdAt: now } });
}

export interface GoalVoteView {
  phase: "before" | "open" | "closed";
  closesAt: Date;
  goals: GoalCandidate[];
  myVote: string | null;
  totalVotes: number;
  /** Once closed: the winning goal(s), ties shared. */
  winners: { goals: GoalCandidate[]; votes: number } | null;
}

/** A gameweek's goal of the week vote as the viewer sees it (running count hidden while open). */
export async function getGoalVoteView(db: DbExecutor, gameweekId: string, viewer: Actor, now = new Date()): Promise<GoalVoteView> {
  const gameweek = await getVoteGameweek(db, gameweekId);
  const phase = votePhase(gameweek.kickoffAt, now);
  const goals = phase === "before" ? [] : await listGameweekGoals(db, gameweekId);
  const votes = await db.select({ voterId: goalOfWeekVotes.voterId, eventId: goalOfWeekVotes.eventId }).from(goalOfWeekVotes).where(eq(goalOfWeekVotes.gameweekId, gameweekId));
  // voteWinners counts by id; here the id is the goal's.
  const result = phase === "closed" ? voteWinners(votes.map((v) => ({ playerId: v.eventId }))) : null;
  return {
    phase,
    closesAt: voteClosesAt(gameweek.kickoffAt),
    goals,
    myVote: votes.find((v) => v.voterId === viewer.userId)?.eventId ?? null,
    totalVotes: votes.length,
    winners: result ? { goals: goals.filter((g) => result.playerIds.includes(g.eventId)), votes: result.votes } : null,
  };
}
