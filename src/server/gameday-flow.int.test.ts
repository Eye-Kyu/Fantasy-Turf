/**
 * One whole game day through the services, in the order it happens on a Saturday:
 * RSVPs, sorting, a fantasy lineup, live scoring, attendance, reconciliation, the lock,
 * then points, fantasy standings and notifications. Each step's own rules are tested in
 * its own file; this checks they still add up end to end.
 */
import { describe, expect, it } from "vitest";
import { createGameweek, createSeason, setRsvp } from "./calendar";
import { createSquad, setLineup } from "./fantasy";
import { getFantasyLeaderboard } from "./fantasy-points";
import { getGameDayChecklist, markGoingAsAttended } from "./gameday";
import { early, kickoff, playTime } from "./match-test-utils";
import { listNotifications } from "./notifications";
import { getGameweekPoints } from "./points";
import { claimScoring, lockGameweek, reconcileMatch, recordEvent } from "./scoring";
import { assignPlayer, createMatch, getGameweekTeams } from "./teams";
import { makeUser, withRollback } from "./test-utils";

describe("a whole game day", () => {
  it("goes from RSVPs to final fantasy points", () =>
    withRollback(async (db) => {
      const organizer = await makeUser(db, "Organizer", "ORGANIZER");
      const scorer = await makeUser(db, "Scorer", "MANAGER");
      const fan = await makeUser(db, "Fan", "MANAGER");
      const season = await createSeason(db, organizer.actor, { name: `S${crypto.randomUUID().slice(0, 8)}`, startsOn: "2099-11-01" });
      const gameweek = await createGameweek(db, organizer.actor, { seasonId: season.id, kickoffAt: kickoff });
      const squad = [];
      for (let i = 0; i < 8; i++) squad.push(await makeUser(db, `P${i}`, "MANAGER"));

      // Thursday: everyone says Going; the organizer sorts two sides of four.
      for (const p of squad) await setRsvp(db, p.actor, { gameweekId: gameweek.id, playerId: p.playerId, status: "GOING" }, early);
      await createMatch(db, organizer.actor, gameweek.id, early);
      const [match] = await getGameweekTeams(db, gameweek.id);
      const [sideA, sideB] = match!.teams;
      for (const [i, p] of squad.entries()) {
        await assignPlayer(db, organizer.actor, { teamId: (i < 4 ? sideA : sideB)!.id, playerId: p.playerId }, early);
      }

      // Friday: a fan picks all eight and captains P0.
      const ids = squad.map((p) => p.playerId);
      await createSquad(db, fan.actor, { seasonId: season.id, playerIds: ids }, early);
      await setLineup(db, fan.actor, { gameweekId: gameweek.id, starterIds: [ids[0]!, ids[1]!, ids[4]!, ids[5]!], benchIds: [ids[2]!, ids[3]!, ids[6]!, ids[7]!], captainId: ids[0]! }, early);

      // Saturday: P0 scores, P1 assists; everyone turns up; the match is confirmed and locked.
      await claimScoring(db, scorer.actor, match!.id, playTime);
      const goal = "00000000-0000-4000-8000-00000000f10a";
      await recordEvent(db, scorer.actor, { matchId: match!.id, clientId: goal, type: "GOAL", playerId: ids[0]!, relatedClientId: null, occurredAt: playTime }, playTime);
      await recordEvent(db, scorer.actor, { matchId: match!.id, clientId: "00000000-0000-4000-8000-00000000f10b", type: "ASSIST", playerId: ids[1]!, relatedClientId: goal, occurredAt: playTime }, playTime);
      expect(await markGoingAsAttended(db, organizer.actor, gameweek.id)).toBe(8);
      await reconcileMatch(db, organizer.actor, match!.id, playTime);
      await lockGameweek(db, organizer.actor, gameweek.id, playTime);

      // Points: a goal is 2, an assist 1, and both sides conceded at most 2, so +2 each.
      const { rows, final } = await getGameweekPoints(db, gameweek.id);
      expect(final).toBe(true);
      const total = (playerId: string) => rows.find((r) => r.playerId === playerId)!.total;
      expect(total(ids[0]!)).toBe(4);
      expect(total(ids[1]!)).toBe(3);
      expect(total(ids[4]!)).toBe(2);

      // Fantasy: captain P0 doubled (8) + P1 (3) + P4 and P5 (2 each).
      const [standing] = await getFantasyLeaderboard(db, season.id);
      expect(standing).toMatchObject({ userId: fan.actor.userId, total: 15, lastGameweek: 15 });

      // Everyone hears the gameweek is final, and the checklist is all done.
      expect((await listNotifications(db, fan.actor.userId)).items.map((n) => n.kind)).toContain("gameweek-locked");
      expect((await getGameDayChecklist(db, gameweek.id, playTime)).every((s) => s.state === "done")).toBe(true);
    }));
});
