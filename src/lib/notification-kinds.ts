/**
 * What a notification is about. Stored as text in `notifications.kind`; the bell picks an
 * icon by it and people mute pushes by its group. Shared by client and server.
 */
export type NotificationKind =
  | "fined" | "fine-voided" | "appeal" | "appeal-resolved"
  | "bets-settled" | "gameweek-locked" | "achievement" | "duel"
  | "comment" | "mention" | "props" | "photo-tag"
  | "rsvp-reminder" | "deadline" | "teams-out" | "kickoff-soon";

/** Kinds grouped the way people think about them, for muting pushes a group at a time. */
export const PUSH_GROUPS = {
  reminders: { label: "Game-day reminders", detail: "RSVP, fantasy deadline, teams out, kick-off soon", kinds: ["rsvp-reminder", "deadline", "teams-out", "kickoff-soon"] },
  talk: { label: "Comments and mentions", detail: "Mentions, talk on your things, props, photos you're in", kinds: ["comment", "mention", "props", "photo-tag"] },
  results: { label: "Results, bets, badges and duels", detail: "A gameweek goes final, bets settle, a badge, a duel challenge", kinds: ["gameweek-locked", "bets-settled", "achievement", "duel"] },
  fines: { label: "Fines and appeals", detail: "You are fined, a fine is voided, appeals", kinds: ["fined", "fine-voided", "appeal", "appeal-resolved"] },
} as const satisfies Record<string, { label: string; detail: string; kinds: readonly NotificationKind[] }>;

export type PushGroup = keyof typeof PUSH_GROUPS;

export const PUSH_GROUP_KEYS = Object.keys(PUSH_GROUPS) as PushGroup[];

/** The group a kind belongs to (a kind added later and not grouped yet is never muted). */
export function pushGroupOf(kind: string): PushGroup | null {
  return PUSH_GROUP_KEYS.find((group) => (PUSH_GROUPS[group].kinds as readonly string[]).includes(kind)) ?? null;
}
