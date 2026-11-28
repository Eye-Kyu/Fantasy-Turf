import { describe, expect, it } from "vitest";
import { captainHindsight, fitLineup, type LineupMember, type PlayerForm, scoreLineup } from "./fantasy";

const lineup = (captain = "s1"): LineupMember[] => [
  ...["s1", "s2", "s3", "s4"].map((playerId) => ({ playerId, slot: "STARTER" as const, benchOrder: null, isCaptain: playerId === captain })),
  { playerId: "b1", slot: "BENCH", benchOrder: 1, isCaptain: false },
  { playerId: "b2", slot: "BENCH", benchOrder: 2, isCaptain: false },
];
const played = (total: number, finePoints = 0): PlayerForm => ({ total, finePoints, played: true });
const absent = (finePoints = 0): PlayerForm => ({ total: -finePoints, finePoints, played: false });
const forms = (entries: Record<string, PlayerForm>) => new Map(Object.entries(entries));

describe("scoreLineup", () => {
  it("adds starters' points and doubles the captain's", () => {
    const result = scoreLineup(lineup(), forms({ s1: played(5), s2: played(2), s3: played(0), s4: played(1), b1: played(9) }));
    expect(result.total).toBe(5 * 2 + 2 + 0 + 1); // bench player who is not needed adds nothing
    expect(result.players.find((p) => p.playerId === "b1")?.role).toBe("unused");
  });

  it("subs in the first bench player who played for a starter who did not", () => {
    const result = scoreLineup(lineup(), forms({ s1: played(1), s2: absent(), s3: played(2), s4: played(2), b1: absent(), b2: played(4) }));
    expect(result.total).toBe(1 * 2 + 0 + 2 + 2 + 4);
    expect(result.players.find((p) => p.playerId === "b2")?.role).toBe("substitute");
  });

  it("uses bench order when both could come on, and each bench player only once", () => {
    const result = scoreLineup(
      lineup(),
      forms({ s1: played(0), s2: absent(), s3: absent(), s4: absent(), b1: played(3), b2: played(7) }),
    );
    expect(result.total).toBe(3 + 7); // two subs for three absent starters; the third slot stays empty
  });

  it("never replaces a starter who played, however poorly", () => {
    const result = scoreLineup(lineup(), forms({ s1: played(-3), s2: played(0), s3: played(0), s4: played(0), b1: played(10) }));
    expect(result.total).toBe(-6);
  });

  it("gives no captain bonus when the captain did not play", () => {
    const result = scoreLineup(lineup("s1"), forms({ s1: absent(), s2: played(2), s3: played(2), s4: played(2), b1: played(3) }));
    expect(result.total).toBe(2 + 2 + 2 + 3);
  });

  it("still deducts a no-show's fine, and a fined bench player who stays on the bench", () => {
    const result = scoreLineup(lineup(), forms({ s1: played(1), s2: absent(3), s3: played(0), s4: played(0), b1: absent(2), b2: played(4) }));
    expect(result.total).toBe(2 + -3 + 0 + 0 + 4 + -2); // b1 absent so b2 comes on; b1's fine still counts
  });

  it("treats players with no result as not having played", () => {
    expect(scoreLineup(lineup(), new Map()).total).toBe(0);
  });
});

describe("scoreLineup with chips", () => {
  const week = forms({ s1: played(4), s2: played(1), s3: absent(), s4: played(2), b1: played(3), b2: played(5, 1) });

  it("Triple Captain counts the captain three times", () => {
    expect(scoreLineup(lineup(), week, "TRIPLE_CAPTAIN").total).toBe(4 * 3 + 1 + 0 + 2 + 3 - 1); // b1 comes on; unused b2 still carries a 1-point fine
  });

  it("Bench Boost counts the whole bench and brings nobody on", () => {
    const result = scoreLineup(lineup(), week, "BENCH_BOOST");
    expect(result.total).toBe(4 * 2 + 1 + 0 + 2 + 3 + 5);
    expect(result.players.filter((p) => p.role === "boosted").map((p) => p.playerId)).toEqual(["b1", "b2"]);
    expect(result.players.some((p) => p.role === "substitute")).toBe(false);
  });

  it("Bench Boost still only deducts the fine of a bench player who did not play", () => {
    expect(scoreLineup(lineup(), forms({ b1: absent(2) }), "BENCH_BOOST").total).toBe(-2);
  });

  it("Free Hit scores like a normal week", () => {
    expect(scoreLineup(lineup(), week, "FREE_HIT").total).toBe(scoreLineup(lineup(), week).total);
  });
});

describe("fitLineup", () => {
  const eight = (captain = "s1"): LineupMember[] => [
    ...lineup(captain),
    { playerId: "b3", slot: "BENCH", benchOrder: 3, isCaptain: false },
    { playerId: "b4", slot: "BENCH", benchOrder: 4, isCaptain: false },
  ];
  const starters = (l: LineupMember[]) => l.filter((m) => m.slot === "STARTER").map((m) => m.playerId);
  const bench = (l: LineupMember[]) => l.filter((m) => m.slot === "BENCH").sort((a, b) => a.benchOrder! - b.benchOrder!).map((m) => m.playerId);

  it("leaves a lineup that already fits alone", () => {
    expect(fitLineup(eight(), 4)).toEqual(eight());
  });

  it("moves the bench up in order when the format grows", () => {
    const fitted = fitLineup(eight(), 6);
    expect(starters(fitted)).toEqual(["s1", "s2", "s3", "s4", "b1", "b2"]);
    expect(bench(fitted)).toEqual(["b3", "b4"]);
    expect(fitted.filter((m) => m.slot === "BENCH").map((m) => m.benchOrder)).toEqual([1, 2]);
  });

  it("drops the last starters to the end of the bench when it shrinks, never the captain", () => {
    const fitted = fitLineup(eight("s4"), 3);
    expect(starters(fitted)).toEqual(["s1", "s2", "s4"]);
    expect(bench(fitted)).toEqual(["b1", "b2", "b3", "b4", "s3"]);
    expect(fitted.find((m) => m.isCaptain)?.playerId).toBe("s4");
  });

  it("starts everyone in a squad that is still filling up", () => {
    const fitted = fitLineup(lineup(), 6);
    expect(starters(fitted)).toHaveLength(6);
    expect(bench(fitted)).toEqual([]);
  });

  it("names the first starter captain when no starter is", () => {
    const fitted = fitLineup(lineup("nobody"), 4);
    expect(fitted.filter((m) => m.isCaptain).map((m) => m.playerId)).toEqual(["s1"]);
  });
});

describe("captainHindsight", () => {
  const p = (playerId: string, points: number, captain = false) => ({ playerId, role: "starter" as const, points, captain });

  it("finds the starter who would have scored most as captain and what it would have added", () => {
    // The captain scored 3 (doubled to 6); x scored 7, so captaining x adds 7 - 3 = 4.
    expect(captainHindsight([p("c", 6, true), p("x", 7), p("y", 1)], 2)).toEqual({ bestPlayerId: "x", missed: 4 });
  });

  it("reports nothing missed when the captain was the best choice", () => {
    expect(captainHindsight([p("c", 10, true), p("x", 4)], 2)).toEqual({ bestPlayerId: "c", missed: 0 });
  });

  it("counts Triple Captain's extra multiplier", () => {
    expect(captainHindsight([p("c", 3, true), p("x", 5)], 3)).toEqual({ bestPlayerId: "x", missed: 8 });
  });
});
