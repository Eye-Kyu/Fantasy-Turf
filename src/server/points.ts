/**
 * Turns recorded matches into player points, using the pure rules in lib/scoring.
 * Nothing is stored: points are computed from events, attendance and fines each time,
 * so a reconciliation fix or a voided fine shows up immediately. (Volume is a few
 * dozen events a week; cache at gameweek lock if this ever gets slow.)
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendances, fines, gameDayTeamPlayers, gameweeks, matchEvents, matches, players, violationTypes } from "@/db/schema";
import { BONUS_POINTS } from "@/lib/constants";
import type { RsvpStatus } from "@/lib/domain";
import { areTeamsLocked, teamsLockAt } from "@/lib/gameweek";
import { noRsvpDeductions } from "@/lib/scoring/no-rsvp";
import { seasonAdjustmentTotals } from "./adjustments";
import { applyFines } from "@/lib/scoring/fines";
import { type PlayerMatchBreakdown, type ScoringEvent, breakdownMatch } from "@/lib/scoring/engine";

export interface PlayerGameweekPoints {
  playerId: string;
  displayName: string;
  matchesPlayed: number;
  goals: number;
  assists: number;
  saves: number;
  keyTackles: number;
  eventPoints: number;
  bonusPoints: number;
  /** The low-concede band (team conceded LOW_CONCEDE.MAX_CONCEDED or fewer). */
  defencePoints: number;
  /** Points deducted by fines, as a positive number. */
  finePoints: number;
  /** Points lost for being put on a team and then not playing (positive); counted once the match is reconciled. */
  dropoutPoints: number;
  /** Points lost for not answering the RSVP before it closed (positive). */
  noRsvpPoints: number;
  /** Manual season adjustments (signed); always 0 for a single gameweek. */
  adjustmentPoints: number;
  total: number;
}

export interface GameweekPoints {
  /** True once the gameweek is locked; before that the numbers can still change. */
  final: boolean;
  rows: PlayerGameweekPoints[];
}

const emptyRow = (playerId: string, displayName: string): PlayerGameweekPoints => ({
  playerId, displayName, matchesPlayed: 0, goals: 0, assists: 0, saves: 0, keyTackles: 0,
  eventPoints: 0, bonusPoints: 0, defencePoints: 0, finePoints: 0, dropoutPoints: 0, noRsvpPoints: 0, adjustmentPoints: 0, total: 0,
});

/**
 * Points for every player involved in a gameweek, best first.
 *
 * A player counts as having played a match if the organizer marked them attended, or
 * if they have an event in it (recording a goal proves they were there). Team bonuses
 * therefore reach everyone who played, but a no-show on a team gets nothing.
 */
export async function getGameweekPoints(db: DbExecutor, gameweekId: string, now = new Date()): Promise<GameweekPoints> {
  const [gameweek] = await db.select({ lockedAt: gameweeks.lockedAt, kickoffAt: gameweeks.kickoffAt }).from(gameweeks).where(eq(gameweeks.id, gameweekId));
  const final = Boolean(gameweek?.lockedAt);

  const matchRows = await db.select({ id: matches.id, reconciledAt: matches.reconciledAt, motmPlayerId: matches.motmPlayerId }).from(matches).where(eq(matches.gameweekId, gameweekId));
  const members = await db
    .select({ matchId: gameDayTeamPlayers.matchId, playerId: gameDayTeamPlayers.playerId, teamId: gameDayTeamPlayers.gameDayTeamId })
    .from(gameDayTeamPlayers)
    .innerJoin(matches, eq(matches.id, gameDayTeamPlayers.matchId))
    .where(eq(matches.gameweekId, gameweekId));
  const eventRows = await db
    .select({
      id: matchEvents.id, matchId: matchEvents.matchId, type: matchEvents.type, playerId: matchEvents.playerId,
      gameDayTeamId: matchEvents.gameDayTeamId, occurredAt: matchEvents.occurredAt, voidedAt: matchEvents.voidedAt,
    })
    .from(matchEvents)
    .innerJoin(matches, eq(matches.id, matchEvents.matchId))
    .where(eq(matches.gameweekId, gameweekId));
  const attendanceRows = await db.select({ playerId: attendances.playerId, attended: attendances.attended, rsvp: attendances.rsvp }).from(attendances).where(eq(attendances.gameweekId, gameweekId));
  const attended = new Set(attendanceRows.filter((a) => a.attended).map((a) => a.playerId));
  const fineRows = await db
    .select({ playerId: fines.playerId, points: fines.points, voidedAt: fines.voidedAt })
    .from(fines)
    .where(eq(fines.gameweekId, gameweekId));

  const rowsById = new Map<string, PlayerGameweekPoints>();
  const matchIds = new Set(members.map((m) => m.matchId));
  for (const matchId of matchIds) {
    const events: ScoringEvent[] = eventRows.filter((e) => e.matchId === matchId);
    const withEvents = new Set(events.filter((e) => e.voidedAt === null).map((e) => e.playerId));
    const roster = members
      .filter((m) => m.matchId === matchId && (attended.has(m.playerId) || withEvents.has(m.playerId)))
      .map((m) => ({ playerId: m.playerId, gameDayTeamId: m.teamId }));
    const teamIds = [...new Set(members.filter((m) => m.matchId === matchId).map((m) => m.teamId))];
    const matchInfo = matchRows.find((m) => m.id === matchId);
    const playedHere = new Set(roster.map((r) => r.playerId));
    // A reconciled match is final enough to say who never showed up.
    if (matchInfo?.reconciledAt) {
      for (const m of members.filter((x) => x.matchId === matchId && !playedHere.has(x.playerId))) {
        const row = rowsById.get(m.playerId) ?? emptyRow(m.playerId, "");
        row.dropoutPoints += -BONUS_POINTS.LATE_DROPOUT;
        rowsById.set(m.playerId, row);
      }
    }

    for (const [playerId, b] of breakdownMatch(events, roster, teamIds) as Map<string, PlayerMatchBreakdown>) {
      const row = rowsById.get(playerId) ?? emptyRow(playerId, "");
      row.matchesPlayed += 1;
      row.goals += b.goals;
      row.assists += b.assists;
      row.saves += b.saves;
      row.keyTackles += b.keyTackles;
      row.eventPoints += b.eventPoints;
      row.bonusPoints += b.bonusPoints;
      row.defencePoints += b.defencePoints;
      if (matchInfo?.motmPlayerId === playerId) row.bonusPoints += BONUS_POINTS.MAN_OF_THE_MATCH;
      rowsById.set(playerId, row);
    }
  }

  // Fines apply even to players with no row yet (e.g. a no-show after confirming).
  const beforeFines = new Map([...rowsById].map(([id, row]) => [id, row.eventPoints + row.bonusPoints + row.defencePoints]));
  const totals = applyFines(beforeFines, fineRows);
  for (const fine of fineRows) {
    if (fine.voidedAt === null && !rowsById.has(fine.playerId)) rowsById.set(fine.playerId, emptyRow(fine.playerId, ""));
  }
  for (const fine of fineRows) {
    if (fine.voidedAt === null) rowsById.get(fine.playerId)!.finePoints += fine.points;
  }

  const everyone = await db.select({ id: players.id, name: players.displayName, userId: players.userId, createdAt: players.createdAt }).from(players);
  if (gameweek) {
    const rsvps = new Map<string, RsvpStatus>(attendanceRows.map((a) => [a.playerId, a.rsvp]));
    const charged = noRsvpDeductions(
      everyone.map((p) => ({ playerId: p.id, hasAccount: p.userId !== null, joinedAt: p.createdAt })),
      rsvps, teamsLockAt(gameweek.kickoffAt), areTeamsLocked(gameweek.kickoffAt, now),
    );
    for (const [playerId, points] of charged) {
      const row = rowsById.get(playerId) ?? emptyRow(playerId, "");
      row.noRsvpPoints = points;
      rowsById.set(playerId, row);
    }
  }

  const names = new Map(everyone.map((p) => [p.id, p.name]));
  const rows = [...rowsById.values()].map((row) => ({
    ...row,
    displayName: names.get(row.playerId) ?? "Unknown player",
    total: (totals.get(row.playerId) ?? 0) - row.dropoutPoints - row.noRsvpPoints,
  }));
  rows.sort((a, b) => b.total - a.total || a.displayName.localeCompare(b.displayName));
  return { final, rows };
}

/** Every gameweek of a season that has at least one match, oldest first. */
async function playedGameweekIds(db: DbExecutor, seasonId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: gameweeks.id, number: gameweeks.number })
    .from(gameweeks)
    .innerJoin(matches, eq(matches.gameweekId, gameweeks.id))
    .where(eq(gameweeks.seasonId, seasonId))
    .orderBy(asc(gameweeks.number));
  return rows.map((r) => r.id);
}

/** Season totals per player (sum of gameweek rows plus manual adjustments), best first. */
export async function getSeasonTotals(db: DbExecutor, seasonId: string): Promise<PlayerGameweekPoints[]> {
  const totals = new Map<string, PlayerGameweekPoints>();
  for (const gameweekId of await playedGameweekIds(db, seasonId)) {
    for (const row of (await getGameweekPoints(db, gameweekId)).rows) {
      const sum = totals.get(row.playerId) ?? emptyRow(row.playerId, row.displayName);
      for (const key of ["matchesPlayed", "goals", "assists", "saves", "keyTackles", "eventPoints", "bonusPoints", "defencePoints", "finePoints", "dropoutPoints", "noRsvpPoints", "total"] as const) {
        sum[key] += row[key];
      }
      totals.set(row.playerId, sum);
    }
  }
  // Adjustments can reach players who never played, so they may need a row of their own.
  const adjustments = await seasonAdjustmentTotals(db, seasonId);
  if (adjustments.size > 0) {
    const names = new Map((await db.select({ id: players.id, name: players.displayName }).from(players)).map((p) => [p.id, p.name]));
    for (const [playerId, points] of adjustments) {
      const sum = totals.get(playerId) ?? emptyRow(playerId, names.get(playerId) ?? "Unknown player");
      sum.adjustmentPoints += points;
      sum.total += points;
      totals.set(playerId, sum);
    }
  }
  return [...totals.values()].sort((a, b) => b.total - a.total || a.displayName.localeCompare(b.displayName));
}

/** One player's line on a match's score sheet. */
export interface ScoreSheetRow {
  playerId: string;
  displayName: string;
  /** False for someone on the team who did not play (marked absent, no events). */
  played: boolean;
  goals: number;
  assists: number;
  saves: number;
  keyTackles: number;
  /** Team bonus, low-concede band and man of the match together. */
  bonusPoints: number;
  motm: boolean;
  /** Unvoided fines issued for this match, by violation name. */
  fines: { violation: string; points: number }[];
  /** The late drop-out deduction, positive; 0 until the match is reconciled. */
  dropoutPoints: number;
  /** What this match is worth to the player (gameweek-wide fines without a match and the no-RSVP deduction are not here). */
  total: number;
}

/**
 * The score sheet of one match: a row per player on each team with what they did and the
 * matchday points it earned, fines for this match included. Same rules as getGameweekPoints.
 */
export async function getMatchScoreSheet(db: DbExecutor, matchId: string): Promise<{ teamId: string; rows: ScoreSheetRow[] }[]> {
  const [match] = await db
    .select({ id: matches.id, gameweekId: matches.gameweekId, reconciledAt: matches.reconciledAt, motmPlayerId: matches.motmPlayerId })
    .from(matches)
    .where(eq(matches.id, matchId));
  if (!match) return [];
  const members = await db
    .select({ playerId: gameDayTeamPlayers.playerId, teamId: gameDayTeamPlayers.gameDayTeamId, name: players.displayName })
    .from(gameDayTeamPlayers)
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(eq(gameDayTeamPlayers.matchId, matchId));
  const events: ScoringEvent[] = await db
    .select({ id: matchEvents.id, type: matchEvents.type, playerId: matchEvents.playerId, gameDayTeamId: matchEvents.gameDayTeamId, occurredAt: matchEvents.occurredAt, voidedAt: matchEvents.voidedAt })
    .from(matchEvents)
    .where(eq(matchEvents.matchId, matchId));
  const attended = new Set(
    (await db.select({ playerId: attendances.playerId }).from(attendances).where(and(eq(attendances.gameweekId, match.gameweekId), eq(attendances.attended, true))))
      .map((a) => a.playerId),
  );
  const fineRows = await db
    .select({ playerId: fines.playerId, violation: violationTypes.name, points: fines.points })
    .from(fines)
    .innerJoin(violationTypes, eq(violationTypes.id, fines.violationTypeId))
    .where(and(eq(fines.matchId, matchId), isNull(fines.voidedAt)))
    .orderBy(asc(fines.createdAt));

  const withEvents = new Set(events.filter((e) => e.voidedAt === null).map((e) => e.playerId));
  const roster = members.filter((m) => attended.has(m.playerId) || withEvents.has(m.playerId)).map((m) => ({ playerId: m.playerId, gameDayTeamId: m.teamId }));
  const teamIds = [...new Set(members.map((m) => m.teamId))];
  const breakdown = breakdownMatch(events, roster, teamIds) as Map<string, PlayerMatchBreakdown>;

  return teamIds.map((teamId) => ({
    teamId,
    rows: members
      .filter((m) => m.teamId === teamId)
      .map((m): ScoreSheetRow => {
        const b = breakdown.get(m.playerId);
        const motm = b !== undefined && match.motmPlayerId === m.playerId;
        const bonusPoints = b ? b.bonusPoints + b.defencePoints + (motm ? BONUS_POINTS.MAN_OF_THE_MATCH : 0) : 0;
        const mine = fineRows.filter((f) => f.playerId === m.playerId).map((f) => ({ violation: f.violation, points: f.points }));
        const dropoutPoints = !b && match.reconciledAt ? -BONUS_POINTS.LATE_DROPOUT : 0;
        return {
          playerId: m.playerId, displayName: m.name, played: b !== undefined,
          goals: b?.goals ?? 0, assists: b?.assists ?? 0, saves: b?.saves ?? 0, keyTackles: b?.keyTackles ?? 0,
          bonusPoints, motm, fines: mine, dropoutPoints,
          total: (b?.eventPoints ?? 0) + bonusPoints - mine.reduce((sum, f) => sum + f.points, 0) - dropoutPoints,
        };
      })
      .sort((a, b) => b.total - a.total || a.displayName.localeCompare(b.displayName)),
  }));
}
