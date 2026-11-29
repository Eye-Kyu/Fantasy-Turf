/**
 * Plain-text match summaries for sharing to the WhatsApp group. No integration is
 * needed: the page offers a wa.me link that opens WhatsApp with the text filled in.
 */
export interface SummaryTeam {
  name: string;
  goals: number;
}
export interface SummaryScorer {
  name: string;
  goals: number;
  assists: number;
}

export function matchSummaryText(input: {
  gameweekNumber: number;
  matchNumber: number;
  teams: readonly SummaryTeam[];
  scorers: readonly SummaryScorer[];
  url?: string;
}): string {
  const [a, b] = input.teams;
  const score = a && b ? `${a.name} ${a.goals} - ${b.goals} ${b.name}` : "No score";
  const lines = [`⚽ Gameweek ${input.gameweekNumber}, match ${input.matchNumber}`, score];
  const involved = input.scorers.filter((s) => s.goals > 0 || s.assists > 0);
  if (involved.length > 0) {
    lines.push("");
    for (const s of involved) {
      const parts = [s.goals > 0 ? `${s.goals} goal${s.goals > 1 ? "s" : ""}` : "", s.assists > 0 ? `${s.assists} assist${s.assists > 1 ? "s" : ""}` : ""];
      lines.push(`• ${s.name}: ${parts.filter(Boolean).join(", ")}`);
    }
  }
  if (input.url) lines.push("", input.url);
  return lines.join("\n");
}

export const whatsappShareUrl = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

/** The "teams are set" message for the group: every match with its two teams. */
export function teamsAnnouncementText(input: {
  gameweekNumber: number;
  kickoff: string;
  matches: readonly { number: number; teams: readonly { name: string; players: readonly string[] }[] }[];
  url?: string;
}): string {
  const lines = [`📋 Teams are set for Gameweek ${input.gameweekNumber}`, `Kick-off: ${input.kickoff}`];
  for (const match of input.matches) {
    lines.push("");
    if (input.matches.length > 1) lines.push(`Match ${match.number}`);
    for (const team of match.teams) {
      lines.push(`${team.name}: ${team.players.length > 0 ? team.players.join(", ") : "(no players yet)"}`);
    }
  }
  if (input.url) lines.push("", input.url);
  return lines.join("\n");
}

/** Everyone tied at the top of one recap category, and the figure they share. */
export interface RecapLeader {
  names: string[];
  value: number;
}

/** A gameweek in review (built by src/server/recap.ts), for the recap card and message. */
export interface GameweekRecap {
  gameweekNumber: number;
  /** False until the gameweek is locked: figures may still change. */
  final: boolean;
  /** One per match; `matchId` is there for links on screen (the message does not need it). */
  results: { matchNumber: number; matchId?: string; teams: SummaryTeam[] }[];
  topScorers: RecapLeader | null;
  topAssisters: RecapLeader | null;
  topPoints: RecapLeader | null;
  /** The player of the week vote, once it has closed (value = votes). */
  playerOfWeek: RecapLeader | null;
  /** Best fantasy squad(s) by manager name, once the gameweek is locked. */
  bestFantasy: RecapLeader | null;
  /** Total points lost to fines and late drop-outs. */
  finePoints: number;
}

/** "Kamau & Pash" style list of names. */
const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The recap's headline lines (label and text), shared by the message and the card. Empty categories are left out. */
export function recapHighlights(recap: GameweekRecap): { label: string; text: string }[] {
  const lines: { label: string; text: string }[] = [];
  const add = (label: string, leader: RecapLeader | null, figure: (n: number) => string) => {
    if (leader) lines.push({ label, text: `${joinNames(leader.names)} (${figure(leader.value)})` });
  };
  add("Player of the week", recap.playerOfWeek, (n) => plural(n, "vote"));
  add("Top scorer", recap.topScorers, (n) => plural(n, "goal"));
  add("Top assists", recap.topAssisters, (n) => plural(n, "assist"));
  add("Most points", recap.topPoints, (n) => `${n} pts`);
  add("Best fantasy squad", recap.bestFantasy, (n) => `${n} pts`);
  if (recap.finePoints > 0) lines.push({ label: "Fines", text: `${recap.finePoints} pts deducted` });
  return lines;
}

/** The "Gameweek in review" message for the WhatsApp group. */
export function gameweekRecapText(recap: GameweekRecap, url?: string): string {
  const lines = [`🗞️ Gameweek ${recap.gameweekNumber} in review${recap.final ? "" : " (provisional)"}`];
  if (recap.results.length > 0) {
    lines.push("");
    for (const result of recap.results) {
      const [a, b] = result.teams;
      const score = a && b ? `${a.name} ${a.goals} - ${b.goals} ${b.name}` : "No score";
      lines.push(recap.results.length > 1 ? `Match ${result.matchNumber}: ${score}` : score);
    }
  }
  const highlights = recapHighlights(recap);
  if (highlights.length > 0) {
    lines.push("");
    for (const h of highlights) lines.push(`• ${h.label}: ${h.text}`);
  }
  if (url) lines.push("", url);
  return lines.join("\n");
}

/** The RSVP nudge for the group: when answers close and who still has not answered. */
export function rsvpReminderText(input: { gameweekNumber: number; closes: string; going: number; missing: readonly string[]; url?: string }): string {
  const lines = [`⏰ Gameweek ${input.gameweekNumber}: RSVPs close ${input.closes}`, `${input.going} going so far.`];
  if (input.missing.length > 0) lines.push("", `Still to answer: ${input.missing.join(", ")}`);
  if (input.url) lines.push("", input.url);
  return lines.join("\n");
}
