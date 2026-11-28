import { describe, expect, it } from "vitest";
import { summarizeReactions, voteClosesAt, votePhase, voteWinners } from "./social";

const kickoff = new Date("2026-11-28T13:00:00Z");

describe("player of the week vote window", () => {
  it("opens at kick-off and closes 48 hours later", () => {
    expect(votePhase(kickoff, new Date("2026-11-28T12:59:59Z"))).toBe("before");
    expect(votePhase(kickoff, kickoff)).toBe("open");
    expect(votePhase(kickoff, new Date("2026-11-30T12:59:59Z"))).toBe("open");
    expect(voteClosesAt(kickoff)).toEqual(new Date("2026-11-30T13:00:00Z"));
    expect(votePhase(kickoff, voteClosesAt(kickoff))).toBe("closed");
  });
});

describe("voteWinners", () => {
  it("picks the player with most votes", () => {
    expect(voteWinners([{ playerId: "a" }, { playerId: "b" }, { playerId: "a" }])).toEqual({ playerIds: ["a"], votes: 2 });
  });

  it("returns null when nobody voted", () => {
    expect(voteWinners([])).toBeNull();
  });

  it("shares a tie", () => {
    expect(voteWinners([{ playerId: "b" }, { playerId: "a" }])).toEqual({ playerIds: ["a", "b"], votes: 1 });
  });
});

describe("summarizeReactions", () => {
  it("counts each reaction and marks the viewer's own", () => {
    const summary = summarizeReactions(
      [{ userId: "u1", reaction: "FIRE" }, { userId: "u2", reaction: "FIRE" }, { userId: "u2", reaction: "LAUGH" }],
      "u1",
    );
    expect(summary.find((r) => r.reaction === "FIRE")).toEqual({ reaction: "FIRE", count: 2, mine: true });
    expect(summary.find((r) => r.reaction === "LAUGH")).toEqual({ reaction: "LAUGH", count: 1, mine: false });
    expect(summary.find((r) => r.reaction === "GOAT")).toEqual({ reaction: "GOAT", count: 0, mine: false });
  });

  it("lists every reaction with zero counts when there are none", () => {
    expect(summarizeReactions([], "u1").every((r) => r.count === 0 && !r.mine)).toBe(true);
  });
});
