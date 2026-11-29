/**
 * Social features: the player of the week vote (comments and reactions are in talk.ts).
 * Any signed-in user may take part; none of it changes points, ratings or bets.
 */
import { eq } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { gameweeks, playerOfWeekVotes, players } from "@/db/schema";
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
