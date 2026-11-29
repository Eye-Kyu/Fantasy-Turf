import { describe, expect, it } from "vitest";
import { type FeedItem, feedItemKey, mergeFeed } from "./feed";

const person = { playerId: "p", name: "P" };
const goal = (id: string, iso: string): FeedItem => ({
  kind: "goal", at: new Date(iso), target: { type: "EVENT", id }, gameweekNumber: 1, matchId: "m", matchNumber: 1, scorer: person, assister: null,
});
const prices = (iso: string): FeedItem => ({ kind: "prices", at: new Date(iso), target: null, gameweekNumber: 2, risers: [], fallers: [] });

describe("mergeFeed", () => {
  it("merges sources newest first and stops at the limit", () => {
    const page = mergeFeed([[goal("a", "2026-11-28T14:00:00Z"), goal("b", "2026-11-28T12:00:00Z")], [prices("2026-11-28T13:00:00Z")]], 2);
    expect(page.items.map(feedItemKey)).toEqual(["goal-a", `prices-2-${new Date("2026-11-28T13:00:00Z").getTime()}`]);
    expect(page.nextBefore).toEqual(new Date("2026-11-28T13:00:00Z"));
  });

  it("has no next page when every source ran out", () => {
    const page = mergeFeed([[goal("a", "2026-11-28T14:00:00Z")], []], 5);
    expect(page.items).toHaveLength(1);
    expect(page.nextBefore).toBeNull();
  });

  it("keeps going when a source filled its limit, even if the page is not full", () => {
    expect(mergeFeed([[goal("a", "2026-11-28T14:00:00Z")]], 1).nextBefore).toEqual(new Date("2026-11-28T14:00:00Z"));
  });

  it("moves items that share the boundary moment to the next page instead of skipping them", () => {
    const lock = "2026-11-28T16:00:00Z";
    const bets = (): FeedItem => ({ kind: "bets", at: new Date(lock), target: null, gameweekNumber: 2, winners: [] });
    const page = mergeFeed([[goal("a", "2026-11-28T17:00:00Z")], [prices(lock)], [bets()]], 2);
    expect(page.items.map((i) => i.kind)).toEqual(["goal"]);
    expect(page.nextBefore).toEqual(new Date(new Date(lock).getTime() + 1));
  });

  it("splits a tie when a full source ends on it, too", () => {
    const page = mergeFeed([[goal("a", "2026-11-28T17:00:00Z"), goal("b", "2026-11-28T16:00:00Z")], [goal("c", "2026-11-28T16:00:00Z")]], 2);
    expect(page.items.map(feedItemKey)).toEqual(["goal-a"]);
  });

  it("is empty with nothing to show", () => {
    expect(mergeFeed([], 20)).toEqual({ items: [], nextBefore: null });
  });
});
