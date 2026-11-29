import { describe, expect, it } from "vitest";
import { getFeed, getFeedItem } from "./feed";
import { createViolation, issueFine, listViolations } from "./fines";
import { goalInput, playTime, setupMatch as setup, uuid } from "./match-test-utils";
import { reconcileMatch, recordEvent, setManOfTheMatch } from "./scoring";
import { toggleReaction } from "./talk";
import { withRollback } from "./test-utils";

// The test match is in 2099, so the feed is read as if it were just after.
const now = new Date("2099-11-29T12:00:00Z");

describe("the feed", () => {
  it("shows goals with their assist, the result with the man of the match, and fines, newest first", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const goal = goalInput(s.matchId, s.a1.playerId);
      await recordEvent(db, s.scorer.actor, goal, playTime);
      await recordEvent(db, s.scorer.actor, { matchId: s.matchId, clientId: uuid(), type: "ASSIST", playerId: s.a2.playerId, relatedClientId: goal.clientId, occurredAt: playTime }, playTime);
      await setManOfTheMatch(db, s.organizer.actor, s.matchId, s.a1.playerId);
      await reconcileMatch(db, s.organizer.actor, s.matchId, new Date("2099-11-28T16:00:00Z"));
      await createViolation(db, s.organizer.actor, { name: "Feed test", defaultPoints: 1 });
      const violation = (await listViolations(db)).find((v) => v.name === "Feed test")!;
      await issueFine(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: s.b1.playerId, violationTypeId: violation.id });

      const { items } = await getFeed(db, s.b1.actor, { now });
      const ours = items.filter((i) => i.at.getUTCFullYear() >= 2099);
      expect(ours.map((i) => i.kind)).toEqual(["result", "goal"]);
      const [result, scored] = ours;
      expect(result).toMatchObject({ kind: "result", teams: [{ name: "Team A", goals: 1 }, { name: "Team B", goals: 0 }], motm: { playerId: s.a1.playerId } });
      expect(scored).toMatchObject({ kind: "goal", scorer: { name: "A1" }, assister: { name: "A2" }, talk: { comments: 0 } });
      // The fine was issued "now" (today), before the 2099 match, so it comes further down.
      expect(items.some((i) => i.kind === "fine" && i.player.playerId === s.b1.playerId)).toBe(true);
    }));

  it("finds the item behind a goal, with reactions, and nothing for an unknown one", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.b2.playerId), playTime);
      const { items } = await getFeed(db, s.a1.actor, { now });
      const goal = items.find((i) => i.kind === "goal" && i.scorer.playerId === s.b2.playerId)!;
      await toggleReaction(db, s.a1.actor, { target: goal.target!, reaction: "SHOCK" });

      const item = await getFeedItem(db, goal.target!, s.a1.actor);
      expect(item?.talk?.reactions.find((r) => r.reaction === "SHOCK")).toMatchObject({ count: 1, mine: true });
      expect(await getFeedItem(db, { type: "EVENT", id: crypto.randomUUID() }, s.a1.actor)).toBeNull();
    }));

  it("pages: the next page starts before the last item shown", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      const first = await getFeed(db, s.a1.actor, { now });
      const ourGoal = first.items.find((i) => i.kind === "goal" && i.at.getTime() === playTime.getTime());
      expect(ourGoal).toBeDefined();
      const older = await getFeed(db, s.a1.actor, { now, before: playTime });
      expect(older.items.every((i) => i.at < playTime)).toBe(true);
    }));
});
