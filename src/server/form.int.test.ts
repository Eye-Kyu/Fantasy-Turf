import { describe, expect, it } from "vitest";
import { confirmAttendance } from "./calendar";
import { getPriceMoves, getRecentForm } from "./form";
import { goalInput, playTime, setupMatch as setup } from "./match-test-utils";
import { lockGameweek, reconcileMatch, recordEvent } from "./scoring";
import { withRollback } from "./test-utils";

describe("form and price moves", () => {
  it("shows nothing before a gameweek locks, then each player's points and who got dearer", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      expect((await getRecentForm(db, s.season.id)).gameweeks).toEqual([]);
      expect((await getPriceMoves(db, s.season.id)).gameweekNumber).toBeNull();

      for (const p of [s.a1, s.a2, s.b1, s.b2]) {
        await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
      }
      for (let i = 0; i < 4; i++) await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await reconcileMatch(db, s.organizer.actor, s.matchId, playTime);
      await lockGameweek(db, s.organizer.actor, s.gameweek.id, playTime);

      const recent = await getRecentForm(db, s.season.id);
      expect(recent.gameweeks).toEqual([1]);
      expect(recent.form.get(s.a1.playerId)).toEqual([4 * 2 + 1 + 2]); // four goals, the bonus, conceded none

      const moves = await getPriceMoves(db, s.season.id);
      expect(moves.gameweekNumber).toBe(1);
      expect(moves.risers[0]).toMatchObject({ playerId: s.a1.playerId });
      expect(moves.risers[0]!.after).toBeGreaterThan(moves.risers[0]!.before);
    }));
});
