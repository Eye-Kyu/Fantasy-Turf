import { describe, expect, it } from "vitest";
import { SocialError } from "./errors";
import { early, goalInput, playTime, setupMatch } from "./match-test-utils";
import { exactPredictors, getGameweekPredictions, getPredictionTable, savePrediction } from "./predictions";
import { reconcileMatch, recordEvent } from "./scoring";
import { makeUser, withRollback } from "./test-utils";

describe("score predictions", () => {
  it("are open until kick-off, hidden from others until then, and scored once reconciled", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const fan = await makeUser(db, "Fan", "MANAGER");
      await savePrediction(db, fan.actor, { matchId: s.matchId, side1: 1, side2: 0 }, early);
      await savePrediction(db, fan.actor, { matchId: s.matchId, side1: 2, side2: 1 }, early); // changed
      await savePrediction(db, s.a1.actor, { matchId: s.matchId, side1: 3, side2: 0 }, early);
      await savePrediction(db, s.b1.actor, { matchId: s.matchId, side1: 0, side2: 2 }, early);
      await expect(savePrediction(db, fan.actor, { matchId: s.matchId, side1: 0, side2: 0 }, playTime)).rejects.toBeInstanceOf(SocialError);

      const before = await getGameweekPredictions(db, s.gameweek.id, fan.actor, early);
      expect(before.open).toBe(true);
      expect(before.matches[0]!.mine).toEqual({ side1: 2, side2: 1, points: null });
      expect(before.matches[0]!.everyone).toEqual([]);

      // Team A (side 1) wins 2-1.
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a2.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.b1.playerId), playTime);
      const live = await getGameweekPredictions(db, s.gameweek.id, fan.actor, playTime);
      expect(live.matches[0]!.everyone).toHaveLength(3);
      expect(live.matches[0]!.everyone.every((e) => e.points === null)).toBe(true);

      await reconcileMatch(db, s.organizer.actor, s.matchId, playTime);
      const after = await getGameweekPredictions(db, s.gameweek.id, fan.actor, playTime);
      expect(after.matches[0]!.score).toEqual({ side1: 2, side2: 1 });
      expect(after.matches[0]!.mine?.points).toBe(3);

      const table = await getPredictionTable(db, s.season.id);
      expect(table.map((r) => [r.name, r.points, r.exact])).toEqual([["Fan", 3, 1], ["A1", 1, 0], ["B1", 0, 0]]);
      expect((await exactPredictors(db, [s.matchId])).get(s.matchId)?.map((p) => p.name)).toEqual(["Fan"]);
    }));
});
