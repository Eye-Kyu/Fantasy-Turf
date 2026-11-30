/**
 * One player's gameweek, for the sheet opened from a shirt on the fantasy pitch: their
 * matchday points (what they earned on the pitch, the same row as the points table) and,
 * when the viewer's own squad had them that week, how those became fantasy points.
 */
import { and, asc, eq, isNull } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fantasySquads, fines, gameweeks, players, violationTypes } from "@/db/schema";
import { CAPTAIN_MULTIPLIER, TRIPLE_CAPTAIN_MULTIPLIER } from "@/lib/constants";
import type { Chip } from "@/lib/domain";
import type { LineupPlayerScore } from "@/lib/fantasy";
import { getRevealedSquad, getSquadScores } from "./fantasy-points";
import { type PlayerGameweekPoints, getGameweekPoints } from "./points";

export interface PlayerGameweek {
  gameweekId: string;
  gameweekNumber: number;
  /** True once the gameweek is locked; before that the numbers can still change. */
  final: boolean;
  playerId: string;
  displayName: string;
  matchday: PlayerGameweekPoints;
  /** Unvoided fines that gameweek, oldest first. */
  fines: { violation: string; points: number }[];
  /** The viewer's squad's view of this player that gameweek; null when they were not in its lineup. */
  fantasy: { squadName: string; chip: Chip | null; role: LineupPlayerScore["role"]; captain: boolean; multiplier: number; points: number } | null;
}

/** Null for an unknown player or gameweek. */
export async function getPlayerGameweek(
  db: DbExecutor,
  playerId: string,
  gameweekId: string,
  viewerUserId: string,
  now = new Date(),
  /** Another squad to explain instead of the viewer's; only its revealed gameweeks are used. */
  squadId?: string,
): Promise<PlayerGameweek | null> {
  const [player] = await db.select({ id: players.id, displayName: players.displayName }).from(players).where(eq(players.id, playerId));
  const [gameweek] = await db.select({ id: gameweeks.id, number: gameweeks.number, seasonId: gameweeks.seasonId }).from(gameweeks).where(eq(gameweeks.id, gameweekId));
  if (!player || !gameweek) return null;

  const points = await getGameweekPoints(db, gameweekId, now);
  const matchday = points.rows.find((r) => r.playerId === playerId) ?? {
    playerId, displayName: player.displayName, matchesPlayed: 0, goals: 0, assists: 0, saves: 0, keyTackles: 0,
    eventPoints: 0, bonusPoints: 0, defencePoints: 0, finePoints: 0, dropoutPoints: 0, noRsvpPoints: 0, adjustmentPoints: 0, total: 0,
  };

  const fineRows = await db
    .select({ violation: violationTypes.name, points: fines.points })
    .from(fines)
    .innerJoin(violationTypes, eq(violationTypes.id, fines.violationTypeId))
    .where(and(eq(fines.playerId, playerId), eq(fines.gameweekId, gameweekId), isNull(fines.voidedAt)))
    .orderBy(asc(fines.createdAt));

  let fantasy: PlayerGameweek["fantasy"] = null;
  const [own] = await db
    .select({ id: fantasySquads.id, name: fantasySquads.name })
    .from(fantasySquads)
    .where(and(eq(fantasySquads.userId, viewerUserId), eq(fantasySquads.seasonId, gameweek.seasonId)));
  // Someone else's squad is explained only for gameweeks whose picks are revealed (past the deadline).
  const other = squadId && squadId !== own?.id ? await getRevealedSquad(db, squadId, now) : null;
  const squad = other ? { id: other.squadId, name: other.squadName } : own;
  if (squad) {
    const score = (other ? other.scores : await getSquadScores(db, squad.id)).find((s) => s.gameweekId === gameweekId);
    const entry = score?.players.find((p) => p.playerId === playerId);
    if (score && entry) {
      const multiplier = entry.captain ? (score.chip === "TRIPLE_CAPTAIN" ? TRIPLE_CAPTAIN_MULTIPLIER : CAPTAIN_MULTIPLIER) : 1;
      fantasy = { squadName: squad.name, chip: score.chip, role: entry.role, captain: entry.captain, multiplier, points: entry.points };
    }
  }

  return {
    gameweekId, gameweekNumber: gameweek.number, final: points.final, playerId, displayName: player.displayName,
    matchday, fines: fineRows, fantasy,
  };
}
