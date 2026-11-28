import { describe, expect, it } from "vitest";
import { type GameweekRecap, gameweekRecapText, recapHighlights, rsvpReminderText } from "./share";

const base: GameweekRecap = {
  gameweekNumber: 3,
  final: true,
  results: [{ matchNumber: 1, teams: [{ name: "Team A", goals: 4 }, { name: "Team B", goals: 2 }] }],
  topScorers: { names: ["Kamau"], value: 3 },
  topAssisters: { names: ["Pash", "tony"], value: 1 },
  topPoints: { names: ["Kamau"], value: 11 },
  playerOfWeek: { names: ["Kamau"], value: 5 },
  bestFantasy: { names: ["Fella"], value: 24 },
  finePoints: 3,
};

describe("gameweekRecapText", () => {
  it("lists the result and every highlight, player of the week first", () => {
    expect(gameweekRecapText(base, "https://example.com/gw")).toBe(
      [
        "🗞️ Gameweek 3 in review",
        "",
        "Team A 4 - 2 Team B",
        "",
        "• Player of the week: Kamau (5 votes)",
        "• Top scorer: Kamau (3 goals)",
        "• Top assists: Pash & tony (1 assist)",
        "• Most points: Kamau (11 pts)",
        "• Best fantasy squad: Fella (24 pts)",
        "• Fines: 3 pts deducted",
        "",
        "https://example.com/gw",
      ].join("\n"),
    );
  });

  it("marks a provisional recap and numbers several matches", () => {
    const text = gameweekRecapText({ ...base, final: false, results: [...base.results, { matchNumber: 2, teams: [{ name: "Team A", goals: 0 }, { name: "Team B", goals: 1 }] }] });
    expect(text).toContain("Gameweek 3 in review (provisional)");
    expect(text).toContain("Match 2: Team A 0 - 1 Team B");
  });

  it("leaves out empty categories, so a gameweek with nothing recorded is just the title", () => {
    const empty: GameweekRecap = { ...base, results: [], topScorers: null, topAssisters: null, topPoints: null, playerOfWeek: null, bestFantasy: null, finePoints: 0 };
    expect(recapHighlights(empty)).toEqual([]);
    expect(gameweekRecapText(empty)).toBe("🗞️ Gameweek 3 in review");
  });
});

describe("rsvpReminderText", () => {
  it("names who has not answered, and leaves the line out when everyone has", () => {
    const text = rsvpReminderText({ gameweekNumber: 5, closes: "Sat 5 Dec, 15:00", going: 7, missing: ["Gaucho", "Karanu"] });
    expect(text).toContain("RSVPs close Sat 5 Dec, 15:00");
    expect(text).toContain("7 going so far.");
    expect(text).toContain("Still to answer: Gaucho, Karanu");
    expect(rsvpReminderText({ gameweekNumber: 5, closes: "x", going: 9, missing: [] })).not.toContain("Still to answer");
  });
});
