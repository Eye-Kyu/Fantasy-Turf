/**
 * Achievements: badges a player earns from what happened on the pitch (and in the
 * predictions game). Pure rules: the server gathers the figures, this says what they earn.
 * Each badge is unique per player, kind and key, so awarding twice changes nothing.
 */

export const ACHIEVEMENT_KINDS = [
  "FIRST_GOAL", "HAT_TRICK", "TEN_GOALS", "TEN_ASSISTS", "STREAK_5", "TEN_APPEARANCES", "MOTM", "POTW", "PERFECT_PREDICTIONS",
] as const;

export type AchievementKind = (typeof ACHIEVEMENT_KINDS)[number];

/** How each badge is drawn and described. */
export const ACHIEVEMENT_INFO: Record<AchievementKind, { label: string; emoji: string; description: string }> = {
  FIRST_GOAL: { label: "Off the mark", emoji: "🥅", description: "Scored a first goal" },
  HAT_TRICK: { label: "Hat-trick", emoji: "🎩", description: "Three or more goals in one match" },
  TEN_GOALS: { label: "Ten up", emoji: "🔟", description: "Ten goals in a season" },
  TEN_ASSISTS: { label: "Provider", emoji: "🎁", description: "Ten assists in a season" },
  STREAK_5: { label: "Ever present", emoji: "📅", description: "Played five gameweeks in a row" },
  TEN_APPEARANCES: { label: "Regular", emoji: "👟", description: "Played ten gameweeks in a season" },
  MOTM: { label: "Man of the match", emoji: "🏅", description: "Named man of the match" },
  POTW: { label: "Player of the week", emoji: "⭐", description: "Voted player of the week" },
  PERFECT_PREDICTIONS: { label: "Oracle", emoji: "🔮", description: "Called every score of a gameweek exactly" },
};

/** Thresholds for the milestone badges. */
export const MILESTONES = { SEASON_GOALS: 10, SEASON_ASSISTS: 10, STREAK: 5, SEASON_APPEARANCES: 10, HAT_TRICK_GOALS: 3 } as const;

export interface EarnedAchievement {
  playerId: string;
  kind: AchievementKind;
  /** What makes it unique: "career", a season, a match or a gameweek id. */
  key: string;
}

/** What one player did, as of the end of the gameweek being locked. */
export interface PlayerGameweekFigures {
  playerId: string;
  /** Goals in each match of this gameweek, by match id. */
  goalsByMatch: Record<string, number>;
  /** Career goals before this gameweek. */
  careerGoalsBefore: number;
  /** Season totals including this gameweek. */
  seasonGoals: number;
  seasonAssists: number;
  seasonAppearances: number;
  /** Consecutive gameweeks played, ending with this one. */
  streak: number;
}

/**
 * The badges a gameweek earns: from each player's figures, the men of the match, and the
 * players who predicted every score exactly.
 */
export function achievementsForGameweek(input: {
  seasonId: string;
  gameweekId: string;
  players: readonly PlayerGameweekFigures[];
  menOfTheMatch: readonly { matchId: string; playerId: string }[];
  perfectPredictors: readonly string[];
}): EarnedAchievement[] {
  const earned: EarnedAchievement[] = [];
  for (const p of input.players) {
    const goalsNow = Object.values(p.goalsByMatch).reduce((sum, n) => sum + n, 0);
    if (p.careerGoalsBefore === 0 && goalsNow > 0) earned.push({ playerId: p.playerId, kind: "FIRST_GOAL", key: "career" });
    for (const [matchId, goals] of Object.entries(p.goalsByMatch)) {
      if (goals >= MILESTONES.HAT_TRICK_GOALS) earned.push({ playerId: p.playerId, kind: "HAT_TRICK", key: matchId });
    }
    if (p.seasonGoals >= MILESTONES.SEASON_GOALS) earned.push({ playerId: p.playerId, kind: "TEN_GOALS", key: input.seasonId });
    if (p.seasonAssists >= MILESTONES.SEASON_ASSISTS) earned.push({ playerId: p.playerId, kind: "TEN_ASSISTS", key: input.seasonId });
    if (p.streak >= MILESTONES.STREAK) earned.push({ playerId: p.playerId, kind: "STREAK_5", key: input.seasonId });
    if (p.seasonAppearances >= MILESTONES.SEASON_APPEARANCES) earned.push({ playerId: p.playerId, kind: "TEN_APPEARANCES", key: input.seasonId });
  }
  for (const m of input.menOfTheMatch) earned.push({ playerId: m.playerId, kind: "MOTM", key: m.matchId });
  for (const playerId of input.perfectPredictors) earned.push({ playerId, kind: "PERFECT_PREDICTIONS", key: input.gameweekId });
  return earned;
}

/** Badges a gameweek's lock awards (POTW comes later, when its vote closes). */
export const LOCK_KINDS: readonly AchievementKind[] = ACHIEVEMENT_KINDS.filter((k) => k !== "POTW");
