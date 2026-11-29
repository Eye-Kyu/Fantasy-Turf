/**
 * When the push work runs: after a change (a form action, so its notifications go out at
 * once), on a schedule (/api/cron/push, for the reminders), and at most every few minutes
 * from page views, so reminders still go out where nothing calls the schedule.
 */
import { getDb } from "@/db/client";
import { vapidFromEnv } from "@/lib/push";
import { awardClosedVotes } from "./achievements";
import { deliverPushes, queueReminders } from "./push";

/**
 * The scheduled work: awards player of the week badges for votes that closed, then (once
 * VAPID keys are set) writes due reminders and sends what is waiting.
 */
export async function runPushWork(now = new Date()): Promise<{ sent: number } | null> {
  const db = getDb();
  await awardClosedVotes(db, now);
  const keys = vapidFromEnv();
  if (!keys) return null;
  await queueReminders(db, now);
  return { sent: await deliverPushes(db, keys, { now }) };
}

const PAGE_VIEW_INTERVAL_MS = 5 * 60_000;
let lastPageViewRun = 0;

/** The page-view trigger: runs the push work if this server has not in the last few minutes. */
export async function runPushWorkOccasionally(): Promise<void> {
  const now = Date.now();
  if (now - lastPageViewRun < PAGE_VIEW_INTERVAL_MS) return;
  lastPageViewRun = now;
  await runPushWork(new Date(now));
}
