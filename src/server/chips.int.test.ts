import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { fantasySquadPlayers, fantasySquads, players } from "@/db/schema";
import { confirmAttendance, createGameweek } from "./calendar";
import { cancelChip, freeHitSwap, getChipState, playChip } from "./chips";
import { addPlayer, createSquad, deleteLineup, getLineupForDisplay, getSquad, hasTransferFor, setLineup, transferPlayer } from "./fantasy";
import { getSquadScores } from "./fantasy-points";
import { early, goalInput, kickoff, playTime, setupMatch as setup } from "./match-test-utils";
import { getGameweekPoints } from "./points";
import { lockGameweek, reconcileMatch, recordEvent } from "./scoring";
import { setPlayersPerSide } from "./teams";
import { makeUser, withRollback } from "./test-utils";

type S = Awaited<ReturnType<typeof setup>>;
type Db = Parameters<typeof setup>[0];
const WEEK = 7 * 24 * 60 * 60 * 1000;

/** A manager with a full squad: the match's six people plus two more, 8.0M each. */
async function withSquad(db: Db, s: S) {
  const extra = await Promise.all(["X1", "X2"].map((n) => makeUser(db, n, "MANAGER")));
  const ids = [s.a1, s.a2, s.b1, s.b2, s.scorer, s.organizer, ...extra].map((p) => p.playerId);
  const manager = await makeUser(db, "Manager", "MANAGER");
  await createSquad(db, manager.actor, { seasonId: s.season.id, playerIds: ids }, early);
  const squad = async () => (await getSquad(db, manager.actor.userId, s.season.id))!;
  return { manager, ids, squad };
}

const starters = (lineup: { slot: string; playerId: string }[]) => lineup.filter((e) => e.slot === "STARTER").map((e) => e.playerId);

/** Everyone in the match turns up, a1 scores, and the gameweek locks. */
async function playAndLock(db: Db, s: S) {
  for (const p of [s.a1, s.a2, s.b1, s.b2]) {
    await confirmAttendance(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: p.playerId, attended: true });
  }
  await recordEvent(db, s.scorer.actor, goalInput(s.matchId, s.a1.playerId), playTime);
  await reconcileMatch(db, s.organizer.actor, s.matchId, playTime);
  await lockGameweek(db, s.organizer.actor, s.gameweek.id, playTime);
}

describe("lineups follow the gameweek's format", () => {
  it("starts as many players as the format", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager, ids, squad } = await withSquad(db, s);
      expect(starters(await getLineupForDisplay(db, await squad(), s.gameweek.id, early))).toHaveLength(4);

      await setPlayersPerSide(db, s.organizer.actor, { gameweekId: s.gameweek.id, playersPerSide: 6 }, early);
      const lineup = await getLineupForDisplay(db, await squad(), s.gameweek.id, early);
      expect(starters(lineup)).toHaveLength(6);
      expect(lineup.filter((e) => e.isCaptain)).toHaveLength(1);

      const input = { gameweekId: s.gameweek.id, starterIds: ids.slice(0, 4), benchIds: ids.slice(4), captainId: ids[0]! };
      await expect(setLineup(db, manager.actor, input, early)).rejects.toMatchObject({ code: "lineup-invalid" });
      await setLineup(db, manager.actor, { ...input, starterIds: ids.slice(0, 6), benchIds: ids.slice(6) }, early);
    }));

  it("lets an old six-player squad fill up without a transfer", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager, ids, squad } = await withSquad(db, s);
      // Make it look like a squad from before: six players, no lineup yet, 17M + 3M in the bank.
      const original = await squad();
      await db.delete(fantasySquadPlayers).where(inArray(fantasySquadPlayers.playerId, ids.slice(6)));
      await db.update(fantasySquads).set({ bank: "19.0" }).where(eq(fantasySquads.id, original.id));
      await deleteLineup(db, original.id, s.gameweek.id);

      for (const playerId of ids.slice(6)) await addPlayer(db, manager.actor, { seasonId: s.season.id, playerId }, early);
      const full = await squad();
      expect(full.players).toHaveLength(8);
      expect(full.bank).toBeCloseTo(3, 5);
      expect(await hasTransferFor(db, full.id, s.gameweek.id)).toBe(false);
      const lineup = await getLineupForDisplay(db, full, s.gameweek.id, early);
      expect(lineup).toHaveLength(8);
      expect(lineup.filter((e) => ids.slice(6).includes(e.playerId)).every((e) => e.slot === "BENCH")).toBe(true);

      const outsider = await makeUser(db, "Outsider", "MANAGER");
      await expect(addPlayer(db, manager.actor, { seasonId: s.season.id, playerId: outsider.playerId }, early)).rejects.toMatchObject({ code: "squad-full" });
    }));
});

describe("chips", () => {
  it("Triple Captain triples the captain, and each chip is played once a season", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager, ids, squad } = await withSquad(db, s);
      await setLineup(db, manager.actor, { gameweekId: s.gameweek.id, starterIds: ids.slice(0, 4), benchIds: ids.slice(4), captainId: s.a1.playerId }, early);
      await playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "TRIPLE_CAPTAIN" }, early);
      await expect(playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "BENCH_BOOST" }, early)).rejects.toMatchObject({ code: "chip-busy" });
      await playAndLock(db, s);

      const [score] = await getSquadScores(db, (await squad()).id);
      const a1 = (await getGameweekPoints(db, s.gameweek.id)).rows.find((r) => r.playerId === s.a1.playerId)!;
      expect(score?.chip).toBe("TRIPLE_CAPTAIN");
      expect(a1.total).toBeGreaterThan(0);
      expect(score?.players.find((p) => p.captain)?.points).toBe(a1.total * 3);

      const next = await createGameweek(db, s.organizer.actor, { seasonId: s.season.id, kickoffAt: new Date(kickoff.getTime() + WEEK) });
      await expect(playChip(db, manager.actor, { gameweekId: next.id, chip: "TRIPLE_CAPTAIN" }, playTime)).rejects.toMatchObject({ code: "chip-used" });
      await playChip(db, manager.actor, { gameweekId: next.id, chip: "BENCH_BOOST" }, playTime);
      expect((await getChipState(db, (await squad()).id, next.id)).active).toBe("BENCH_BOOST");
    }));

  it("can be cancelled until the deadline, not after", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager } = await withSquad(db, s);
      await playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "BENCH_BOOST" }, early);
      await cancelChip(db, manager.actor, { gameweekId: s.gameweek.id }, early);
      await playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "TRIPLE_CAPTAIN" }, early);
      await expect(cancelChip(db, manager.actor, { gameweekId: s.gameweek.id }, playTime)).rejects.toMatchObject({ code: "lineup-locked" });
    }));

  it("Free Hit swaps players for one week only, within the squad's value", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager, ids, squad } = await withSquad(db, s);
      const next = await createGameweek(db, s.organizer.actor, { seasonId: s.season.id, kickoffAt: new Date(kickoff.getTime() + WEEK) });
      const [cheap, dear] = await Promise.all(["Cheap", "Dear"].map((n) => makeUser(db, n, "MANAGER")));
      await db.update(players).set({ price: "15.0" }).where(eq(players.id, dear!.playerId));

      await playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "FREE_HIT" }, early);
      const transfer = { seasonId: s.season.id, playerOutId: ids[0]!, playerInId: cheap!.playerId };
      await expect(transferPlayer(db, manager.actor, transfer, early)).rejects.toMatchObject({ code: "free-hit-active" });

      await freeHitSwap(db, manager.actor, { gameweekId: s.gameweek.id, playerOutId: ids[0]!, playerInId: cheap!.playerId }, early);
      // The squad is worth 67M; swapping an 8.0M player for a 15.0M one would make the lineup 71M.
      await expect(
        freeHitSwap(db, manager.actor, { gameweekId: s.gameweek.id, playerOutId: ids[1]!, playerInId: dear!.playerId }, early),
      ).rejects.toMatchObject({ code: "over-budget" });

      const thisWeek = (await getLineupForDisplay(db, await squad(), s.gameweek.id, early)).map((e) => e.playerId);
      expect(thisWeek).toContain(cheap!.playerId);
      expect(thisWeek).not.toContain(ids[0]);
      expect((await squad()).players.map((p) => p.id)).toContain(ids[0]);

      // After the lock the next gameweek is back to the squad.
      const nextWeek = (await getLineupForDisplay(db, await squad(), next.id, playTime)).map((e) => e.playerId);
      expect(nextWeek.sort()).toEqual([...ids].sort());
    }));

  it("cancelling a Free Hit puts the squad back", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const { manager, ids, squad } = await withSquad(db, s);
      const outsider = await makeUser(db, "Outsider", "MANAGER");
      await playChip(db, manager.actor, { gameweekId: s.gameweek.id, chip: "FREE_HIT" }, early);
      await freeHitSwap(db, manager.actor, { gameweekId: s.gameweek.id, playerOutId: ids[0]!, playerInId: outsider.playerId }, early);
      await cancelChip(db, manager.actor, { gameweekId: s.gameweek.id }, early);
      const lineup = (await getLineupForDisplay(db, await squad(), s.gameweek.id, early)).map((e) => e.playerId);
      expect(lineup.sort()).toEqual([...ids].sort());
    }));
});
