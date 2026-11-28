import { describe, expect, it } from "vitest";
import { confirmAttendance } from "./calendar";
import { NotFoundError, SocialError } from "./errors";
import { kickoff, setupMatch as setup } from "./match-test-utils";
import { addComment, castVote, getMatchSocial, getVoteView, removeComment, toggleReaction } from "./social";
import { withRollback } from "./test-utils";

const duringVote = new Date(kickoff.getTime() + 60 * 60 * 1000);
const afterVote = new Date(kickoff.getTime() + 49 * 60 * 60 * 1000);

describe("match comments", () => {
  it("shows comments oldest first and lets the author or an organizer remove them", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await addComment(db, s.a1.actor, { matchId: s.matchId, body: "What a game" });
      await addComment(db, s.b1.actor, { matchId: s.matchId, body: "Rematch next week" });

      const seenByA1 = await getMatchSocial(db, s.matchId, s.a1.actor);
      expect(seenByA1.comments.map((c) => [c.authorName, c.body, c.canRemove])).toEqual([
        ["A1", "What a game", true],
        ["B1", "Rematch next week", false],
      ]);

      const b1Comment = seenByA1.comments[1]!.id;
      await expect(removeComment(db, s.a1.actor, b1Comment)).rejects.toMatchObject({ code: "comment-not-yours" });
      await removeComment(db, s.organizer.actor, b1Comment);
      await removeComment(db, s.organizer.actor, b1Comment); // twice is harmless
      expect((await getMatchSocial(db, s.matchId, s.a1.actor)).comments).toHaveLength(1);
    }));

  it("refuses an unknown match", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await expect(addComment(db, s.a1.actor, { matchId: crypto.randomUUID(), body: "hi" })).rejects.toBeInstanceOf(NotFoundError);
    }));
});

describe("match reactions", () => {
  it("toggles a reaction on and off and counts per person", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      await toggleReaction(db, s.a1.actor, { matchId: s.matchId, reaction: "FIRE" });
      await toggleReaction(db, s.b1.actor, { matchId: s.matchId, reaction: "FIRE" });
      let fire = (await getMatchSocial(db, s.matchId, s.a1.actor)).reactions.find((r) => r.reaction === "FIRE");
      expect(fire).toMatchObject({ count: 2, mine: true });

      await toggleReaction(db, s.a1.actor, { matchId: s.matchId, reaction: "FIRE" });
      fire = (await getMatchSocial(db, s.matchId, s.a1.actor)).reactions.find((r) => r.reaction === "FIRE");
      expect(fire).toMatchObject({ count: 1, mine: false });
    }));
});

describe("player of the week vote", () => {
  async function played(db: Parameters<typeof setup>[0]) {
    const s = await setup(db);
    for (const p of [s.a1, s.a2, s.b1]) {
      await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
    }
    return s;
  }

  it("only opens at kick-off, closes after the window, and hides the result until then", () =>
    withRollback(async (db) => {
      const s = await played(db);
      const vote = { gameweekId: s.gameweek.id, playerId: s.a2.playerId };
      await expect(castVote(db, s.a1.actor, vote, new Date(kickoff.getTime() - 1))).rejects.toMatchObject({ code: "vote-closed" });
      await castVote(db, s.a1.actor, vote, duringVote);
      await castVote(db, s.b1.actor, vote, duringVote);
      await castVote(db, s.scorer.actor, { gameweekId: s.gameweek.id, playerId: s.b1.playerId }, duringVote);
      await expect(castVote(db, s.a1.actor, vote, afterVote)).rejects.toMatchObject({ code: "vote-closed" });

      const open = await getVoteView(db, s.gameweek.id, s.a1.actor, duringVote);
      expect(open).toMatchObject({ phase: "open", myVote: s.a2.playerId, totalVotes: 3, winners: null });
      expect(open.candidates.map((c) => c.displayName)).toEqual(["A1", "A2", "B1"]);

      const closed = await getVoteView(db, s.gameweek.id, s.a1.actor, afterVote);
      expect(closed).toMatchObject({ phase: "closed", winners: { names: ["A2"], votes: 2 } });
    }));

  it("lets a voter change their vote, but not vote for themselves or a no-show", () =>
    withRollback(async (db) => {
      const s = await played(db);
      await castVote(db, s.a1.actor, { gameweekId: s.gameweek.id, playerId: s.a2.playerId }, duringVote);
      await castVote(db, s.a1.actor, { gameweekId: s.gameweek.id, playerId: s.b1.playerId }, duringVote);
      const view = await getVoteView(db, s.gameweek.id, s.a1.actor, duringVote);
      expect(view).toMatchObject({ myVote: s.b1.playerId, totalVotes: 1 });

      await expect(castVote(db, s.a1.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId }, duringVote)).rejects.toMatchObject({ code: "vote-self" });
      // B2 was on a team but never marked as attended.
      await expect(castVote(db, s.a1.actor, { gameweekId: s.gameweek.id, playerId: s.b2.playerId }, duringVote)).rejects.toBeInstanceOf(SocialError);
    }));

  it("has no winner when nobody voted", () =>
    withRollback(async (db) => {
      const s = await played(db);
      expect((await getVoteView(db, s.gameweek.id, s.a1.actor, afterVote)).winners).toBeNull();
    }));
});
