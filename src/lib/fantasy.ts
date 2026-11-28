/**
 * Fantasy lineup scoring: pure functions over a frozen lineup and each player's real
 * gameweek result. The real points come from the match scoring (src/server/points.ts).
 */
import { CAPTAIN_MULTIPLIER, TRIPLE_CAPTAIN_MULTIPLIER } from "@/lib/constants";
import type { Chip } from "@/lib/domain";

export interface LineupMember {
  playerId: string;
  slot: "STARTER" | "BENCH";
  /** Auto-sub priority for bench players (1 = first); null for starters. */
  benchOrder: number | null;
  isCaptain: boolean;
}

/** A player's real result for the gameweek. */
export interface PlayerForm {
  /** Total points including fines (can be negative). */
  total: number;
  /** Points deducted by fines (positive). */
  finePoints: number;
  /** Turned up and played at least one match. */
  played: boolean;
}

export interface LineupPlayerScore {
  playerId: string;
  /** "boosted": a bench player whose points count because of the Bench Boost chip. */
  role: "starter" | "substitute" | "unused" | "boosted";
  /** Points this player adds to the squad (after the captain bonus). */
  points: number;
  captain: boolean;
}

const NO_RESULT: PlayerForm = { total: 0, finePoints: 0, played: false };

/**
 * Scores a lineup.
 *
 * - A starter who played counts their points; the captain's count double.
 * - A starter who did not play scores 0 from play, but a fine still lands on them.
 * - Each such starter is replaced by the highest-priority bench player who played.
 *   A bench player is used at most once, and a starter who played is never replaced.
 * - If the captain did not play there is no double (there is no vice-captain).
 *
 * Chips: Triple Captain makes the captain's points count three times instead of two.
 * Bench Boost counts every bench player's points as well, so nobody needs to come on.
 * Free Hit changes who is in the lineup, not how it scores.
 */
export function scoreLineup(
  lineup: readonly LineupMember[],
  forms: ReadonlyMap<string, PlayerForm>,
  chip: Chip | null = null,
): { total: number; players: LineupPlayerScore[] } {
  const formOf = (playerId: string) => forms.get(playerId) ?? NO_RESULT;
  const starters = lineup.filter((m) => m.slot === "STARTER");
  const bench = lineup
    .filter((m) => m.slot === "BENCH")
    .sort((a, b) => (a.benchOrder ?? Infinity) - (b.benchOrder ?? Infinity));
  // With Bench Boost the whole bench already counts, so no one is left to come on.
  const benchBoost = chip === "BENCH_BOOST";
  const availableSubs = benchBoost ? [] : bench.filter((m) => formOf(m.playerId).played);
  const captainMultiplier = chip === "TRIPLE_CAPTAIN" ? TRIPLE_CAPTAIN_MULTIPLIER : CAPTAIN_MULTIPLIER;

  const players: LineupPlayerScore[] = [];
  const usedSubs = new Set<string>();

  for (const starter of starters) {
    const form = formOf(starter.playerId);
    if (form.played) {
      const multiplier = starter.isCaptain ? captainMultiplier : 1;
      players.push({ playerId: starter.playerId, role: "starter", points: form.total * multiplier, captain: starter.isCaptain });
      continue;
    }
    players.push({ playerId: starter.playerId, role: "starter", points: -form.finePoints, captain: starter.isCaptain });
    const sub = availableSubs.find((m) => !usedSubs.has(m.playerId));
    if (sub) {
      usedSubs.add(sub.playerId);
      players.push({ playerId: sub.playerId, role: "substitute", points: formOf(sub.playerId).total, captain: false });
    }
  }
  for (const member of bench) {
    if (benchBoost) {
      const form = formOf(member.playerId);
      players.push({ playerId: member.playerId, role: "boosted", points: form.played ? form.total : -form.finePoints, captain: false });
    } else if (!usedSubs.has(member.playerId)) {
      // Not coming on, but a fine still counts against the squad.
      players.push({ playerId: member.playerId, role: "unused", points: -formOf(member.playerId).finePoints, captain: false });
    }
  }
  return { total: players.reduce((sum, p) => sum + p.points, 0), players };
}

/**
 * Reshapes a lineup to start `starters` players (the gameweek's format), keeping as much of
 * the manager's choice as possible:
 *
 * - Too many starters: the last ones in the given order drop to the end of the bench, but
 *   never the captain.
 * - Too few: the bench moves up in bench order.
 * - Fewer players than starters (a squad still filling up): everyone starts.
 * - No captain among the starters: the first starter becomes captain.
 *
 * Bench order is renumbered 1, 2, ... A lineup that already fits comes back unchanged
 * apart from that renumbering.
 */
export function fitLineup(lineup: readonly LineupMember[], starters: number): LineupMember[] {
  const target = Math.min(starters, lineup.length);
  const starting = lineup.filter((m) => m.slot === "STARTER");
  const bench = lineup
    .filter((m) => m.slot === "BENCH")
    .sort((a, b) => (a.benchOrder ?? Infinity) - (b.benchOrder ?? Infinity));

  while (starting.length > target) {
    const index = starting.findLastIndex((m) => !m.isCaptain);
    bench.push(...starting.splice(index, 1));
  }
  while (starting.length < target) starting.push(bench.shift()!);

  const hasCaptain = starting.some((m) => m.isCaptain);
  return [
    ...starting.map((m, i) => ({ ...m, slot: "STARTER" as const, benchOrder: null, isCaptain: hasCaptain ? m.isCaptain : i === 0 })),
    ...bench.map((m, i) => ({ ...m, slot: "BENCH" as const, benchOrder: i + 1, isCaptain: false })),
  ];
}

/** How each chip is named and explained on the pages. */
export const CHIP_INFO: Record<Chip, { name: string; description: string }> = {
  TRIPLE_CAPTAIN: { name: "Triple Captain", description: "Your captain's points count three times instead of two." },
  BENCH_BOOST: { name: "Bench Boost", description: "Your bench players' points count as well as your starters'." },
  FREE_HIT: { name: "Free Hit", description: "Swap as many players as you like for this week only. Your squad comes back next week." },
};

/**
 * Hindsight on the armband: which starter would have been the best captain, and how many
 * more points that would have made. `multiplier` is what the captain scored with (2, or 3
 * with Triple Captain). A captain who did not play still counts at their own points.
 */
export function captainHindsight(players: readonly LineupPlayerScore[], multiplier: number): { bestPlayerId: string | null; missed: number } {
  const starters = players.filter((p) => p.role === "starter");
  const base = (p: LineupPlayerScore) => (p.captain && p.points > 0 ? p.points / multiplier : p.points);
  const captain = starters.find((p) => p.captain);
  const best = [...starters].sort((a, b) => base(b) - base(a))[0];
  if (!best) return { bestPlayerId: null, missed: 0 };
  const missed = captain ? Math.max(0, (base(best) - Math.max(0, base(captain))) * (multiplier - 1)) : base(best) * (multiplier - 1);
  return { bestPlayerId: best.playerId, missed };
}
