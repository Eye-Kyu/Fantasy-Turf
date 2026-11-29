/**
 * Rules for the social features: match reactions and comments, and the player of the
 * week vote. Pure functions: callers pass `now` so tests stay deterministic.
 */
import { leaders } from "@/lib/awards";
import { SOCIAL } from "@/lib/constants";
import { type PropTag, REACTIONS, type Reaction, type SocialTarget } from "@/lib/domain";

/** What each props tag (src/lib/domain.ts) says, and its emoji. */
export const PROP_LABEL: Record<PropTag, { label: string; emoji: string }> = {
  WALL: { label: "The Wall", emoji: "🧱" },
  ENGINE: { label: "Engine", emoji: "⚙️" },
  MAGIC: { label: "Magic feet", emoji: "✨" },
  LEADER: { label: "Leader", emoji: "📣" },
  SNIPER: { label: "Sniper", emoji: "🎯" },
  VISION: { label: "Vision", emoji: "👀" },
};

/** How each reaction (src/lib/domain.ts) is drawn. */
export const REACTION_EMOJI: Record<Reaction, { emoji: string; label: string }> = {
  FIRE: { emoji: "🔥", label: "Fire" },
  GOAT: { emoji: "🐐", label: "Goat" },
  CLAP: { emoji: "👏", label: "Clap" },
  LAUGH: { emoji: "😂", label: "Laugh" },
  SHOCK: { emoji: "😱", label: "Shock" },
};

const MS_PER_HOUR = 60 * 60 * 1000;

/** When the player of the week vote closes. It opens at kick-off. */
export function voteClosesAt(kickoffAt: Date): Date {
  return new Date(kickoffAt.getTime() + SOCIAL.VOTE_WINDOW_HOURS * MS_PER_HOUR);
}

/** Where a gameweek's vote stands at `now`: not started, open, or closed (results shown). */
export function votePhase(kickoffAt: Date, now: Date): "before" | "open" | "closed" {
  if (now.getTime() < kickoffAt.getTime()) return "before";
  return now.getTime() < voteClosesAt(kickoffAt).getTime() ? "open" : "closed";
}

/**
 * The player(s) with the most votes, ties shared; null if nobody was voted for.
 *
 * @param votes one entry per voter: the player they picked.
 */
export function voteWinners(votes: readonly { playerId: string }[]): { playerIds: string[]; votes: number } | null {
  const counts = new Map<string, number>();
  for (const vote of votes) counts.set(vote.playerId, (counts.get(vote.playerId) ?? 0) + 1);
  const result = leaders([...counts.entries()], ([, count]) => count);
  return result ? { playerIds: result.items.map(([playerId]) => playerId).sort(), votes: result.value } : null;
}

/** Reaction counts for a match, plus which ones this viewer has left. Every reaction is listed, in order. */
export function summarizeReactions(
  rows: readonly { userId: string; reaction: Reaction }[],
  viewerUserId: string,
): { reaction: Reaction; count: number; mine: boolean }[] {
  return REACTIONS.map((reaction) => {
    const matching = rows.filter((row) => row.reaction === reaction);
    return { reaction, count: matching.length, mine: matching.some((row) => row.userId === viewerUserId) };
  });
}

/** Where a social target's conversation lives: the match or gameweek page, or the item's own page. */
export function targetHref(target: SocialTarget): string {
  if (target.type === "MATCH") return `/matches/${target.id}?tab=talk#talk`;
  if (target.type === "GAMEWEEK") return `/gameweeks/${target.id}#talk`;
  return `/talk/${target.type.toLowerCase()}/${target.id}`;
}

/** Someone who can be @mentioned, under every name people might type for them. */
export interface Mentionable {
  playerId: string;
  names: readonly string[];
}

/** A run of comment text, or a mention of a player (the text keeps the "@" as typed). */
export type CommentSegment = { text: string; playerId?: string };

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Splits a comment into plain text and @mentions. A mention is "@" at the start or after a
 * space or punctuation, followed by a player's name (case does not matter) that is not
 * followed by more letters, so "@Tony" in "@Tonyyy" is not a mention. The longest name
 * wins ("@Tony Blair" over "@Tony"), and a name shared by two players mentions nobody.
 */
export function mentionSegments(body: string, people: readonly Mentionable[]): CommentSegment[] {
  const owners = new Map<string, Set<string>>();
  for (const person of people) {
    for (const name of person.names) {
      const key = name.trim().toLowerCase();
      if (key) owners.set(key, (owners.get(key) ?? new Set()).add(person.playerId));
    }
  }
  const names = [...owners]
    .filter(([, ids]) => ids.size === 1)
    .map(([name, ids]) => ({ name, playerId: [...ids][0]! }))
    .sort((a, b) => b.name.length - a.name.length);

  const segments: CommentSegment[] = [];
  let text = "";
  let i = 0;
  while (i < body.length) {
    const startsMention = body[i] === "@" && (i === 0 || !WORD_CHAR.test(body[i - 1]!));
    const rest = startsMention ? body.slice(i + 1).toLowerCase() : "";
    const hit = startsMention
      ? names.find(({ name }) => rest.startsWith(name) && !WORD_CHAR.test(rest.charAt(name.length)))
      : undefined;
    if (hit) {
      if (text) segments.push({ text });
      text = "";
      segments.push({ text: body.slice(i, i + 1 + hit.name.length), playerId: hit.playerId });
      i += 1 + hit.name.length;
    } else {
      text += body[i];
      i += 1;
    }
  }
  if (text) segments.push({ text });
  return segments;
}

/** The players a comment mentions, each once. */
export function mentionedPlayerIds(body: string, people: readonly Mentionable[]): string[] {
  return [...new Set(mentionSegments(body, people).flatMap((s) => (s.playerId ? [s.playerId] : [])))];
}
