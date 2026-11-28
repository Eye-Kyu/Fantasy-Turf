/**
 * Fantasy chips: Triple Captain, Bench Boost and Free Hit (what each does to the score is
 * in scoreLineup, src/lib/fantasy.ts). Each chip is played once per season, at most one
 * per gameweek, on the open gameweek only, and can be cancelled until the deadline. The
 * database enforces both limits (unique constraints on fantasy_chips).
 *
 * Free Hit: for that one gameweek the manager may swap any lineup player for anyone else,
 * as long as the lineup costs no more than the squad is worth (players at today's prices
 * plus the bank). The roster is untouched, normal transfers wait, and the next gameweek
 * goes back to the squad as it was (see resolveLineup in ./fantasy).
 */
import { and, asc, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fantasyChips, gameweeks, players } from "@/db/schema";
import type { Chip } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { toTenths } from "@/lib/rating";
import type { Actor } from "./actor";
import { isUniqueViolation } from "./db-errors";
import { FantasyError } from "./errors";
import { chipFor, deleteLineup, ensureLineup, getOpenGameweek, requireSquad, writeLineup } from "./fantasy";

export interface ChipState {
  /** The chip played on the open gameweek, if any. */
  active: Chip | null;
  /** Chips already played this season, with the gameweek number each was played on. */
  used: { chip: Chip; gameweekId: string; gameweekNumber: number }[];
}

/** Which chips a squad has played this season and which one is on for the open gameweek. */
export async function getChipState(db: DbExecutor, squadId: string, openGameweekId: string | null): Promise<ChipState> {
  const used = await db
    .select({ chip: fantasyChips.chip, gameweekId: fantasyChips.gameweekId, gameweekNumber: gameweeks.number })
    .from(fantasyChips)
    .innerJoin(gameweeks, eq(gameweeks.id, fantasyChips.gameweekId))
    .where(eq(fantasyChips.squadId, squadId))
    .orderBy(asc(gameweeks.kickoffAt));
  return { active: used.find((u) => u.gameweekId === openGameweekId)?.chip ?? null, used };
}

/** The squad and the gameweek a chip action is for; the gameweek must be the open one. */
async function chipContext(db: DbExecutor, actor: Actor, gameweekId: string, now: Date) {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new FantasyError("no-gameweek", "No such gameweek");
  if (areTeamsLocked(gameweek.kickoffAt, now)) throw new FantasyError("lineup-locked", "This gameweek has locked");
  const open = await getOpenGameweek(db, gameweek.seasonId, now);
  if (open?.id !== gameweek.id) throw new FantasyError("no-gameweek", "Chips are played on the next gameweek only");
  const squad = await requireSquad(db, actor, gameweek.seasonId);
  return { gameweek, squad };
}

/** Plays a chip on the open gameweek. */
export async function playChip(db: DbExecutor, actor: Actor, input: { gameweekId: string; chip: Chip }, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const { gameweek, squad } = await chipContext(tx, actor, input.gameweekId, now);
    const { used } = await getChipState(tx, squad.id, gameweek.id);
    if (used.some((u) => u.chip === input.chip)) throw new FantasyError("chip-used", "You've already played that chip this season");
    if (used.some((u) => u.gameweekId === gameweek.id)) throw new FantasyError("chip-busy", "You can play one chip per gameweek");

    // The Free Hit lineup starts as this week's normal lineup, so store that first.
    await ensureLineup(tx, squad.id, gameweek, now);
    try {
      await tx.transaction((inner) => inner.insert(fantasyChips).values({ squadId: squad.id, gameweekId: gameweek.id, chip: input.chip }));
    } catch (error) {
      // A second request racing this one.
      if (isUniqueViolation(error)) throw new FantasyError("chip-busy", "You can play one chip per gameweek");
      throw error;
    }
  });
}

/**
 * Cancels the chip played on the open gameweek, so it can be played later. Cancelling a
 * Free Hit throws away its picks: the lineup is rebuilt from the squad, as the previous
 * gameweek left it.
 */
export async function cancelChip(db: DbExecutor, actor: Actor, input: { gameweekId: string }, now = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const { gameweek, squad } = await chipContext(tx, actor, input.gameweekId, now);
    const [removed] = await tx
      .delete(fantasyChips)
      .where(and(eq(fantasyChips.squadId, squad.id), eq(fantasyChips.gameweekId, gameweek.id)))
      .returning({ chip: fantasyChips.chip });
    if (!removed) throw new FantasyError("no-chip", "No chip is played this gameweek");
    if (removed.chip === "FREE_HIT") {
      await deleteLineup(tx, squad.id, gameweek.id);
      await ensureLineup(tx, squad.id, gameweek, now);
    }
  });
}

/**
 * With a Free Hit on, swaps a lineup player for anyone outside it, for this gameweek only.
 * The newcomer takes the outgoing player's place (and the armband, if they had it).
 */
export async function freeHitSwap(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; playerOutId: string; playerInId: string },
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const { gameweek, squad } = await chipContext(tx, actor, input.gameweekId, now);
    if ((await chipFor(tx, squad.id, gameweek.id)) !== "FREE_HIT") throw new FantasyError("no-free-hit", "Play your Free Hit first");

    const entries = await ensureLineup(tx, squad.id, gameweek, now);
    if (!entries.some((e) => e.playerId === input.playerOutId) || entries.some((e) => e.playerId === input.playerInId)) {
      throw new FantasyError("squad-invalid", "Pick a player from this week's lineup to drop and one from outside it to bring in");
    }
    const swapped = entries.map((e) => (e.playerId === input.playerOutId ? { ...e, playerId: input.playerInId } : e));

    const ids = swapped.map((e) => e.playerId);
    const prices = await tx.select({ id: players.id, price: players.price }).from(players).where(sql`${players.id} IN ${ids}`);
    if (prices.length !== ids.length) throw new FantasyError("squad-invalid", "No such player");
    const lineupCost = prices.reduce((sum, p) => sum + toTenths(p.price), 0);
    const squadValue = squad.players.reduce((sum, p) => sum + toTenths(p.price), 0) + toTenths(squad.bank);
    if (lineupCost > squadValue) throw new FantasyError("over-budget", "That lineup costs more than your squad is worth");

    await writeLineup(tx, squad.id, gameweek.id, swapped);
  });
}
