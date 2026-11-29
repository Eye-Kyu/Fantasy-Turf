import { describe, expect, it } from "vitest";
import { achievementsForGameweek, type PlayerGameweekFigures } from "./achievements";

const base: PlayerGameweekFigures = {
  playerId: "p1", goalsByMatch: {}, careerGoalsBefore: 4, seasonGoals: 2, seasonAssists: 1, seasonAppearances: 3, streak: 2,
};
const run = (players: PlayerGameweekFigures[], extra: { motm?: { matchId: string; playerId: string }[]; perfect?: string[] } = {}) =>
  achievementsForGameweek({ seasonId: "s", gameweekId: "g", players, menOfTheMatch: extra.motm ?? [], perfectPredictors: extra.perfect ?? [] })
    .map((a) => `${a.playerId}:${a.kind}:${a.key}`);

describe("achievementsForGameweek", () => {
  it("earns nothing for an ordinary week", () => {
    expect(run([base])).toEqual([]);
  });

  it("marks a first goal and a hat-trick per match", () => {
    expect(run([{ ...base, careerGoalsBefore: 0, goalsByMatch: { m1: 3, m2: 1 } }])).toEqual(["p1:FIRST_GOAL:career", "p1:HAT_TRICK:m1"]);
  });

  it("reaches the season milestones at the threshold, keyed by season", () => {
    expect(run([{ ...base, seasonGoals: 10, seasonAssists: 10, streak: 5, seasonAppearances: 10 }])).toEqual([
      "p1:TEN_GOALS:s", "p1:TEN_ASSISTS:s", "p1:STREAK_5:s", "p1:TEN_APPEARANCES:s",
    ]);
    expect(run([{ ...base, seasonGoals: 9, streak: 4 }])).toEqual([]);
  });

  it("names men of the match and perfect predictors", () => {
    expect(run([], { motm: [{ matchId: "m1", playerId: "p2" }], perfect: ["p3"] })).toEqual(["p2:MOTM:m1", "p3:PERFECT_PREDICTIONS:g"]);
  });
});
