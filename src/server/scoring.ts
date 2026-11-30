/**
 * Live scoring, voiding, audit logging, reconciliation and the gameweek lock.
 *
 * Integrity rules (see "Data capture and integrity" in CLAUDE.md):
 * - nobody scores or reconciles a match they play in;
 * - only the claimed live scorer (or an organizer) records events;
 * - events are voided, never deleted, and every change writes an audit row;
 * - once the gameweek is locked only organizers may change events, audited as OVERRIDE.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { bets, eventAuditLogs, gameDayTeamPlayers, gameDayTeams, gameweeks, matchEvents, matches, players, users } from "@/db/schema";
import { can } from "@/lib/auth/permissions";
import type { EventType } from "@/lib/domain";
import { areTeamsLocked } from "@/lib/gameweek";
import { nairobiDate, parseNairobiDateTime } from "@/lib/time";
import type { EventView, ScoringOp } from "@/lib/match-events";
import { type Actor, assertCan } from "./actor";
import { InvalidFineError, NotFoundError, ScoringError } from "./errors";
import { issueFine, voidMatchFine } from "./fines";
import { settleGameweekBets } from "./betting";
import { refreshAfterCorrection } from "./corrections";
import { applyGameweekRatings } from "./ratings";
import { notify } from "./notifications";
import { awardGameweekAchievements } from "./achievements";

type AuditAction = "CREATE" | "VOID" | "EDIT" | "OVERRIDE";

async function loadContext(db: DbExecutor, matchId: string) {
  const [row] = await db
    .select({ match: matches, gameweek: gameweeks })
    .from(matches)
    .innerJoin(gameweeks, eq(gameweeks.id, matches.gameweekId))
    .where(eq(matches.id, matchId));
  if (!row) throw new NotFoundError("Match");

  const members = await db
    .select({ playerId: gameDayTeamPlayers.playerId, teamId: gameDayTeamPlayers.gameDayTeamId, userId: players.userId })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(eq(gameDayTeamPlayers.matchId, matchId));
  return {
    ...row,
    teamOfPlayer: new Map(members.map((m) => [m.playerId, m.teamId])),
    userIdsPlaying: new Set(members.flatMap((m) => (m.userId ? [m.userId] : []))),
  };
}
type Context = Awaited<ReturnType<typeof loadContext>>;

/** Throws unless the actor may score this match right now. Returns whether it is an override. */
function assertCanScore(ctx: Context, actor: Actor, now: Date): { override: boolean } {
  if (!areTeamsLocked(ctx.gameweek.kickoffAt, now)) {
    throw new ScoringError("not-open", "Scoring opens when teams lock, 3 hours before kick-off");
  }
  if (ctx.userIdsPlaying.has(actor.userId)) throw new ScoringError("playing", "You play in this match");

  const isOrganizer = can(actor.role, "reconcileMatches");
  if (ctx.gameweek.lockedAt) {
    if (!isOrganizer) throw new ScoringError("locked", "This gameweek is locked");
    return { override: true };
  }
  if (ctx.match.liveScorerId !== actor.userId && !isOrganizer) {
    throw new ScoringError("not-scorer", "You are not the live scorer for this match");
  }
  return { override: false };
}

async function audit(
  db: DbExecutor,
  eventId: string,
  actorId: string,
  action: AuditAction,
  override: boolean,
  before: unknown,
  after: unknown,
) {
  await db
    .insert(eventAuditLogs)
    .values({ eventId, actorId, action: override ? "OVERRIDE" : action, before: before ?? null, after: after ?? null });
}

/** A change to a reconciled (but unlocked) match must be reviewed again. */
async function reopenReconciliation(db: DbExecutor, ctx: Context) {
  if (ctx.match.reconciledAt && !ctx.gameweek.lockedAt) {
    await db.update(matches).set({ reconciledAt: null, reconciledById: null }).where(eq(matches.id, ctx.match.id));
  }
}

/** Becomes the live scorer. Organizers may take over from someone else. */
export async function claimScoring(db: DbExecutor, actor: Actor, matchId: string, now = new Date()) {
  const ctx = await loadContext(db, matchId);
  if (!areTeamsLocked(ctx.gameweek.kickoffAt, now)) throw new ScoringError("not-open", "Scoring opens when teams lock");
  if (ctx.userIdsPlaying.has(actor.userId)) throw new ScoringError("playing", "You play in this match");
  if (ctx.match.liveScorerId && ctx.match.liveScorerId !== actor.userId && !can(actor.role, "reconcileMatches")) {
    throw new ScoringError("scorer-taken", "Someone else is already scoring this match");
  }
  await db.update(matches).set({ liveScorerId: actor.userId }).where(eq(matches.id, matchId));
}

export async function releaseScoring(db: DbExecutor, actor: Actor, matchId: string) {
  const ctx = await loadContext(db, matchId);
  if (ctx.match.liveScorerId !== actor.userId && !can(actor.role, "reconcileMatches")) {
    throw new ScoringError("not-scorer", "You are not the live scorer for this match");
  }
  await db.update(matches).set({ liveScorerId: null }).where(eq(matches.id, matchId));
}

async function findEvent(db: DbExecutor, matchId: string, clientId: string) {
  const [event] = await db
    .select()
    .from(matchEvents)
    .where(and(eq(matchEvents.matchId, matchId), eq(matchEvents.clientId, clientId)));
  return event;
}

/**
 * Records one event. Safe to retry: an event whose clientId is already stored is
 * ignored, so a flaky connection cannot double-count a goal.
 */
async function recordEventUnit(
  db: DbExecutor,
  actor: Actor,
  input: {
    matchId: string;
    clientId: string;
    type: EventType;
    playerId: string;
    relatedClientId: string | null;
    occurredAt: Date;
  },
  now = new Date(),
): Promise<void> {
  const ctx = await loadContext(db, input.matchId);
  const { override } = assertCanScore(ctx, actor, now);

  if (await findEvent(db, input.matchId, input.clientId)) return;

  const teamId = ctx.teamOfPlayer.get(input.playerId);
  if (!teamId) throw new ScoringError("invalid-event", "That player is not on a team in this match");

  let relatedEventId: string | null = null;
  if (input.type === "ASSIST") {
    const goal = input.relatedClientId ? await findEvent(db, input.matchId, input.relatedClientId) : undefined;
    if (!goal || goal.type !== "GOAL" || goal.voidedAt) throw new ScoringError("invalid-event", "An assist needs a goal");
    if (goal.gameDayTeamId !== teamId) throw new ScoringError("invalid-event", "The assist must come from the scorer's team");
    if (goal.playerId === input.playerId) throw new ScoringError("invalid-event", "A player cannot assist their own goal");
    const [existing] = await db
      .select({ id: matchEvents.id })
      .from(matchEvents)
      .where(and(eq(matchEvents.relatedEventId, goal.id), eq(matchEvents.type, "ASSIST"), sql`${matchEvents.voidedAt} IS NULL`));
    if (existing) throw new ScoringError("invalid-event", "That goal already has an assist");
    relatedEventId = goal.id;
  } else if (input.relatedClientId) {
    throw new ScoringError("invalid-event", "Only an assist links to a goal");
  }

  const occurredAt = input.occurredAt > now ? now : input.occurredAt; // a phone clock can run fast
  const [event] = await db
    .insert(matchEvents)
    .values({
      clientId: input.clientId,
      matchId: input.matchId,
      gameDayTeamId: teamId,
      playerId: input.playerId,
      type: input.type,
      relatedEventId,
      occurredAt,
    })
    .returning();
  await audit(db, event!.id, actor.userId, "CREATE", override, null, { type: event!.type, playerId: event!.playerId, teamId });
  await reopenReconciliation(db, ctx);
  if (override) await refreshAfterCorrection(db, ctx.gameweek.id);
}

/** Voids an event (and, for a goal, its assist). Voiding twice is harmless. */
async function voidEventUnit(
  db: DbExecutor,
  actor: Actor,
  input: { matchId: string; clientId: string },
  now = new Date(),
): Promise<void> {
  const ctx = await loadContext(db, input.matchId);
  const { override } = assertCanScore(ctx, actor, now);

  const event = await findEvent(db, input.matchId, input.clientId);
  if (!event) throw new ScoringError("invalid-event", "No such event");

  const targets = await db
    .select()
    .from(matchEvents)
    .where(sql`(${matchEvents.id} = ${event.id} OR ${matchEvents.relatedEventId} = ${event.id}) AND ${matchEvents.voidedAt} IS NULL`);
  for (const target of targets) {
    await db.update(matchEvents).set({ voidedAt: now }).where(eq(matchEvents.id, target.id));
    await audit(db, target.id, actor.userId, "VOID", override, { voided: false }, { voided: true });
  }
  if (targets.length > 0) await reopenReconciliation(db, ctx);
  if (override && targets.length > 0) await refreshAfterCorrection(db, ctx.gameweek.id);
}

/**
 * Corrects who an event belongs to (reconciliation). Organizers only; the new player
 * must be on the same team, so the score never changes by accident.
 */
async function changeEventPlayerUnit(
  db: DbExecutor,
  actor: Actor,
  input: { matchId: string; clientId: string; playerId: string },
  now = new Date(),
): Promise<void> {
  assertCan(actor, "reconcileMatches");
  const ctx = await loadContext(db, input.matchId);
  const { override } = assertCanScore(ctx, actor, now);

  const event = await findEvent(db, input.matchId, input.clientId);
  if (!event || event.voidedAt) throw new ScoringError("invalid-event", "No such event");
  if (ctx.teamOfPlayer.get(input.playerId) !== event.gameDayTeamId) {
    throw new ScoringError("invalid-event", "Pick a player from the same team");
  }
  if (event.type === "ASSIST" && event.relatedEventId) {
    const [goal] = await db.select({ playerId: matchEvents.playerId }).from(matchEvents).where(eq(matchEvents.id, event.relatedEventId));
    if (goal?.playerId === input.playerId) throw new ScoringError("invalid-event", "A player cannot assist their own goal");
  }
  if (event.type === "GOAL") {
    const [assist] = await db
      .select({ playerId: matchEvents.playerId })
      .from(matchEvents)
      .where(and(eq(matchEvents.relatedEventId, event.id), sql`${matchEvents.voidedAt} IS NULL`));
    if (assist?.playerId === input.playerId) throw new ScoringError("invalid-event", "The scorer cannot also be the assist");
  }

  await db.update(matchEvents).set({ playerId: input.playerId }).where(eq(matchEvents.id, event.id));
  await audit(db, event.id, actor.userId, "EDIT", override, { playerId: event.playerId }, { playerId: input.playerId });
  await reopenReconciliation(db, ctx);
  if (override) await refreshAfterCorrection(db, ctx.gameweek.id);
}

// The public versions run inside one transaction so an event and its audit row are
// stored together or not at all.
type RecordInput = Parameters<typeof recordEventUnit>[2];
type VoidInput = Parameters<typeof voidEventUnit>[2];
type ChangePlayerInput = Parameters<typeof changeEventPlayerUnit>[2];

export function recordEvent(db: DbExecutor, actor: Actor, input: RecordInput, now = new Date()): Promise<void> {
  return db.transaction((tx) => recordEventUnit(tx, actor, input, now));
}

export function voidEvent(db: DbExecutor, actor: Actor, input: VoidInput, now = new Date()): Promise<void> {
  return db.transaction((tx) => voidEventUnit(tx, actor, input, now));
}

export function changeEventPlayer(db: DbExecutor, actor: Actor, input: ChangePlayerInput, now = new Date()): Promise<void> {
  return db.transaction((tx) => changeEventPlayerUnit(tx, actor, input, now));
}

/**
 * Adds an event the live scorer missed, during reconciliation. Organizers only (the same
 * rule as reviewing the log), and never in a match they play in. An assist takes its goal's
 * time; a goal, save or tackle takes the given Nairobi clock time on game day, or kick-off.
 * Goes through recordEvent, so it is audited, reopens reconciliation, and after the lock is
 * an audited override that re-rates the gameweek.
 */
export async function addMissedEvent(
  db: DbExecutor,
  actor: Actor,
  input: { matchId: string; type: EventType; playerId: string; goalClientId?: string; time?: string },
  now = new Date(),
): Promise<void> {
  assertCan(actor, "reconcileMatches");
  const ctx = await loadContext(db, input.matchId);
  let occurredAt = ctx.gameweek.kickoffAt;
  if (input.type === "ASSIST") {
    const goal = input.goalClientId ? await findEvent(db, input.matchId, input.goalClientId) : undefined;
    if (!goal) throw new ScoringError("invalid-event", "An assist needs a goal");
    occurredAt = goal.occurredAt;
  } else if (input.time) {
    occurredAt = parseNairobiDateTime(`${nairobiDate(ctx.gameweek.kickoffAt)}T${input.time}`) ?? occurredAt;
  }
  await recordEvent(db, actor, {
    matchId: input.matchId,
    clientId: crypto.randomUUID(),
    type: input.type,
    playerId: input.playerId,
    relatedClientId: input.type === "ASSIST" ? (input.goalClientId ?? null) : null,
    occurredAt,
  }, now);
}

/**
 * A fine queued on the scoring screen: organizers only, under the same rules as scoring this
 * match (not one they play in), for a player on a team in it, at the catalog's points.
 * Resending the same client id changes nothing.
 */
async function fineFromScoring(
  db: DbExecutor,
  actor: Actor,
  matchId: string,
  op: { clientId: string; playerId: string; violationTypeId: string },
  now: Date,
): Promise<void> {
  if (!can(actor.role, "issueFines")) throw new ScoringError("not-scorer", "Only organizers can fine");
  const ctx = await loadContext(db, matchId);
  assertCanScore(ctx, actor, now);
  if (!ctx.teamOfPlayer.has(op.playerId)) throw new ScoringError("invalid-event", "That player is not on a team in this match");
  await issueFine(db, actor, { gameweekId: ctx.gameweek.id, matchId, playerId: op.playerId, violationTypeId: op.violationTypeId, clientId: op.clientId });
}

export interface OpResult {
  clientId: string;
  /** "ok" also covers an operation that had already been applied. */
  status: "ok" | "rejected";
  message?: string;
}

/**
 * Applies a phone's queued operations (events and fines) in order. Each is independent: a rejected one is
 * reported (the phone shows why and drops it) and the rest still go through.
 */
export async function applyScoringOps(
  db: DbExecutor,
  actor: Actor,
  matchId: string,
  ops: readonly ScoringOp[],
  now = new Date(),
): Promise<OpResult[]> {
  const results: OpResult[] = [];
  for (const op of ops) {
    try {
      if (op.kind === "add") {
        await recordEvent(
          db,
          actor,
          { matchId, clientId: op.clientId, type: op.type, playerId: op.playerId, relatedClientId: op.relatedClientId, occurredAt: new Date(op.occurredAt) },
          now,
        );
      } else if (op.kind === "void") {
        await voidEvent(db, actor, { matchId, clientId: op.clientId }, now);
      } else if (op.kind === "fine") {
        await db.transaction((tx) => fineFromScoring(tx, actor, matchId, op, now));
      } else {
        if (!can(actor.role, "issueFines")) throw new ScoringError("not-scorer", "Only organizers can remove fines");
        await db.transaction((tx) => voidMatchFine(tx, actor, matchId, op.clientId));
      }
      results.push({ clientId: op.clientId, status: "ok" });
    } catch (error) {
      if (error instanceof ScoringError || error instanceof NotFoundError || error instanceof InvalidFineError) {
        results.push({ clientId: op.clientId, status: "rejected", message: error.message });
      } else {
        throw error;
      }
    }
  }
  return results;
}

/** Marks the match as reviewed against the live log. Organizers who are not playing in it. */
export async function reconcileMatch(db: DbExecutor, actor: Actor, matchId: string, now = new Date()) {
  assertCan(actor, "reconcileMatches");
  const ctx = await loadContext(db, matchId);
  if (ctx.userIdsPlaying.has(actor.userId)) throw new ScoringError("playing", "You play in this match");
  if (!areTeamsLocked(ctx.gameweek.kickoffAt, now)) throw new ScoringError("not-open", "The match has not been played yet");
  if (ctx.gameweek.lockedAt) throw new ScoringError("locked", "This gameweek is already locked");
  await db.update(matches).set({ reconciledById: actor.userId, reconciledAt: now }).where(eq(matches.id, matchId));
}

/**
 * Sets (or clears, with null) the man of the match: worth BONUS_POINTS.MAN_OF_THE_MATCH.
 * Organizers who are not playing in the match; allowed after the lock as a correction.
 */
export async function setManOfTheMatch(db: DbExecutor, actor: Actor, matchId: string, playerId: string | null) {
  assertCan(actor, "reconcileMatches");
  await db.transaction(async (tx) => {
    const ctx = await loadContext(tx, matchId);
    if (ctx.userIdsPlaying.has(actor.userId)) throw new ScoringError("playing", "You play in this match");
    if (playerId && !ctx.teamOfPlayer.has(playerId)) throw new ScoringError("invalid-event", "That player is not on a team in this match");
    await tx.update(matches).set({ motmPlayerId: playerId }).where(eq(matches.id, matchId));
    await refreshAfterCorrection(tx, ctx.gameweek.id);
  });
}

/** Locks the gameweek once every match is reconciled, then updates ratings. Later changes become audited overrides. */
export async function lockGameweek(db: DbExecutor, actor: Actor, gameweekId: string, now = new Date()) {
  assertCan(actor, "reconcileMatches");
  const [gameweek] = await db.select().from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");

  const rows = await db.select({ reconciledAt: matches.reconciledAt }).from(matches).where(eq(matches.gameweekId, gameweekId));
  if (rows.length === 0 || rows.some((row) => !row.reconciledAt)) {
    throw new ScoringError("not-reconciled", "Every match must be reconciled before the gameweek can be locked");
  }
  await db.transaction(async (tx) => {
    const locked = await tx
      .update(gameweeks)
      .set({ lockedAt: now })
      .where(and(eq(gameweeks.id, gameweekId), sql`${gameweeks.lockedAt} IS NULL`))
      .returning({ id: gameweeks.id });
    // Ratings and prices move once, at the moment the gameweek becomes final.
    if (locked.length > 0) {
      await applyGameweekRatings(tx, gameweekId);
      await settleGameweekBets(tx, gameweekId);
      await awardGameweekAchievements(tx, gameweekId, now);
      // Everyone hears the points are final; bettors also hear their bets are settled.
      const everyone = await tx.select({ id: users.id }).from(users);
      await notify(tx, everyone.map((u) => u.id), {
        kind: "gameweek-locked", text: `Gameweek ${gameweek.number} is final: see the points`, href: `/gameweeks/${gameweekId}/points`,
      });
      const bettors = await tx.selectDistinct({ userId: bets.userId }).from(bets).where(eq(bets.gameweekId, gameweekId));
      await notify(tx, bettors.map((b) => b.userId), { kind: "bets-settled", text: `Your bets on Gameweek ${gameweek.number} are settled`, href: "/bets" });
    }
  });
}

/** Everything a match page needs. */
export async function getMatchView(db: DbExecutor, matchId: string) {
  const ctx = await loadContext(db, matchId);
  const teams = await db
    .select({ id: gameDayTeams.id, name: gameDayTeams.name })
    .from(gameDayTeams)
    .where(eq(gameDayTeams.matchId, matchId))
    .orderBy(asc(gameDayTeams.side));
  const members = await db
    .select({ teamId: gameDayTeamPlayers.gameDayTeamId, playerId: players.id, displayName: players.displayName })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(eq(gameDayTeamPlayers.matchId, matchId))
    .orderBy(asc(players.displayName));
  const rows = await db
    .select()
    .from(matchEvents)
    .where(eq(matchEvents.matchId, matchId))
    .orderBy(asc(matchEvents.occurredAt), asc(matchEvents.createdAt));

  const clientIdOf = new Map(rows.map((row) => [row.id, row.clientId]));
  const events: EventView[] = rows.map((row) => ({
    clientId: row.clientId,
    type: row.type,
    teamId: row.gameDayTeamId,
    playerId: row.playerId,
    relatedClientId: row.relatedEventId ? (clientIdOf.get(row.relatedEventId) ?? null) : null,
    voided: row.voidedAt !== null,
    occurredAt: row.occurredAt.toISOString(),
  }));

  return {
    match: ctx.match,
    gameweek: ctx.gameweek,
    teams: teams.map((team) => ({ ...team, players: members.filter((m) => m.teamId === team.id) })),
    events,
    userIdsPlaying: ctx.userIdsPlaying,
  };
}

/** Audit trail for a match, newest first, with who did it and to which event. */
export async function listMatchAudit(db: DbExecutor, matchId: string) {
  const ids = db.select({ id: matchEvents.id }).from(matchEvents).where(eq(matchEvents.matchId, matchId));
  return db
    .select({
      id: eventAuditLogs.id,
      action: eventAuditLogs.action,
      before: eventAuditLogs.before,
      after: eventAuditLogs.after,
      createdAt: eventAuditLogs.createdAt,
      eventType: matchEvents.type,
      eventPlayerId: matchEvents.playerId,
      actorId: eventAuditLogs.actorId,
      actorName: sql<string>`coalesce(${players.displayName}, ${users.email})`,
    })
    .from(eventAuditLogs)
    .innerJoin(matchEvents, eq(matchEvents.id, eventAuditLogs.eventId))
    .innerJoin(users, eq(users.id, eventAuditLogs.actorId))
    .leftJoin(players, eq(players.userId, eventAuditLogs.actorId))
    .where(inArray(eventAuditLogs.eventId, ids))
    .orderBy(sql`${eventAuditLogs.createdAt} DESC`);
}
