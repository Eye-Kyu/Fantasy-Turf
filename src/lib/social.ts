/**
 * Rules for the social features: match reactions and comments, and the player of the
 * week vote. Pure functions: callers pass `now` so tests stay deterministic.
 */
import { leaders } from "@/lib/awards";
import { SOCIAL } from "@/lib/constants";
import { REACTIONS, type Reaction } from "@/lib/domain";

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
