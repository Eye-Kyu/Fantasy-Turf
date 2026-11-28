import { describe, expect, it } from "vitest";
import { confirmAttendance, listAttendance, listAttendanceAudit, setRsvp } from "./calendar";
import { ForbiddenError } from "./errors";
import { getGameDayChecklist, markGoingAsAttended } from "./gameday";
import { early, goalInput, playTime, setupMatch as setup } from "./match-test-utils";
import { recordEvent } from "./scoring";
import { withRollback } from "./test-utils";

describe("game day", () => {
  it("marks everyone going as here in one pass, audited, and refuses managers", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await expect(markGoingAsAttended(db, s.a1.actor, s.gameweek.id)).rejects.toBeInstanceOf(ForbiddenError);
      expect(await markGoingAsAttended(db, s.organizer.actor, s.gameweek.id)).toBe(4);
      expect((await listAttendance(db, s.gameweek.id)).filter((p) => p.attended)).toHaveLength(4);
      expect(await markGoingAsAttended(db, s.organizer.actor, s.gameweek.id)).toBe(0); // nothing left to mark
      const audit = await listAttendanceAudit(db, s.gameweek.id);
      expect(audit).toHaveLength(4);
      expect(audit[0]).toMatchObject({ field: "ATTENDED", before: "ABSENT", after: "ATTENDED" });
    }));

  it("audits an organizer's RSVP and attendance changes, but not a player's own RSVP", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await setRsvp(db, s.a1.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId, status: "NOT_GOING" }, early);
      expect(await listAttendanceAudit(db, s.gameweek.id)).toHaveLength(0);

      await setRsvp(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId, status: "GOING" }, playTime);
      await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId, attended: true });
      await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId, attended: true }); // no change, no row
      const audit = await listAttendanceAudit(db, s.gameweek.id);
      expect(audit.map((r) => [r.field, r.before, r.after])).toEqual(expect.arrayContaining([["RSVP", "NOT_GOING", "GOING"], ["ATTENDED", "ABSENT", "ATTENDED"]]));
      expect(audit).toHaveLength(2);
    }));

  it("walks the checklist from teams to scoring", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      let steps = await getGameDayChecklist(db, s.gameweek.id, early);
      expect(steps.find((x) => x.state === "now")?.key).toBe("lock");
      steps = await getGameDayChecklist(db, s.gameweek.id, playTime);
      expect(steps.find((x) => x.state === "now")?.key).toBe("score");
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      steps = await getGameDayChecklist(db, s.gameweek.id, playTime);
      expect(steps.find((x) => x.state === "now")?.key).toBe("attendance");
      expect(steps.filter((x) => x.state === "done").map((x) => x.key)).toEqual(["rsvps", "teams", "lock", "score"]);
    }));
});
