/**
 * Social features: comments and reactions on a match, and the player of the week vote.
 * Any signed-in user may take part; none of it changes points, ratings or bets.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { gameDayTeamPlayers, gameweeks, matchComments, matches, matchReactions, playerOfWeekVotes, players } from "@/db/schema";
import { can } from "@/lib/auth/permissions";
import type { Reaction } from "@/lib/domain";
import { summarizeReactions, voteClosesAt, votePhase, voteWinners } from "@/lib/social";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { notify } from "./notifications";
import { getGameweekPoints } from "./points";

async function assertMatchExists(db: DbExecutor, matchId: string): Promise<void> {
  const [match] = await db.select({ id: matches.id }).from(matches).where(eq(matches.id, matchId));
  if (!match) throw new NotFoundError("Match");
}

/** Adds a comment to a match as the actor. The body is already trimmed and length-checked by the form schema. */
export async function addComment(db: DbExecutor, actor: Actor, input: { matchId: string; body: string }): Promise<void> {
  await assertMatchExists(db, input.matchId);
  await db.insert(matchComments).values({ matchId: input.matchId, authorId: actor.userId, body: input.body });

  // The players in the match and everyone already in the thread hear about it, not the author.
  const [match] = await db.select({ number: matches.number }).from(matches).where(eq(matches.id, input.matchId));
  const [author] = await db.select({ name: players.displayName }).from(players).where(eq(players.userId, actor.userId));
  const playing = await db
    .select({ userId: players.userId })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(eq(gameDayTeamPlayers.matchId, input.matchId));
  const thread = await db.selectDistinct({ userId: matchComments.authorId }).from(matchComments).where(eq(matchComments.matchId, input.matchId));
  const audience = [...playing.map((p) => p.userId), ...thread.map((t) => t.userId)].filter((id) => id !== actor.userId);
  await notify(db, audience, {
    kind: "comment", text: `${author?.name ?? "Someone"} commented on match ${match?.number ?? ""}`.trim(), href: `/matches/${input.matchId}#talk`,
  });
}

/**
 * Hides a comment. Its author may remove it, and so may an organizer (moderation).
 * Removing twice is harmless.
 *
 * @throws SocialError("comment-not-yours") for anyone else.
 */
export async function removeComment(db: DbExecutor, actor: Actor, commentId: string, now = new Date()): Promise<void> {
  const [comment] = await db.select({ authorId: matchComments.authorId }).from(matchComments).where(eq(matchComments.id, commentId));
  if (!comment) throw new NotFoundError("Comment");
  if (comment.authorId !== actor.userId && !can(actor.role, "moderateComments")) {
    throw new SocialError("comment-not-yours", "Only the author or an organizer can remove a comment");
  }
  await db
    .update(matchComments)
    .set({ removedAt: now, removedById: actor.userId })
    .where(and(eq(matchComments.id, commentId), isNull(matchComments.removedAt)));
}

/** Adds the actor's reaction to a match, or takes it away if they had already left it. */
export async function toggleReaction(db: DbExecutor, actor: Actor, input: { matchId: string; reaction: Reaction }): Promise<void> {
  await assertMatchExists(db, input.matchId);
  const mine = and(eq(matchReactions.matchId, input.matchId), eq(matchReactions.userId, actor.userId), eq(matchReactions.reaction, input.reaction));
  const removed = await db.delete(matchReactions).where(mine).returning({ reaction: matchReactions.reaction });
  if (removed.length === 0) {
    await db.insert(matchReactions).values({ matchId: input.matchId, userId: actor.userId, reaction: input.reaction }).onConflictDoNothing();
  }
}

export interface MatchComment {
  id: string;
  body: string;
  authorName: string;
  authorPlayerId: string | null;
  createdAt: Date;
  /** Whether the viewer may remove it (their own, or they are an organizer). */
  canRemove: boolean;
}

/** A match's live comments (oldest first) and reaction counts, as the viewer sees them. */
export async function getMatchSocial(db: DbExecutor, matchId: string, viewer: Actor) {
  // One query after the other: inside a transaction they share a single connection.
  const comments = await db
    .select({
      id: matchComments.id, body: matchComments.body, authorId: matchComments.authorId, createdAt: matchComments.createdAt,
      authorName: players.displayName, authorPlayerId: players.id,
    })
    .from(matchComments)
    .leftJoin(players, eq(players.userId, matchComments.authorId))
    .where(and(eq(matchComments.matchId, matchId), isNull(matchComments.removedAt)))
    .orderBy(asc(matchComments.createdAt));
  const reactions = await db
    .select({ userId: matchReactions.userId, reaction: matchReactions.reaction })
    .from(matchReactions)
    .where(eq(matchReactions.matchId, matchId));
  const moderator = can(viewer.role, "moderateComments");
  return {
    comments: comments.map(({ authorId, authorName, ...c }): MatchComment => ({
      ...c, authorName: authorName ?? "Someone", canRemove: moderator || authorId === viewer.userId,
    })),
    reactions: summarizeReactions(reactions, viewer.userId),
  };
}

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
