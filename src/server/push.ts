/**
 * Phone notifications (Web Push): the subscriptions people make, the groups they mute,
 * handing new notifications to the push services, and the game-day reminders that go
 * out on a schedule. Notifications are written by `notify` as before; this only delivers
 * them. Nothing here changes points, ratings or bets.
 */
import { and, eq, gt, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { attendances, fantasySquads, gameDayTeamPlayers, gameDayTeams, gameweeks, matches, notifications, players, pushMutes, pushSubscriptions } from "@/db/schema";
import { BONUS_POINTS } from "@/lib/constants";
import { teamsLockAt } from "@/lib/gameweek";
import { PUSH_GROUP_KEYS, type PushGroup, pushGroupOf } from "@/lib/notification-kinds";
import { type PushMessage, type PushTarget, sendPush, type VapidKeys } from "@/lib/push";
import type { Actor } from "./actor";
import { notify } from "./notifications";

/** Saves the browser's subscription for the actor (moving it over if another account had it on this device). */
export async function savePushSubscription(db: DbExecutor, actor: Actor, target: PushTarget): Promise<void> {
  await db
    .insert(pushSubscriptions)
    .values({ userId: actor.userId, ...target })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: actor.userId, p256dh: target.p256dh, auth: target.auth } });
}

/** Forgets one of the actor's subscriptions (they turned push off on that device). */
export async function removePushSubscription(db: DbExecutor, actor: Actor, endpoint: string): Promise<void> {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, actor.userId), eq(pushSubscriptions.endpoint, endpoint)));
}

/** Mutes or unmutes a group of pushes for the actor. */
export async function setPushMuted(db: DbExecutor, actor: Actor, group: PushGroup, muted: boolean): Promise<void> {
  if (muted) await db.insert(pushMutes).values({ userId: actor.userId, kind: group }).onConflictDoNothing();
  else await db.delete(pushMutes).where(and(eq(pushMutes.userId, actor.userId), eq(pushMutes.kind, group)));
}

/** The groups a user has muted. */
export async function listPushMutes(db: DbExecutor, userId: string): Promise<Set<PushGroup>> {
  const rows = await db.select({ kind: pushMutes.kind }).from(pushMutes).where(eq(pushMutes.userId, userId));
  return new Set(rows.map((r) => r.kind).filter((k): k is PushGroup => (PUSH_GROUP_KEYS as string[]).includes(k)));
}

/** Pushes older than this when first seen are dropped, not sent: news that late is noise. */
const PUSH_FRESH_MINUTES = 60;
/** How many notifications one delivery round takes. */
const PUSH_BATCH = 100;

/**
 * Sends every notification not pushed yet to its person's devices, skipping muted groups.
 * Each is claimed (marked pushed) before sending, so two rounds at once never send twice;
 * a subscription the push service says is gone is forgotten. Returns how many were sent.
 */
export async function deliverPushes(
  db: DbExecutor,
  keys: VapidKeys,
  options: { now?: Date; send?: (target: PushTarget, message: PushMessage) => Promise<"sent" | "gone" | "failed"> } = {},
): Promise<number> {
  const now = options.now ?? new Date();
  const send = options.send ?? ((target, message) => sendPush(target, message, keys));
  // Too old to be worth a buzz: mark them handled without sending.
  await db
    .update(notifications)
    .set({ pushedAt: now })
    .where(and(isNull(notifications.pushedAt), lt(notifications.createdAt, new Date(now.getTime() - PUSH_FRESH_MINUTES * 60_000))));
  const claimed = await db
    .update(notifications)
    .set({ pushedAt: now })
    .where(
      inArray(
        notifications.id,
        db.select({ id: notifications.id }).from(notifications).where(isNull(notifications.pushedAt)).orderBy(notifications.createdAt).limit(PUSH_BATCH),
      ),
    )
    .returning({ userId: notifications.userId, kind: notifications.kind, text: notifications.text, href: notifications.href });
  if (claimed.length === 0) return 0;

  const userIds = [...new Set(claimed.map((n) => n.userId))];
  const subscriptions = await db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds));
  const mutes = await db.select().from(pushMutes).where(inArray(pushMutes.userId, userIds));
  const muted = new Set(mutes.map((m) => `${m.userId}:${m.kind}`));
  let sent = 0;
  for (const note of claimed) {
    const group = pushGroupOf(note.kind);
    if (group && muted.has(`${note.userId}:${group}`)) continue;
    for (const sub of subscriptions.filter((s) => s.userId === note.userId)) {
      const result = await send(sub, { title: "Turf Gong", body: note.text, href: note.href, tag: note.kind });
      if (result === "sent") sent += 1;
      if (result === "gone") await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
    }
  }
  return sent;
}

const HOUR = 3600_000;
/** When each reminder goes out, relative to the lock or kick-off. */
export const REMINDER_HOURS = { RSVP_BEFORE_LOCK: 6, DEADLINE_BEFORE_LOCK: 2, KICKOFF_SOON: 1 } as const;

/** Players on a game-day team that week, with their user and team. */
async function teamMembers(db: DbExecutor, gameweekId: string) {
  return db
    .select({ userId: players.userId, team: gameDayTeams.name, matchNumber: matches.number })
    .from(gameDayTeamPlayers)
    .innerJoin(gameDayTeams, eq(gameDayTeams.id, gameDayTeamPlayers.gameDayTeamId))
    .innerJoin(matches, eq(matches.id, gameDayTeamPlayers.matchId))
    .innerJoin(players, eq(players.id, gameDayTeamPlayers.playerId))
    .where(eq(matches.gameweekId, gameweekId))
    .orderBy(matches.number);
}

/**
 * Writes the game-day reminders that are due at `now`, each once per person (dedupe keys):
 * RSVP nudges for those who have not answered, the fantasy deadline for managers, "teams
 * are out" and "kick-off in an hour" for those on a team. Run it often (every few minutes
 * to every hour); running it again changes nothing.
 */
export async function queueReminders(db: DbExecutor, now = new Date()): Promise<void> {
  const t = now.getTime();
  // Only gameweeks whose reminders could be due: lock in the next 6 hours up to kick-off.
  const weeks = await db
    .select({ id: gameweeks.id, number: gameweeks.number, seasonId: gameweeks.seasonId, kickoffAt: gameweeks.kickoffAt })
    .from(gameweeks)
    .where(and(gt(gameweeks.kickoffAt, now), lt(gameweeks.kickoffAt, new Date(t + 12 * HOUR)), isNull(gameweeks.lockedAt)));

  for (const week of weeks) {
    const lock = teamsLockAt(week.kickoffAt).getTime();
    const kickoff = week.kickoffAt.getTime();
    const page = `/gameweeks/${week.id}`;

    if (t >= lock - REMINDER_HOURS.RSVP_BEFORE_LOCK * HOUR && t < lock) {
      const answered = db.select({ playerId: attendances.playerId }).from(attendances).where(and(eq(attendances.gameweekId, week.id), ne(attendances.rsvp, "NO_RESPONSE")));
      const waiting = await db.select({ userId: players.userId }).from(players).where(sql`${players.id} not in ${answered}`);
      await notify(db, waiting.map((w) => w.userId), {
        kind: "rsvp-reminder", text: `Gameweek ${week.number}: are you playing? RSVPs close in a few hours, and no answer costs ${-BONUS_POINTS.NO_RSVP} points.`, href: page,
        dedupe: (userId) => `rsvp:${week.id}:${userId}`,
      });
    }

    if (t >= lock - REMINDER_HOURS.DEADLINE_BEFORE_LOCK * HOUR && t < lock) {
      const managers = await db.select({ userId: fantasySquads.userId }).from(fantasySquads).where(eq(fantasySquads.seasonId, week.seasonId));
      await notify(db, managers.map((m) => m.userId), {
        kind: "deadline", text: `Fantasy deadline for Gameweek ${week.number} in ${REMINDER_HOURS.DEADLINE_BEFORE_LOCK} hours. Check your captain.`, href: "/fantasy",
        dedupe: (userId) => `deadline:${week.id}:${userId}`,
      });
    }

    if (t >= lock && t < kickoff) {
      const members = await teamMembers(db, week.id);
      for (const userId of new Set(members.map((m) => m.userId))) {
        const mine = members.filter((m) => m.userId === userId).map((m) => `${m.team} in match ${m.matchNumber}`);
        await notify(db, [userId], {
          kind: "teams-out", text: `Teams are out for Gameweek ${week.number}: you're on ${mine.join(", then ")}.`, href: `${page}/teams`,
          dedupe: (id) => `teams:${week.id}:${id}`,
        });
      }
    }

    if (t >= kickoff - REMINDER_HOURS.KICKOFF_SOON * HOUR && t < kickoff) {
      const members = await teamMembers(db, week.id);
      await notify(db, members.map((m) => m.userId), {
        kind: "kickoff-soon", text: `Kick-off in about an hour. See you on the turf.`, href: `${page}/teams`,
        dedupe: (userId) => `kickoff:${week.id}:${userId}`,
      });
    }
  }
}
