import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { notifications } from "@/db/schema";
import { awardClosedVotes, getPlayerAchievements } from "./achievements";
import { confirmAttendance } from "./calendar";
import { early, goalInput, kickoff, playTime, setupMatch, uuid } from "./match-test-utils";
import { savePrediction } from "./predictions";
import { lockGameweek, reconcileMatch, recordEvent, setManOfTheMatch, voidEvent } from "./scoring";
import { castVote } from "./social";
import { makeUser, withRollback } from "./test-utils";

const kinds = async (db: Parameters<typeof getPlayerAchievements>[0], playerId: string) => (await getPlayerAchievements(db, playerId)).map((b) => b.kind).sort();

describe("achievements", () => {
  it("are awarded at the lock, announced, re-awarded after a correction, and player of the week when the vote closes", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const fan = await makeUser(db, "Fan", "MANAGER");
      await savePrediction(db, fan.actor, { matchId: s.matchId, side1: 3, side2: 0 }, early);
      const third = uuid();
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId, third), playTime);
      for (const p of [s.a1, s.a2, s.b1, s.b2]) {
        await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
      }
      await setManOfTheMatch(db, s.organizer.actor, s.matchId, s.a2.playerId);
      await reconcileMatch(db, s.organizer.actor, s.matchId, playTime);
      await lockGameweek(db, s.organizer.actor, s.gameweek.id, playTime);

      expect(await kinds(db, s.a1.playerId)).toEqual(["FIRST_GOAL", "HAT_TRICK"]);
      expect(await kinds(db, s.a2.playerId)).toEqual(["MOTM"]);
      expect(await kinds(db, fan.playerId)).toEqual(["PERFECT_PREDICTIONS"]);
      const told = await db.select({ text: notifications.text }).from(notifications).where(eq(notifications.userId, s.a1.actor.userId));
      expect(told.filter((n) => n.text.startsWith("New badge"))).toHaveLength(2);

      // An organizer takes the third goal off after the lock: no hat-trick, no perfect prediction.
      await voidEvent(db, s.organizer.actor, { matchId: s.matchId, clientId: third }, playTime);
      expect(await kinds(db, s.a1.playerId)).toEqual(["FIRST_GOAL"]);
      expect(await kinds(db, fan.playerId)).toEqual([]);
      const toldAgain = await db.select({ text: notifications.text }).from(notifications).where(eq(notifications.userId, s.a1.actor.userId));
      expect(toldAgain.filter((n) => n.text.startsWith("New badge"))).toHaveLength(2); // nothing new to announce

      await castVote(db, fan.actor, { gameweekId: s.gameweek.id, playerId: s.b1.playerId }, playTime);
      const closed = new Date(kickoff.getTime() + 49 * 3600_000);
      expect(await awardClosedVotes(db, closed)).toBeGreaterThanOrEqual(1);
      expect(await awardClosedVotes(db, closed)).toBe(0);
      expect(await kinds(db, s.b1.playerId)).toEqual(["POTW"]);
    }));
});
