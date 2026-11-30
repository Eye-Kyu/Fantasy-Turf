/**
 * The home feed: what happened in the league, newest first, gathered from goals, results,
 * fines, transfers, the player of the week, price moves, bet wins and badges. Each source is
 * loaded on its own (src/server/feed.ts); this file merges and pages them. Pure.
 */
import type { AchievementKind } from "@/lib/achievements";
import type { SocialTarget } from "@/lib/domain";

/** A player as the feed names them. */
export interface FeedPerson {
  playerId: string;
  name: string;
}

interface FeedBase {
  /** When it happened; the feed is ordered by this. */
  at: Date;
  /** What people react to and comment on, or null for items that are only news. */
  target: SocialTarget | null;
  gameweekNumber: number;
}

export type FeedItem = FeedBase &
  (
    | { kind: "goal"; matchId: string; matchNumber: number; scorer: FeedPerson; assister: FeedPerson | null }
    | { kind: "result"; matchId: string; matchNumber: number; teams: { name: string; goals: number }[]; motm: FeedPerson | null; calledIt: FeedPerson[] }
    | { kind: "fine"; player: FeedPerson; violation: string; points: number }
    | { kind: "transfer"; manager: FeedPerson; out: FeedPerson; in: FeedPerson }
    | { kind: "potw"; gameweekId: string; winners: FeedPerson[]; votes: number }
    | { kind: "gotw"; gameweekId: string; goals: { matchId: string; matchNumber: number; scorer: FeedPerson; assister: FeedPerson | null }[]; votes: number }
    | { kind: "prices"; risers: (FeedPerson & { change: number })[]; fallers: (FeedPerson & { change: number })[] }
    | { kind: "bets"; winners: (FeedPerson & { won: number })[] }
    | { kind: "achievement"; player: FeedPerson; achievement: AchievementKind }
    | { kind: "photo"; uploader: FeedPerson; uploaderUserId: string; caption: string | null; isGroupPhoto: boolean; tagged: FeedPerson[]; width: number; height: number }
    | { kind: "duel"; id: string; challenger: FeedPerson & { points: number }; opponent: FeedPerson & { points: number } }
  );

export type FeedKind = FeedItem["kind"];

/** A stable key for an item (React keys, anchors). */
export function feedItemKey(item: FeedItem): string {
  if (item.kind === "duel") return `duel-${item.id}`;
  return item.target ? `${item.kind}-${item.target.id}` : `${item.kind}-${item.gameweekNumber}-${item.at.getTime()}`;
}

/**
 * One page of the feed from several sources, each already newest first and cut at the
 * same `limit`. Returns the newest `limit` items and, when there may be more, the moment
 * to continue from (the next page asks for items strictly before it).
 *
 * A page never ends partway through items that share a moment (a gameweek's price moves
 * and bet winners are both stamped with its lock): those items move to the next page,
 * which starts just after that moment, so asking "strictly before" cannot skip any.
 */
export function mergeFeed(sources: readonly (readonly FeedItem[])[], limit: number): { items: FeedItem[]; nextBefore: Date | null } {
  const all = sources.flat().sort((a, b) => b.at.getTime() - a.at.getTime() || feedItemKey(a).localeCompare(feedItemKey(b)));
  const items = all.slice(0, limit);
  // A source that filled its limit may hold older items still, as may the merged overflow.
  const more = all.length > limit || sources.some((source) => source.length >= limit);
  if (!more || items.length === 0) return { items, nextBefore: null };

  const last = items.at(-1)!.at.getTime();
  const tieCut = all[limit]?.at.getTime() === last || sources.some((s) => s.length >= limit && s.at(-1)!.at.getTime() === last);
  const before = items.filter((item) => item.at.getTime() !== last);
  // Every item on the page sharing one moment (more than a page of them) is left as it is.
  if (!tieCut || before.length === 0) return { items, nextBefore: new Date(last) };
  return { items: before, nextBefore: new Date(last + 1) };
}
