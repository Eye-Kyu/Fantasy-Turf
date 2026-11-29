import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { miniLeagues } from "@/db/schema";
import { confirmAttendance } from "./calendar";
import { challengeDuel, listMyDuels, respondToDuel, settledDuels } from "./duels";
import { createSquad, getSquad } from "./fantasy";
import { createLeague, getLeagueTable, joinLeague, leaveLeague, listMyLeagues } from "./leagues";
import { early, goalInput, playTime, setupMatch } from "./match-test-utils";
import { lockGameweek, reconcileMatch, recordEvent } from "./scoring";
import { makeUser, withRollback } from "./test-utils";

type S = Awaited<ReturnType<typeof setupMatch>>;
type Db = Parameters<typeof setupMatch>[0];

/** Two managers with squads of the same eight players (default lineups differ by order). */
async function twoManagers(db: Db, s: S) {
  const extra = await Promise.all(["X1", "X2"].map((n) => makeUser(db, n, "MANAGER")));
  const eight = [s.a1, s.a2, s.b1, s.b2, s.scorer, s.organizer, ...extra].map((p) => p.playerId);
  const kim = await makeUser(db, "Kim", "MANAGER");
  const ola = await makeUser(db, "Ola", "MANAGER");
  await createSquad(db, kim.actor, { seasonId: s.season.id, playerIds: eight }, early);
  await createSquad(db, ola.actor, { seasonId: s.season.id, playerIds: [...eight].reverse() }, early);
  const kimSquad = (await getSquad(db, kim.actor.userId, s.season.id))!;
  const olaSquad = (await getSquad(db, ola.actor.userId, s.season.id))!;
  return { kim, ola, kimSquad, olaSquad };
}

describe("duels", () => {
  it("are challenged and answered before the deadline, once per pair, and settled by the fantasy points", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const { kim, ola, olaSquad, kimSquad } = await twoManagers(db, s);
      await expect(challengeDuel(db, kim.actor, { opponentSquadId: kimSquad.id }, early)).rejects.toMatchObject({ code: "duel-invalid" });
      const duelId = await challengeDuel(db, kim.actor, { opponentSquadId: olaSquad.id }, early);
      await expect(challengeDuel(db, ola.actor, { opponentSquadId: kimSquad.id }, early)).rejects.toMatchObject({ code: "duel-exists" });
      await expect(respondToDuel(db, kim.actor, { duelId, accept: true }, early)).rejects.toMatchObject({ code: "duel-not-yours" });
      await respondToDuel(db, ola.actor, { duelId, accept: true }, early);

      const pending = await listMyDuels(db, ola.actor, s.season.id, early);
      expect(pending).toMatchObject([{ status: "ACCEPTED", challenged: true, opponent: { name: "Kim" }, score: null, open: true }]);

      await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
      for (const p of [s.a1, s.a2, s.b1, s.b2]) await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
      await reconcileMatch(db, s.organizer.actor, s.matchId, playTime);
      await lockGameweek(db, s.organizer.actor, s.gameweek.id, playTime);

      const [done] = await listMyDuels(db, kim.actor, s.season.id, playTime);
      expect(done!.score?.final).toBe(true);
      expect(typeof done!.score?.mine).toBe("number");
      const feed = await settledDuels(db, { limit: 5 });
      expect(feed.find((d) => d.id === duelId)).toMatchObject({ challenger: { name: "Kim" }, opponent: { name: "Ola" } });
    }));

  it("can't be answered after the deadline", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const { kim, ola, olaSquad } = await twoManagers(db, s);
      const duelId = await challengeDuel(db, kim.actor, { opponentSquadId: olaSquad.id }, early);
      await expect(respondToDuel(db, ola.actor, { duelId, accept: true }, playTime)).rejects.toMatchObject({ code: "duel-closed" });
    }));
});

describe("mini-leagues", () => {
  it("are joined by code, private to members, handed on when the owner leaves and closed when empty", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const { kim, ola } = await twoManagers(db, s);
      const outsider = await makeUser(db, "Out", "MANAGER");
      const league = await createLeague(db, kim.actor, { name: "Saturday Lads" });
      expect(league.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
      await joinLeague(db, ola.actor, { code: league.code.toLowerCase() });
      await joinLeague(db, ola.actor, { code: league.code }); // twice is fine
      await expect(joinLeague(db, ola.actor, { code: "NOPE22" })).rejects.toMatchObject({ code: "league-not-found" });

      const { table, members } = await getLeagueTable(db, kim.actor, league.id);
      expect(members).toBe(2);
      expect(table.map((r) => r.userId).sort()).toEqual([kim.actor.userId, ola.actor.userId].sort());
      await expect(getLeagueTable(db, outsider.actor, league.id)).rejects.toMatchObject({ code: "league-not-member" });
      expect((await listMyLeagues(db, ola.actor.userId, s.season.id))[0]).toMatchObject({ name: "Saturday Lads", members: 2 });

      await leaveLeague(db, kim.actor, { leagueId: league.id });
      expect((await db.select().from(miniLeagues).where(eq(miniLeagues.id, league.id)))[0]?.ownerId).toBe(ola.actor.userId);
      await leaveLeague(db, ola.actor, { leagueId: league.id });
      expect(await db.select().from(miniLeagues).where(eq(miniLeagues.id, league.id))).toHaveLength(0);
    }));
});
