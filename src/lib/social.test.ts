import { describe, expect, it } from "vitest";
import { mentionSegments, mentionedPlayerIds, summarizeReactions, targetHref, voteClosesAt, votePhase, voteWinners } from "./social";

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

describe("mentions", () => {
  const people = [
    { playerId: "tony", names: ["Tony Blair", "Blair"] },
    { playerId: "tonyk", names: ["Tony"] },
    { playerId: "g1", names: ["Gaucho"] },
    { playerId: "j1", names: ["John"] },
    { playerId: "j2", names: ["John"] },
  ];

  it("finds mentions, longest name first, whatever the case", () => {
    expect(mentionSegments("Great ball @tony blair, and @Gaucho!", people)).toEqual([
      { text: "Great ball " },
      { text: "@tony blair", playerId: "tony" },
      { text: ", and " },
      { text: "@Gaucho", playerId: "g1" },
      { text: "!" },
    ]);
    expect(mentionedPlayerIds("@Tony and @Blair", people)).toEqual(["tonyk", "tony"]);
  });

  it("leaves plain text, emails, half names and shared names alone", () => {
    expect(mentionSegments("no mentions here", people)).toEqual([{ text: "no mentions here" }]);
    expect(mentionSegments("", people)).toEqual([]);
    expect(mentionedPlayerIds("mail me at a@gaucho.com", people)).toEqual([]);
    expect(mentionedPlayerIds("@Gauchos", people)).toEqual([]);
    expect(mentionedPlayerIds("@John was there", people)).toEqual([]);
  });

  it("counts a player once however often they are mentioned", () => {
    expect(mentionedPlayerIds("@Gaucho @gaucho", people)).toEqual(["g1"]);
  });
});

describe("targetHref", () => {
  it("sends match and gameweek talk to their pages and the rest to the item page", () => {
    expect(targetHref({ type: "MATCH", id: "m" })).toBe("/matches/m?tab=talk#talk");
    expect(targetHref({ type: "GAMEWEEK", id: "g" })).toBe("/gameweeks/g#talk");
    expect(targetHref({ type: "EVENT", id: "e" })).toBe("/talk/event/e");
  });
});
