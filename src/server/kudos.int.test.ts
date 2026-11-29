import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { notifications } from "@/db/schema";
import { SocialError } from "./errors";
import { early, goalInput, kickoff, playTime, setupMatch } from "./match-test-utils";
import { getMatchProps, getPlayerProps, giveProps } from "./props";
import { recordEvent } from "./scoring";
import { castGoalVote, getGoalVoteView } from "./social";
import { makeUser, withRollback } from "./test-utils";

const afterClose = new Date(kickoff.getTime() + 49 * 3600_000);

describe("goal of the week", () => {
  it("lets anyone vote for a goal but their own, hides the count, and names the winner at the close", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const fan = await makeUser(db, "Fan", "MANAGER");
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.b1.playerId), playTime);
      const view = await getGoalVoteView(db, s.gameweek.id, fan.actor, playTime);
      expect(view.goals.map((g) => g.scorer.name)).toEqual(["A1", "B1"]);
      const a1Goal = view.goals[0]!.eventId;

      await expect(castGoalVote(db, fan.actor, { gameweekId: s.gameweek.id, eventId: a1Goal }, early)).rejects.toBeInstanceOf(SocialError);
      await expect(castGoalVote(db, s.a1.actor, { gameweekId: s.gameweek.id, eventId: a1Goal }, playTime)).rejects.toMatchObject({ code: "vote-own-goal" });
      await castGoalVote(db, fan.actor, { gameweekId: s.gameweek.id, eventId: a1Goal }, playTime);
      await castGoalVote(db, s.b2.actor, { gameweekId: s.gameweek.id, eventId: a1Goal }, playTime);
      expect((await getGoalVoteView(db, s.gameweek.id, fan.actor, playTime)).winners).toBeNull();

      const closed = await getGoalVoteView(db, s.gameweek.id, fan.actor, afterClose);
      expect(closed.winners).toMatchObject({ votes: 2, goals: [{ eventId: a1Goal }] });
    }));
});

describe("props", () => {
  it("go from a player to a teammate on the same side, once per match, and notify only on a change", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      await expect(giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.a2.playerId, tag: "WALL" }, early)).rejects.toMatchObject({ code: "props-closed" });
      await expect(giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.b1.playerId, tag: "WALL" }, playTime)).rejects.toMatchObject({ code: "props-not-teammate" });
      await expect(giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.a1.playerId, tag: "WALL" }, playTime)).rejects.toMatchObject({ code: "props-not-teammate" });
      await expect(giveProps(db, s.scorer.actor, { matchId: s.matchId, playerId: s.a2.playerId, tag: "WALL" }, playTime)).rejects.toMatchObject({ code: "props-not-played" });

      await giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.a2.playerId, tag: "ENGINE" }, playTime);
      await giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.a2.playerId, tag: "WALL" }, playTime); // changed: notifies again
      await giveProps(db, s.a1.actor, { matchId: s.matchId, playerId: s.a2.playerId, tag: "WALL" }, playTime); // same: silent
      await giveProps(db, s.b1.actor, { matchId: s.matchId, playerId: s.b2.playerId, tag: "MAGIC" }, playTime);

      const view = await getMatchProps(db, s.matchId, s.a1.actor, playTime);
      expect(view.teammates.map((t) => t.name)).toEqual(["A2"]);
      expect(view.mine).toEqual({ playerId: s.a2.playerId, tag: "WALL" });
      expect(view.given.map((g) => [g.name, g.tag, g.count])).toEqual([["A2", "WALL", 1], ["B2", "MAGIC", 1]]);
      expect(await getPlayerProps(db, s.a2.playerId)).toEqual([{ tag: "WALL", count: 1 }]);
      const pings = await db.select({ text: notifications.text }).from(notifications).where(eq(notifications.userId, s.a2.actor.userId));
      expect(pings.map((p) => p.text)).toEqual(expect.arrayContaining([expect.stringContaining("Engine"), expect.stringContaining("The Wall")]));
      expect(pings.filter((p) => p.text.includes("props"))).toHaveLength(2);
    }));
});
