/**
 * Talk: comments and reactions on any social target (a match, a goal, a transfer, a fine,
 * a gameweek), with @mentions. Any signed-in user may take part; none of it changes points,
 * ratings or bets.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { achievements, fantasySquads, fines, gameDayTeamPlayers, gameweeks, matchEvents, matches, players, socialComments, socialReactions, transfers } from "@/db/schema";
import { can } from "@/lib/auth/permissions";
import type { Reaction, SocialTarget } from "@/lib/domain";
import { shirtName } from "@/lib/names";
import { type CommentSegment, type Mentionable, mentionSegments, mentionedPlayerIds, summarizeReactions, targetHref } from "@/lib/social";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { notify } from "./notifications";
import { photoAudience } from "./photos";

const EVENT_NOUN = { GOAL: "goal", ASSIST: "assist", SAVE: "save", KEY_TACKLE: "tackle" } as const;

/**
 * What a target is called in a notification ("match 2", "Kariuki's goal") and whose it is:
 * the people who hear about a new comment on it besides the thread.
 *
 * @throws NotFoundError when the target does not exist.
 */
async function describeTarget(db: DbExecutor, target: SocialTarget): Promise<{ label: string; owners: (string | null)[] }> {
  switch (target.type) {
    case "MATCH": {
      const [match] = await db.select({ number: matches.number }).from(matches).where(eq(matches.id, target.id));
      if (!match) throw new NotFoundError("Match");
      const playing = await db
        .select({ userId: players.userId })
        .from(gameDayTeamPlayers)
        .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
        .where(eq(gameDayTeamPlayers.matchId, target.id));
      return { label: `match ${match.number}`, owners: playing.map((p) => p.userId) };
    }
    case "EVENT": {
      const [event] = await db
        .select({ type: matchEvents.type, userId: players.userId, name: players.displayName })
        .from(matchEvents)
        .innerJoin(players, eq(players.id, matchEvents.playerId))
        .where(eq(matchEvents.id, target.id));
      if (!event) throw new NotFoundError("Event");
      return { label: `${shirtName(event.name)}'s ${EVENT_NOUN[event.type]}`, owners: [event.userId] };
    }
    case "TRANSFER": {
      const [transfer] = await db
        .select({ userId: fantasySquads.userId })
        .from(transfers)
        .innerJoin(fantasySquads, eq(fantasySquads.id, transfers.squadId))
        .where(eq(transfers.id, target.id));
      if (!transfer) throw new NotFoundError("Transfer");
      return { label: "a transfer", owners: [transfer.userId] };
    }
    case "FINE": {
      const [fine] = await db
        .select({ userId: players.userId })
        .from(fines)
        .innerJoin(players, eq(players.id, fines.playerId))
        .where(eq(fines.id, target.id));
      if (!fine) throw new NotFoundError("Fine");
      return { label: "a fine", owners: [fine.userId] };
    }
    case "GAMEWEEK": {
      const [gameweek] = await db.select({ number: gameweeks.number }).from(gameweeks).where(eq(gameweeks.id, target.id));
      if (!gameweek) throw new NotFoundError("Gameweek");
      return { label: `Gameweek ${gameweek.number}`, owners: [] };
    }
    case "ACHIEVEMENT": {
      const [badge] = await db
        .select({ userId: players.userId, name: players.displayName })
        .from(achievements)
        .innerJoin(players, eq(players.id, achievements.playerId))
        .where(eq(achievements.id, target.id));
      if (!badge) throw new NotFoundError("Achievement");
      return { label: `${shirtName(badge.name)}'s badge`, owners: [badge.userId] };
    }
    case "PHOTO": {
      const photo = await photoAudience(db, target.id);
      if (!photo) throw new NotFoundError("Photo");
      return { label: "a game-day photo", owners: photo.owners };
    }
  }
}

const commentsOn = (target: SocialTarget) => and(eq(socialComments.targetType, target.type), eq(socialComments.targetId, target.id));
const reactionsOn = (target: SocialTarget) => and(eq(socialReactions.targetType, target.type), eq(socialReactions.targetId, target.id));

/** Everyone who can be @mentioned, under their display name, chosen short name and shirt name. */
export async function listMentionables(db: DbExecutor): Promise<(Mentionable & { displayName: string })[]> {
  const rows = await db
    .select({ playerId: players.id, displayName: players.displayName, shortName: players.shortName })
    .from(players)
    .orderBy(asc(players.displayName));
  return rows.map((row) => ({
    playerId: row.playerId,
    displayName: row.displayName,
    names: [...new Set([row.displayName, row.shortName, shirtName(row.displayName, row.shortName)])].filter((n): n is string => Boolean(n?.trim())),
  }));
}

/**
 * Adds a comment to a target as the actor. The body is already trimmed and length-checked
 * by the form schema. Mentioned players hear they were mentioned; the target's owners and
 * everyone already in the thread hear there is a new comment. Nobody hears about their own.
 */
export async function addComment(db: DbExecutor, actor: Actor, input: { target: SocialTarget; body: string }): Promise<void> {
  const { label, owners } = await describeTarget(db, input.target);
  await db.insert(socialComments).values({ targetType: input.target.type, targetId: input.target.id, authorId: actor.userId, body: input.body });

  const [author] = await db.select({ name: players.displayName }).from(players).where(eq(players.userId, actor.userId));
  const who = author?.name ?? "Someone";
  const href = targetHref(input.target);
  const mentioned = mentionedPlayerIds(input.body, await listMentionables(db));
  const mentionedUsers = mentioned.length === 0
    ? []
    : (await db.select({ userId: players.userId }).from(players).where(inArray(players.id, mentioned))).map((p) => p.userId);
  await notify(db, mentionedUsers.filter((id) => id !== actor.userId), { kind: "mention", text: `${who} mentioned you on ${label}`, href });

  const thread = await db.selectDistinct({ userId: socialComments.authorId }).from(socialComments).where(commentsOn(input.target));
  const audience = [...owners, ...thread.map((t) => t.userId)].filter((id) => id !== actor.userId && !mentionedUsers.includes(id));
  await notify(db, audience, { kind: "comment", text: `${who} commented on ${label}`, href });
}

/**
 * Hides a comment. Its author may remove it, and so may an organizer (moderation).
 * Removing twice is harmless.
 *
 * @throws SocialError("comment-not-yours") for anyone else.
 */
export async function removeComment(db: DbExecutor, actor: Actor, commentId: string, now = new Date()): Promise<void> {
  const [comment] = await db.select({ authorId: socialComments.authorId }).from(socialComments).where(eq(socialComments.id, commentId));
  if (!comment) throw new NotFoundError("Comment");
  if (comment.authorId !== actor.userId && !can(actor.role, "moderateComments")) {
    throw new SocialError("comment-not-yours", "Only the author or an organizer can remove a comment");
  }
  await db
    .update(socialComments)
    .set({ removedAt: now, removedById: actor.userId })
    .where(and(eq(socialComments.id, commentId), isNull(socialComments.removedAt)));
}

/** Adds the actor's reaction to a target, or takes it away if they had already left it. */
export async function toggleReaction(db: DbExecutor, actor: Actor, input: { target: SocialTarget; reaction: Reaction }): Promise<void> {
  await describeTarget(db, input.target);
  const mine = and(reactionsOn(input.target), eq(socialReactions.userId, actor.userId), eq(socialReactions.reaction, input.reaction));
  const removed = await db.delete(socialReactions).where(mine).returning({ reaction: socialReactions.reaction });
  if (removed.length === 0) {
    await db
      .insert(socialReactions)
      .values({ targetType: input.target.type, targetId: input.target.id, userId: actor.userId, reaction: input.reaction })
      .onConflictDoNothing();
  }
}

/** Drops a target's comments and reactions, for a target that is itself being deleted (a match before the lock). */
export async function deleteTalkFor(db: DbExecutor, target: SocialTarget): Promise<void> {
  await db.delete(socialComments).where(commentsOn(target));
  await db.delete(socialReactions).where(reactionsOn(target));
}

export interface TalkComment {
  id: string;
  body: string;
  /** The body split into text and @mentions, for drawing mentions as links. */
  segments: CommentSegment[];
  authorName: string;
  authorPlayerId: string | null;
  createdAt: Date;
  /** Whether the viewer may remove it (their own, or they are an organizer). */
  canRemove: boolean;
}

export type ReactionSummary = ReturnType<typeof summarizeReactions>;

export interface TalkView {
  comments: TalkComment[];
  reactions: ReactionSummary;
}

/** A target's live comments (oldest first) and reaction counts, as the viewer sees them. */
export async function getTalk(db: DbExecutor, target: SocialTarget, viewer: Actor): Promise<TalkView> {
  // One query after the other: inside a transaction they share a single connection.
  const comments = await db
    .select({
      id: socialComments.id, body: socialComments.body, authorId: socialComments.authorId, createdAt: socialComments.createdAt,
      authorName: players.displayName, authorPlayerId: players.id,
    })
    .from(socialComments)
    .leftJoin(players, eq(players.userId, socialComments.authorId))
    .where(and(commentsOn(target), isNull(socialComments.removedAt)))
    .orderBy(asc(socialComments.createdAt));
  const reactions = await db
    .select({ userId: socialReactions.userId, reaction: socialReactions.reaction })
    .from(socialReactions)
    .where(reactionsOn(target));
  const moderator = can(viewer.role, "moderateComments");
  const people = comments.length > 0 ? await listMentionables(db) : [];
  return {
    comments: comments.map(({ authorId, authorName, ...c }): TalkComment => ({
      ...c,
      segments: mentionSegments(c.body, people),
      authorName: authorName ?? "Someone",
      canRemove: moderator || authorId === viewer.userId,
    })),
    reactions: summarizeReactions(reactions, viewer.userId),
  };
}

/** The key of a target in the maps below. */
export const targetKey = (target: { type: string; id: string }) => `${target.type}:${target.id}`;

/** Reactions and comment counts for many targets at once (a feed), keyed by `targetKey`. */
export async function getTalkSummaries(
  db: DbExecutor,
  targets: readonly SocialTarget[],
  viewer: Actor,
): Promise<Map<string, { reactions: ReactionSummary; comments: number }>> {
  const result = new Map<string, { reactions: ReactionSummary; comments: number }>();
  if (targets.length === 0) return result;
  const ids = [...new Set(targets.map((t) => t.id))];
  const reactionRows = await db
    .select({ type: socialReactions.targetType, id: socialReactions.targetId, userId: socialReactions.userId, reaction: socialReactions.reaction })
    .from(socialReactions)
    .where(inArray(socialReactions.targetId, ids));
  const commentRows = await db
    .select({ type: socialComments.targetType, id: socialComments.targetId, count: sql<number>`count(*)::int` })
    .from(socialComments)
    .where(and(inArray(socialComments.targetId, ids), isNull(socialComments.removedAt)))
    .groupBy(socialComments.targetType, socialComments.targetId);
  const counts = new Map(commentRows.map((row) => [targetKey(row), row.count]));
  for (const target of targets) {
    const key = targetKey(target);
    const rows = reactionRows.filter((row) => targetKey(row) === key);
    result.set(key, { reactions: summarizeReactions(rows, viewer.userId), comments: counts.get(key) ?? 0 });
  }
  return result;
}
