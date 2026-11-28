import { describe, expect, it } from "vitest";
import { confirmAttendance } from "./calendar";
import { goalInput, kickoff, playTime, setupMatch as setup } from "./match-test-utils";
import { getGameweekRecap } from "./recap";
import { recordEvent } from "./scoring";
import { castVote } from "./social";
import { withRollback } from "./test-utils";

const afterVote = new Date(kickoff.getTime() + 49 * 60 * 60 * 1000);

describe("gameweek recap", () => {
  it("gathers the result, top performers and the closed vote", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      for (const p of [s.a1, s.a2, s.b1, s.b2]) {
        await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
      }
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.b1.playerId), playTime);
      await castVote(db, s.b2.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId }, playTime);

      const recap = await getGameweekRecap(db, s.gameweek.id, afterVote);
      expect(recap).toMatchObject({
        gameweekNumber: 1,
        final: false,
        results: [{ matchNumber: 1, teams: [{ name: "Team A", goals: 2 }, { name: "Team B", goals: 1 }] }],
        topScorers: { names: ["A1"], value: 2 },
        topAssisters: null,
        playerOfWeek: { names: ["A1"], value: 1 },
        bestFantasy: null, // only once the gameweek is locked
        finePoints: 0,
      });
    }));

  it("keeps the vote out until it closes and is empty before anything happens", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const recap = await getGameweekRecap(db, s.gameweek.id, playTime);
      expect(recap).toMatchObject({ topScorers: null, topPoints: null, playerOfWeek: null, results: [{ teams: [{ goals: 0 }, { goals: 0 }] }] });
    }));
});
