/**
 * Fantasy squads, weekly lineups and transfers.
 *
 * A squad is SQUAD.SIZE players bought within FANTASY_BUDGET at current prices. Each
 * gameweek's lineup starts as many players as that gameweek's format (4- to 6-a-side) and
 * benches the rest. Lineups are per gameweek and frozen when teams lock (the lineup
 * deadline equals the lock).
 *
 * Invariant that keeps copying safe: every squad change (createSquad, addPlayer,
 * transferPlayer, chips) first makes sure the open gameweek has a lineup, and creating any
 * lineup first creates the missing ones of earlier gameweeks. So when a gameweek's lineup
 * is created, the roster is still the one it had at that gameweek's lock, and the
 * previous gameweek's lineup is stored and can be copied.
 */
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import {
  fantasyChips, fantasyLineupPlayers, fantasyLineups, fantasySquadPlayers, fantasySquads, gameweeks, players, seasons, transfers,
} from "@/db/schema";
import { FANTASY_BUDGET, SQUAD, SQUAD_NAME, TRANSFERS_PER_GAMEWEEK } from "@/lib/constants";
import type { Chip, Kit } from "@/lib/domain";
import { fitLineup } from "@/lib/fantasy";
import { areTeamsLocked, teamsLockAt } from "@/lib/gameweek";
import { fromTenths, toTenths } from "@/lib/rating";
import type { Actor } from "./actor";
import { isUniqueViolation } from "./db-errors";
import { FantasyError } from "./errors";

export interface LineupEntry {
  playerId: string;
  slot: "STARTER" | "BENCH";
  benchOrder: number | null;
  isCaptain: boolean;
}

/** The gameweek fields lineup rules need. */
export interface LineupGameweek {
  id: string;
  seasonId: string;
  kickoffAt: Date;
  playersPerSide: number;
}

/** The newest season, which is the one fantasy is played in. */
export async function getCurrentSeason(db: DbExecutor) {
  const [season] = await db.select().from(seasons).orderBy(desc(seasons.startsOn)).limit(1);
  return season ?? null;
}

/** The first gameweek of the season whose lock has not passed: where changes apply. */
export async function getOpenGameweek(db: DbExecutor, seasonId: string, now = new Date()) {
  const upcoming = await db.select().from(gameweeks).where(eq(gameweeks.seasonId, seasonId)).orderBy(asc(gameweeks.kickoffAt));
  return upcoming.find((gameweek) => !areTeamsLocked(gameweek.kickoffAt, now)) ?? null;
}

/** A user's squad for a season, with its players and what they cost today. */
export async function getSquad(db: DbExecutor, userId: string, seasonId: string) {
  const [squad] = await db
    .select()
    .from(fantasySquads)
    .where(and(eq(fantasySquads.userId, userId), eq(fantasySquads.seasonId, seasonId)));
  if (!squad) return null;

  const members = await db
    .select({ id: players.id, displayName: players.displayName, price: players.price, rating: players.rating })
    .from(fantasySquadPlayers)
    .innerJoin(players, eq(players.id, fantasySquadPlayers.playerId))
    .where(eq(fantasySquadPlayers.squadId, squad.id))
    .orderBy(desc(players.price), asc(players.displayName));
  return { ...squad, bank: Number(squad.bank), players: members.map((m) => ({ ...m, price: Number(m.price) })) };
}

export async function requireSquad(db: DbExecutor, actor: Actor, seasonId: string) {
  const squad = await getSquad(db, actor.userId, seasonId);
  if (!squad) throw new FantasyError("no-squad", "You don't have a squad yet");
  return squad;
}

/** The chip a squad played on a gameweek, if any. */
export async function chipFor(db: DbExecutor, squadId: string, gameweekId: string): Promise<Chip | null> {
  const [row] = await db
    .select({ chip: fantasyChips.chip })
    .from(fantasyChips)
    .where(and(eq(fantasyChips.squadId, squadId), eq(fantasyChips.gameweekId, gameweekId)));
  return row?.chip ?? null;
}

/** Throws if a Free Hit is running this gameweek: the roster stays frozen until it ends. */
async function assertNoFreeHit(db: DbExecutor, squadId: string, gameweekId: string) {
  if ((await chipFor(db, squadId, gameweekId)) === "FREE_HIT") {
    throw new FantasyError("free-hit-active", "Your Free Hit is on: swap players for this week, or cancel it to change your squad");
  }
}

/** The roster, dearest first: the order a default lineup picks starters in. */
async function rosterIds(db: DbExecutor, squadId: string): Promise<string[]> {
  const rows = await db
    .select({ id: players.id })
    .from(fantasySquadPlayers)
    .innerJoin(players, eq(players.id, fantasySquadPlayers.playerId))
    .where(eq(fantasySquadPlayers.squadId, squadId))
    .orderBy(desc(players.price), asc(players.displayName));
  return rows.map((r) => r.id);
}

/** Everyone on the bench in roster order; fitLineup then starts the dearest. */
function benchAll(ids: readonly string[]): LineupEntry[] {
  return ids.map((playerId, i) => ({ playerId, slot: "BENCH", benchOrder: i + 1, isCaptain: false }));
}

/**
 * A copied lineup brought in line with the roster: players who left are dropped and new
 * ones join the end of the bench (fitLineup tidies up the order and the captain).
 */
function matchRoster(entries: readonly LineupEntry[], roster: readonly string[]): LineupEntry[] {
  const inRoster = new Set(roster);
  const kept = entries.filter((e) => inRoster.has(e.playerId));
  const present = new Set(kept.map((e) => e.playerId));
  const joined = roster.filter((id) => !present.has(id)).map((playerId, i) => ({ playerId, slot: "BENCH" as const, benchOrder: 1000 + i, isCaptain: false }));
  return [...kept, ...joined];
}

async function readLineup(db: DbExecutor, lineupId: string): Promise<LineupEntry[]> {
  return db
    .select({
      playerId: fantasyLineupPlayers.playerId,
      slot: fantasyLineupPlayers.slot,
      benchOrder: fantasyLineupPlayers.benchOrder,
      isCaptain: fantasyLineupPlayers.isCaptain,
    })
    .from(fantasyLineupPlayers)
    .where(eq(fantasyLineupPlayers.lineupId, lineupId));
}

export async function writeLineup(db: DbExecutor, squadId: string, gameweekId: string, entries: readonly LineupEntry[]) {
  const [lineup] = await db
    .insert(fantasyLineups)
    .values({ squadId, gameweekId })
    .onConflictDoUpdate({ target: [fantasyLineups.squadId, fantasyLineups.gameweekId], set: { points: null } })
    .returning({ id: fantasyLineups.id });
  await db.delete(fantasyLineupPlayers).where(eq(fantasyLineupPlayers.lineupId, lineup!.id));
  if (entries.length > 0) await db.insert(fantasyLineupPlayers).values(entries.map((entry) => ({ lineupId: lineup!.id, ...entry })));
}

/** Deletes a squad's lineup for a gameweek, so the next ensureLineup builds it afresh. */
export async function deleteLineup(db: DbExecutor, squadId: string, gameweekId: string) {
  await db.delete(fantasyLineups).where(and(eq(fantasyLineups.squadId, squadId), eq(fantasyLineups.gameweekId, gameweekId)));
}

/**
 * The lineup that applies to a gameweek without writing anything: the stored one, or else
 * a copy of the previous gameweek's, fitted to this gameweek's format. `stored` is the
 * lineup as saved (before fitting), or null if there is none yet.
 *
 * A Free Hit lineup is never copied: the week after one goes back to the latest lineup
 * before it, matched to the roster. An open gameweek's new lineup is matched to the roster
 * too, so a Free Hit cancelled after a transfer keeps the transfer.
 */
async function resolveLineup(db: DbExecutor, squadId: string, gameweek: LineupGameweek, now: Date) {
  const [existing] = await db
    .select({ id: fantasyLineups.id })
    .from(fantasyLineups)
    .where(and(eq(fantasyLineups.squadId, squadId), eq(fantasyLineups.gameweekId, gameweek.id)));
  if (existing) {
    const stored = await readLineup(db, existing.id);
    return { entries: fitLineup(stored, gameweek.playersPerSide), stored };
  }

  const earlier = await db
    .select({ id: fantasyLineups.id, chip: fantasyChips.chip })
    .from(fantasyLineups)
    .innerJoin(gameweeks, eq(gameweeks.id, fantasyLineups.gameweekId))
    .leftJoin(fantasyChips, and(eq(fantasyChips.squadId, fantasyLineups.squadId), eq(fantasyChips.gameweekId, fantasyLineups.gameweekId)))
    .where(and(eq(fantasyLineups.squadId, squadId), eq(gameweeks.seasonId, gameweek.seasonId), lt(gameweeks.kickoffAt, gameweek.kickoffAt)))
    .orderBy(desc(gameweeks.kickoffAt));
  const afterFreeHit = earlier[0]?.chip === "FREE_HIT";
  const base = earlier.find((lineup) => lineup.chip !== "FREE_HIT");
  const roster = await rosterIds(db, squadId);

  let entries: LineupEntry[];
  if (!base) entries = benchAll(roster);
  else if (afterFreeHit || !areTeamsLocked(gameweek.kickoffAt, now)) entries = matchRoster(await readLineup(db, base.id), roster);
  else entries = await readLineup(db, base.id);
  return { entries: fitLineup(entries, gameweek.playersPerSide), stored: null };
}

const sameLineup = (a: readonly LineupEntry[], b: readonly LineupEntry[]) => {
  const key = (entries: readonly LineupEntry[]) =>
    JSON.stringify([...entries].sort((x, y) => x.playerId.localeCompare(y.playerId)).map((e) => [e.playerId, e.slot, e.benchOrder, e.isCaptain]));
  return key(a) === key(b);
};

/** Stores the resolved lineup if it is new, or if fitting it to the format changed it. */
async function syncLineup(db: DbExecutor, squadId: string, gameweek: LineupGameweek, now: Date): Promise<LineupEntry[]> {
  const { entries, stored } = await resolveLineup(db, squadId, gameweek, now);
  if (!stored || !sameLineup(stored, entries)) await writeLineup(db, squadId, gameweek.id, entries);
  return entries;
}

/**
 * Makes sure the squad has a lineup for the gameweek, creating the missing lineups of
 * earlier gameweeks it should have scored first (see the invariant at the top).
 */
export async function ensureLineup(db: DbExecutor, squadId: string, gameweek: LineupGameweek, now = new Date()): Promise<LineupEntry[]> {
  const [squad] = await db.select({ createdAt: fantasySquads.createdAt }).from(fantasySquads).where(eq(fantasySquads.id, squadId));
  const missing = await db
    .select({ id: gameweeks.id, seasonId: gameweeks.seasonId, kickoffAt: gameweeks.kickoffAt, playersPerSide: gameweeks.playersPerSide })
    .from(gameweeks)
    .leftJoin(fantasyLineups, and(eq(fantasyLineups.gameweekId, gameweeks.id), eq(fantasyLineups.squadId, squadId)))
    .where(and(eq(gameweeks.seasonId, gameweek.seasonId), lt(gameweeks.kickoffAt, gameweek.kickoffAt), sql`${fantasyLineups.id} IS NULL`))
    .orderBy(asc(gameweeks.kickoffAt));
  for (const earlier of missing) {
    // Squads created after a lock score nothing for that gameweek, so they get no lineup.
    if (squad && squad.createdAt <= teamsLockAt(earlier.kickoffAt)) await syncLineup(db, squadId, earlier, now);
  }
  return syncLineup(db, squadId, gameweek, now);
}

/** The lineup that applies to a gameweek, for display; writes nothing. */
export async function getLineupForDisplay(
  db: DbExecutor,
  squad: { id: string },
  gameweekId: string,
  now = new Date(),
): Promise<LineupEntry[]> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) return [];
  return (await resolveLineup(db, squad.id, gameweek, now)).entries;
}

/**
 * Builds a squad of SQUAD.SIZE players within the budget. Needs a season; the first lineup
 * starts the dearest players and applies from the next open gameweek.
 */
export async function createSquad(
  db: DbExecutor,
  actor: Actor,
  input: { seasonId: string; playerIds: string[]; name?: string },
  now = new Date(),
): Promise<void> {
  const ids = [...new Set(input.playerIds)];
  const name = input.name ?? (await defaultSquadName(db, actor.userId));
  if (ids.length !== SQUAD.SIZE || input.playerIds.length !== SQUAD.SIZE) {
    throw new FantasyError("squad-invalid", `Pick exactly ${SQUAD.SIZE} different players`);
  }

  await db.transaction(async (tx) => {
    const [season] = await tx.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, input.seasonId));
    if (!season) throw new FantasyError("no-gameweek", "There is no season yet");

    const chosen = await tx.select({ id: players.id, price: players.price }).from(players).where(sql`${players.id} IN ${ids}`);
    if (chosen.length !== SQUAD.SIZE) throw new FantasyError("squad-invalid", "Some of those players don't exist");
    const cost = chosen.reduce((sum, p) => sum + toTenths(p.price), 0);
    if (cost > toTenths(FANTASY_BUDGET)) {
      throw new FantasyError("over-budget", `Over budget by ${fromTenths(cost - toTenths(FANTASY_BUDGET)).toFixed(1)}M`);
    }

    let squadId: string;
    try {
      // Nested transaction = savepoint, so a duplicate rolls back cleanly.
      [{ id: squadId }] = (await tx.transaction((inner) =>
        inner
          .insert(fantasySquads)
          .values({ userId: actor.userId, seasonId: input.seasonId, name, bank: fromTenths(toTenths(FANTASY_BUDGET) - cost).toFixed(1), createdAt: now })
          .returning({ id: fantasySquads.id }),
      )) as [{ id: string }];
    } catch (error) {
      if (isUniqueViolation(error)) throw new FantasyError("squad-exists", "You already have a squad this season");
      throw error;
    }
    await tx.insert(fantasySquadPlayers).values(ids.map((playerId) => ({ squadId, playerId })));

    const open = await getOpenGameweek(tx, input.seasonId, now);
    if (open) await ensureLineup(tx, squadId, open, now);
  });
}

/** "<display name> XI", cut to fit SQUAD_NAME.MAX: the name a squad gets when none is given. */
async function defaultSquadName(db: DbExecutor, userId: string): Promise<string> {
  const [player] = await db.select({ displayName: players.displayName }).from(players).where(eq(players.userId, userId));
  const base = (player?.displayName ?? "My").slice(0, SQUAD_NAME.MAX - 3).trim();
  return `${base} XI`;
}

/**
 * Renames a manager's squad and changes its kit (FPL-style identity). Allowed at any time:
 * it changes no points. Input is validated by squadIdentitySchema.
 */
export async function updateSquadIdentity(
  db: DbExecutor,
  actor: Actor,
  input: { seasonId: string; name: string; kit: Kit },
): Promise<void> {
  const squad = await requireSquad(db, actor, input.seasonId);
  await db
    .update(fantasySquads)
    .set({ name: input.name, kitPattern: input.kit.pattern, kitPrimary: input.kit.primary, kitSecondary: input.kit.secondary })
    .where(eq(fantasySquads.id, squad.id));
}

/**
 * Fills an empty place in a squad that has fewer than SQUAD.SIZE players (squads made when
 * the squad was smaller). Costs money but no transfer; the player joins the end of the
 * bench of the next open gameweek.
 */
export async function addPlayer(
  db: DbExecutor,
  actor: Actor,
  input: { seasonId: string; playerId: string },
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const squad = await requireSquad(tx, actor, input.seasonId);
    if (squad.players.length >= SQUAD.SIZE) throw new FantasyError("squad-full", "Your squad is full; use a transfer instead");
    const open = await getOpenGameweek(tx, input.seasonId, now);
    if (!open) throw new FantasyError("no-gameweek", "There is no upcoming gameweek to add a player for");
    await assertNoFreeHit(tx, squad.id, open.id);
    if (squad.players.some((p) => p.id === input.playerId)) throw new FantasyError("squad-invalid", "That player is already in your squad");

    const [incoming] = await tx.select({ id: players.id, price: players.price }).from(players).where(eq(players.id, input.playerId));
    if (!incoming) throw new FantasyError("squad-invalid", "No such player");
    const bank = toTenths(squad.bank) - toTenths(incoming.price);
    if (bank < 0) throw new FantasyError("over-budget", `You need ${fromTenths(-bank).toFixed(1)}M more for that player`);

    const entries = await ensureLineup(tx, squad.id, open, now);
    await tx.insert(fantasySquadPlayers).values({ squadId: squad.id, playerId: incoming.id });
    await tx.update(fantasySquads).set({ bank: fromTenths(bank).toFixed(1) }).where(eq(fantasySquads.id, squad.id));
    const joined: LineupEntry = { playerId: incoming.id, slot: "BENCH", benchOrder: entries.length + 1, isCaptain: false };
    await writeLineup(tx, squad.id, open.id, fitLineup([...entries, joined], open.playersPerSide));
  });
}

/**
 * Saves the lineup for a gameweek that has not locked: who starts (exactly the
 * gameweek's format, or everyone if the squad is still smaller), the bench order (first
 * entry comes on first) and the captain, who must be a starter. The players must be the
 * ones in this week's lineup (the roster, or the Free Hit picks).
 */
export async function setLineup(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; starterIds: string[]; benchIds: string[]; captainId: string },
  now = new Date(),
): Promise<void> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, input.gameweekId));
  if (!gameweek) throw new FantasyError("no-gameweek", "No such gameweek");
  if (areTeamsLocked(gameweek.kickoffAt, now)) throw new FantasyError("lineup-locked", "This gameweek has locked");
  const squad = await requireSquad(db, actor, gameweek.seasonId);

  const current = (await resolveLineup(db, squad.id, gameweek, now)).entries;
  const pool = new Set(current.map((e) => e.playerId));
  const chosen = [...input.starterIds, ...input.benchIds];
  if (
    input.starterIds.length !== Math.min(gameweek.playersPerSide, pool.size) ||
    chosen.length !== pool.size ||
    new Set(chosen).size !== pool.size ||
    !chosen.every((id) => pool.has(id)) ||
    !input.starterIds.includes(input.captainId)
  ) {
    throw new FantasyError("lineup-invalid", `Start ${gameweek.playersPerSide} players, bench the rest and captain a starter`);
  }

  await writeLineup(db, squad.id, gameweek.id, [
    ...input.starterIds.map((playerId) => ({ playerId, slot: "STARTER" as const, benchOrder: null, isCaptain: playerId === input.captainId })),
    ...input.benchIds.map((playerId, index) => ({ playerId, slot: "BENCH" as const, benchOrder: index + 1, isCaptain: false })),
  ]);
}

/**
 * Swaps one player for another: one transfer per gameweek, applied to the next open
 * gameweek. The outgoing player is sold and the incoming one bought at today's prices;
 * the lineup keeps the incoming player in the outgoing player's place. Not allowed while
 * a Free Hit is on.
 */
export async function transferPlayer(
  db: DbExecutor,
  actor: Actor,
  input: { seasonId: string; playerOutId: string; playerInId: string },
  now = new Date(),
): Promise<void> {
  await db.transaction(async (tx) => {
    const squad = await requireSquad(tx, actor, input.seasonId);
    const open = await getOpenGameweek(tx, input.seasonId, now);
    if (!open) throw new FantasyError("no-gameweek", "There is no upcoming gameweek to transfer for");
    await assertNoFreeHit(tx, squad.id, open.id);

    const outgoing = squad.players.find((p) => p.id === input.playerOutId);
    if (!outgoing || squad.players.some((p) => p.id === input.playerInId)) {
      throw new FantasyError("squad-invalid", "Pick a player from your squad to sell and one from outside it to buy");
    }
    const [incoming] = await tx.select({ id: players.id, price: players.price }).from(players).where(eq(players.id, input.playerInId));
    if (!incoming) throw new FantasyError("squad-invalid", "No such player");

    const bank = toTenths(squad.bank) + toTenths(outgoing.price) - toTenths(incoming.price);
    if (bank < 0) throw new FantasyError("over-budget", `You need ${fromTenths(-bank).toFixed(1)}M more for that transfer`);

    try {
      // Unique per squad and gameweek: this is what enforces the transfer limit.
      await tx.transaction((inner) =>
        inner.insert(transfers).values({ squadId: squad.id, gameweekId: open.id, playerOutId: outgoing.id, playerInId: incoming.id }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new FantasyError("transfer-used", `You can make ${TRANSFERS_PER_GAMEWEEK} transfer per gameweek`);
      }
      throw error;
    }

    // Copy the lineup first (while it still matches the old squad), then swap the player.
    const entries = await ensureLineup(tx, squad.id, open, now);
    await tx
      .update(fantasySquadPlayers)
      .set({ playerId: incoming.id })
      .where(and(eq(fantasySquadPlayers.squadId, squad.id), eq(fantasySquadPlayers.playerId, outgoing.id)));
    await tx.update(fantasySquads).set({ bank: fromTenths(bank).toFixed(1) }).where(eq(fantasySquads.id, squad.id));
    await writeLineup(tx, squad.id, open.id, entries.map((e) => (e.playerId === outgoing.id ? { ...e, playerId: incoming.id } : e)));
  });
}

/** Whether the squad has already used its transfer for the gameweek. */
export async function hasTransferFor(db: DbExecutor, squadId: string, gameweekId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: transfers.id })
    .from(transfers)
    .where(and(eq(transfers.squadId, squadId), eq(transfers.gameweekId, gameweekId)));
  return Boolean(row);
}

/** Players a manager could buy, dearest first. */
export async function listMarket(db: DbExecutor) {
  const rows = await db
    .select({ id: players.id, displayName: players.displayName, price: players.price, rating: players.rating, shortName: players.shortName })
    .from(players)
    .orderBy(desc(players.price), asc(players.displayName));
  return rows.map((row) => ({ ...row, price: Number(row.price) }));
}

/**
 * Freezes every squad's lineup for a gameweek whose lock has passed: squads that never
 * saved one copy their previous lineup, and saved ones are fitted to the final format.
 * Squads created after the lock are skipped.
 */
export async function freezeLineups(db: DbExecutor, gameweekId: string): Promise<void> {
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) return;
  const lockAt = teamsLockAt(gameweek.kickoffAt);

  const squads = await db
    .select({ id: fantasySquads.id, createdAt: fantasySquads.createdAt })
    .from(fantasySquads)
    .where(eq(fantasySquads.seasonId, gameweek.seasonId));
  for (const squad of squads) {
    if (squad.createdAt <= lockAt) await ensureLineup(db, squad.id, gameweek, lockAt);
  }
}
