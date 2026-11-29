/**
 * Props: after a match, each player gives one teammate from the same side a tag for how
 * they played ("The Wall", "Engine", ...). Open from kick-off until the vote window
 * closes; changeable until then. The tags collect on profiles. Social only.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { gameDayTeamPlayers, gameweeks, matches, players, props } from "@/db/schema";
import type { PropTag } from "@/lib/domain";
import { shirtName } from "@/lib/names";
import { PROP_LABEL, votePhase } from "@/lib/social";
import type { Actor } from "./actor";
import { NotFoundError, SocialError } from "./errors";
import { notifyPlayers } from "./notifications";

async function getMatchWindow(db: DbExecutor, matchId: string, now: Date) {
  const [match] = await db
    .select({ number: matches.number, kickoffAt: gameweeks.kickoffAt })
    .from(matches)
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .where(eq(matches.id, matchId));
  if (!match) throw new NotFoundError("Match");
  return { ...match, open: votePhase(match.kickoffAt, now) === "open" };
}

/** The user's player and team in a match, or null if they were not on a team in it. */
async function sideOf(db: DbExecutor, userId: string, matchId: string) {
  const [row] = await db
    .select({ playerId: players.id, teamId: gameDayTeamPlayers.gameDayTeamId, name: players.displayName })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(and(eq(gameDayTeamPlayers.matchId, matchId), eq(players.userId, userId)));
  return row ?? null;
}

async function teammatesOf(db: DbExecutor, matchId: string, teamId: string, excludePlayerId: string) {
  const rows = await db
    .select({ playerId: players.id, name: players.displayName })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(and(eq(gameDayTeamPlayers.matchId, matchId), eq(gameDayTeamPlayers.gameDayTeamId, teamId)))
    .orderBy(players.displayName);
  return rows.filter((r) => r.playerId !== excludePlayerId);
}

/**
 * Gives (or changes) the actor's props in a match. The teammate hears about it, but only
 * when something changed, so tapping the same tag twice sends nothing.
 *
 * @throws SocialError "props-closed" outside the window, "props-not-played" if the actor
 *   was not on a team in the match, "props-not-teammate" for anyone not on their side.
 */
export async function giveProps(db: DbExecutor, actor: Actor, input: { matchId: string; playerId: string; tag: PropTag }, now = new Date()): Promise<void> {
  const match = await getMatchWindow(db, input.matchId, now);
  if (!match.open) throw new SocialError("props-closed", "Props are open from kick-off for 48 hours");
  const giver = await sideOf(db, actor.userId, input.matchId);
  if (!giver) throw new SocialError("props-not-played", "Only players in the match can give props");
  const mates = await teammatesOf(db, input.matchId, giver.teamId, giver.playerId);
  if (!mates.some((m) => m.playerId === input.playerId)) throw new SocialError("props-not-teammate", "Props go to a teammate");

  const [before] = await db.select({ playerId: props.playerId, tag: props.tag }).from(props).where(and(eq(props.matchId, input.matchId), eq(props.giverId, actor.userId)));
  await db
    .insert(props)
    .values({ matchId: input.matchId, giverId: actor.userId, playerId: input.playerId, tag: input.tag, createdAt: now })
    .onConflictDoUpdate({ target: [props.matchId, props.giverId], set: { playerId: input.playerId, tag: input.tag, createdAt: now } });
  if (before?.playerId === input.playerId && before.tag === input.tag) return;
  const { label, emoji } = PROP_LABEL[input.tag];
  await notifyPlayers(db, [input.playerId], { kind: "props", text: `${shirtName(giver.name)} gave you props for match ${match.number}: ${emoji} ${label}`, href: `/matches/${input.matchId}#props` });
}

export interface MatchPropsView {
  open: boolean;
  /** Whom the viewer may give props to (empty if they did not play in the match). */
  teammates: { playerId: string; name: string }[];
  mine: { playerId: string; tag: PropTag } | null;
  /** Props given in this match, grouped by player and tag, most first. */
  given: { playerId: string; name: string; tag: PropTag; count: number }[];
}

/** A match's props as the viewer sees them. */
export async function getMatchProps(db: DbExecutor, matchId: string, viewer: Actor, now = new Date()): Promise<MatchPropsView> {
  const match = await getMatchWindow(db, matchId, now);
  const side = await sideOf(db, viewer.userId, matchId);
  const teammates = side ? await teammatesOf(db, matchId, side.teamId, side.playerId) : [];
  const [mine] = await db.select({ playerId: props.playerId, tag: props.tag }).from(props).where(and(eq(props.matchId, matchId), eq(props.giverId, viewer.userId)));
  const count = sql<number>`count(*)::int`;
  const given = await db
    .select({ playerId: props.playerId, name: players.displayName, tag: props.tag, count })
    .from(props)
    .innerJoin(players, eq(players.id, props.playerId))
    .where(eq(props.matchId, matchId))
    .groupBy(props.playerId, players.displayName, props.tag)
    .orderBy(desc(count), players.displayName);
  return { open: match.open, teammates, mine: mine ?? null, given };
}

/** Every tag a player has been given, most first: the badges on their profile. */
export async function getPlayerProps(db: DbExecutor, playerId: string): Promise<{ tag: PropTag; count: number }[]> {
  const count = sql<number>`count(*)::int`;
  return db.select({ tag: props.tag, count }).from(props).where(eq(props.playerId, playerId)).groupBy(props.tag).orderBy(desc(count));
}
