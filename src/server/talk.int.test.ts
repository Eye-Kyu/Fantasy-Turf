import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { matchEvents, notifications } from "@/db/schema";
import { NotFoundError } from "./errors";
import { goalInput, playTime, setupMatch as setup } from "./match-test-utils";
import { recordEvent } from "./scoring";
import { addComment, getTalk, getTalkSummaries, removeComment, targetKey, toggleReaction } from "./talk";
import { deleteMatch } from "./teams";
import { withRollback } from "./test-utils";
import type { DbExecutor } from "@/db/client";

const inbox = async (db: DbExecutor, userId: string) =>
  (await db.select({ kind: notifications.kind, text: notifications.text }).from(notifications).where(eq(notifications.userId, userId)));

describe("comments", () => {
  it("shows comments oldest first and lets the author or an organizer remove them", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const match = { type: "MATCH" as const, id: s.matchId };
      await addComment(db, s.a1.actor, { target: match, body: "What a game" });
      await addComment(db, s.b1.actor, { target: match, body: "Rematch next week" });

      const seenByA1 = await getTalk(db, match, s.a1.actor);
      expect(seenByA1.comments.map((c) => [c.authorName, c.body, c.canRemove])).toEqual([
        ["A1", "What a game", true],
        ["B1", "Rematch next week", false],
      ]);

      const b1Comment = seenByA1.comments[1]!.id;
      await expect(removeComment(db, s.a1.actor, b1Comment)).rejects.toMatchObject({ code: "comment-not-yours" });
      await removeComment(db, s.organizer.actor, b1Comment);
      await removeComment(db, s.organizer.actor, b1Comment); // twice is harmless
      expect((await getTalk(db, match, s.a1.actor)).comments).toHaveLength(1);
    }));

  it("tells the match's players and the thread, and a mentioned player that they were mentioned", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const match = { type: "MATCH" as const, id: s.matchId };
      await addComment(db, s.a1.actor, { target: match, body: "Great pass @B1" });

      expect(await inbox(db, s.b1.actor.userId)).toEqual([{ kind: "mention", text: "A1 mentioned you on match 1" }]);
      expect(await inbox(db, s.a2.actor.userId)).toEqual([{ kind: "comment", text: "A1 commented on match 1" }]);
      expect(await inbox(db, s.a1.actor.userId)).toEqual([]);
      // Someone outside the match hears about it once they are in the thread.
      await addComment(db, s.scorer.actor, { target: match, body: "Agreed" });
      await addComment(db, s.a2.actor, { target: match, body: "Next week then" });
      expect((await inbox(db, s.scorer.actor.userId)).map((n) => n.kind)).toEqual(["comment"]);

      const [first] = (await getTalk(db, match, s.a1.actor)).comments;
      expect(first!.segments).toEqual([{ text: "Great pass " }, { text: "@B1", playerId: s.b1.playerId }]);
    }));

  it("talks about a goal, telling its scorer, and refuses unknown targets", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const input = goalInput(s.matchId, s.a1.playerId);
      await recordEvent(db, s.scorer.actor, input, playTime);
      const [event] = await db.select({ id: matchEvents.id }).from(matchEvents).where(eq(matchEvents.clientId, input.clientId));
      const goal = { type: "EVENT" as const, id: event!.id };
      await addComment(db, s.b1.actor, { target: goal, body: "Lucky" });
      expect(await inbox(db, s.a1.actor.userId)).toEqual([{ kind: "comment", text: "B1 commented on A1's goal" }]);
      await expect(addComment(db, s.a1.actor, { target: { type: "EVENT", id: crypto.randomUUID() }, body: "hi" })).rejects.toBeInstanceOf(NotFoundError);
      await expect(toggleReaction(db, s.a1.actor, { target: { type: "MATCH", id: crypto.randomUUID() }, reaction: "FIRE" })).rejects.toBeInstanceOf(NotFoundError);
    }));
});

describe("reactions", () => {
  it("toggles a reaction on and off and counts per person, also in summaries", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const match = { type: "MATCH" as const, id: s.matchId };
      await toggleReaction(db, s.a1.actor, { target: match, reaction: "FIRE" });
      await toggleReaction(db, s.b1.actor, { target: match, reaction: "FIRE" });
      let fire = (await getTalk(db, match, s.a1.actor)).reactions.find((r) => r.reaction === "FIRE");
      expect(fire).toMatchObject({ count: 2, mine: true });

      await toggleReaction(db, s.a1.actor, { target: match, reaction: "FIRE" });
      fire = (await getTalk(db, match, s.a1.actor)).reactions.find((r) => r.reaction === "FIRE");
      expect(fire).toMatchObject({ count: 1, mine: false });

      await addComment(db, s.a1.actor, { target: match, body: "hi" });
      const summaries = await getTalkSummaries(db, [match], s.b1.actor);
      expect(summaries.get(targetKey(match))).toMatchObject({ comments: 1 });
      expect(summaries.get(targetKey(match))!.reactions.find((r) => r.reaction === "FIRE")).toMatchObject({ count: 1, mine: true });
      expect(await getTalkSummaries(db, [], s.b1.actor)).toEqual(new Map());
    }));

  it("goes away with a match deleted before the lock", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const match = { type: "MATCH" as const, id: s.matchId };
      await addComment(db, s.a1.actor, { target: match, body: "Who's in?" });
      await toggleReaction(db, s.a1.actor, { target: match, reaction: "GOAT" });
      await deleteMatch(db, s.organizer.actor, s.matchId, new Date("2099-11-28T09:00:00Z"));
      const summaries = await getTalkSummaries(db, [match], s.a1.actor);
      expect(summaries.get(targetKey(match))!.comments).toBe(0);
    }));
});
