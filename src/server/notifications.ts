/**
 * In-app notifications: one short line per event that concerns a person, shown under the
 * bell in the masthead. Services call `notify` inside the same transaction as the change,
 * so a rolled-back change never leaves a notification behind.
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { notifications, players } from "@/db/schema";

export type { NotificationKind } from "@/lib/notification-kinds";
import type { NotificationKind } from "@/lib/notification-kinds";

/** How many notifications the bell lists; older ones stay in the table. */
export const NOTIFICATION_LIST_SIZE = 20;

/**
 * Sends one notification to each user (duplicates and nulls are dropped). A scheduled
 * reminder passes `dedupe`, a key per user: a user who already has that key is skipped,
 * so the reminder goes out once however often the schedule runs.
 */
export async function notify(
  db: DbExecutor,
  userIds: readonly (string | null | undefined)[],
  note: { kind: NotificationKind; text: string; href: string; dedupe?: (userId: string) => string },
): Promise<void> {
  const unique = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return;
  const { dedupe, ...line } = note;
  await db
    .insert(notifications)
    .values(unique.map((userId) => ({ userId, ...line, dedupeKey: dedupe?.(userId) ?? null })))
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

/** Notifies the people behind the given player profiles (players without an account are skipped). */
export async function notifyPlayers(
  db: DbExecutor,
  playerIds: readonly string[],
  note: { kind: NotificationKind; text: string; href: string; dedupe?: (userId: string) => string },
): Promise<void> {
  if (playerIds.length === 0) return;
  const rows = await db.select({ userId: players.userId }).from(players).where(inArray(players.id, [...playerIds]));
  await notify(db, rows.map((r) => r.userId), note);
}

/** The newest notifications for a user, and how many are unread. */
export async function listNotifications(db: DbExecutor, userId: string) {
  const items = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(desc(notifications.createdAt))
    .limit(NOTIFICATION_LIST_SIZE);
  return { items, unread: await unreadCount(db, userId) };
}

/** How many unread notifications a user has: the number on the bell. */
export async function unreadCount(db: DbExecutor, userId: string): Promise<number> {
  const [row] = await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.unread ?? 0;
}

/** Marks every notification of a user as read. */
export async function markAllRead(db: DbExecutor, userId: string, now = new Date()): Promise<void> {
  await db.update(notifications).set({ readAt: now }).where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
}
