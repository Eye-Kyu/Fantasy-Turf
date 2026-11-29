import { and, eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { notifications, pushSubscriptions } from "@/db/schema";
import { generateVapidKeys, type PushMessage, type PushTarget } from "@/lib/push";
import { kickoff, setupMatch } from "./match-test-utils";
import { notify } from "./notifications";
import { deliverPushes, listPushMutes, queueReminders, savePushSubscription, setPushMuted } from "./push";
import { makeUser, withRollback } from "./test-utils";

const keys = { ...generateVapidKeys(), subject: "mailto:league@example.com" };
const device = (n: number): PushTarget => ({ endpoint: `https://push.example.com/${crypto.randomUUID()}-${n}`, p256dh: "key", auth: "auth" });
const HOUR = 3600_000;

/** A fake push service that records what it was asked to send. */
function recorder(answer: "sent" | "gone" | "failed" = "sent") {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  return { sent, send: async (target: PushTarget, message: PushMessage) => (sent.push({ endpoint: target.endpoint, message }), answer) };
}

describe("push delivery", () => {
  it("sends each new notification once to every device, and skips muted groups", () =>
    withRollback(async (db) => {
      const now = new Date();
      const { actor } = await makeUser(db, "Pushy", "MANAGER");
      const phone = device(1);
      const laptop = device(2);
      await savePushSubscription(db, actor, phone);
      await savePushSubscription(db, actor, laptop);
      await notify(db, [actor.userId], { kind: "mention", text: "Kim mentioned you", href: "/talk/event/x" });
      await setPushMuted(db, actor, "fines", true);
      await notify(db, [actor.userId], { kind: "fined", text: "You were fined", href: "/gameweeks/x/fines" });

      const fake = recorder();
      await deliverPushes(db, keys, { now, send: fake.send });
      const mine = fake.sent.filter((s) => [phone.endpoint, laptop.endpoint].includes(s.endpoint));
      expect(mine.map((s) => s.message.body)).toEqual(["Kim mentioned you", "Kim mentioned you"]);
      expect(mine[0]!.message).toMatchObject({ href: "/talk/event/x", tag: "mention" });
      expect([...(await listPushMutes(db, actor.userId))]).toEqual(["fines"]);

      const again = recorder();
      await deliverPushes(db, keys, { now, send: again.send });
      expect(again.sent.filter((s) => s.endpoint === phone.endpoint)).toHaveLength(0);
    }));

  it("forgets a device the push service says is gone, and drops stale news unsent", () =>
    withRollback(async (db) => {
      const now = new Date();
      const { actor } = await makeUser(db, "Gone", "MANAGER");
      const phone = device(3);
      await savePushSubscription(db, actor, phone);
      await db.insert(notifications).values({ userId: actor.userId, kind: "comment", text: "Old news", href: "/", createdAt: new Date(now.getTime() - 3 * HOUR) });
      await notify(db, [actor.userId], { kind: "comment", text: "New", href: "/" });

      const fake = recorder("gone");
      await deliverPushes(db, keys, { now, send: fake.send });
      expect(fake.sent.filter((s) => s.endpoint === phone.endpoint).map((s) => s.message.body)).toEqual(["New"]);
      expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, phone.endpoint))).toHaveLength(0);
      const pending = await db.select().from(notifications).where(and(eq(notifications.userId, actor.userId)));
      expect(pending.every((n) => n.pushedAt !== null)).toBe(true);
    }));
});

describe("game-day reminders", () => {
  it("nudges those who have not answered, tells teams they're out and that kick-off is near, each once", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const late = await makeUser(db, "Late", "MANAGER");
      const kinds = async (userId: string) =>
        (await db.select({ kind: notifications.kind }).from(notifications).where(eq(notifications.userId, userId))).map((n) => n.kind).sort();

      await queueReminders(db, new Date(kickoff.getTime() - 5 * HOUR)); // 2 hours before the lock
      await queueReminders(db, new Date(kickoff.getTime() - 4 * HOUR)); // again: nothing new
      expect(await kinds(late.actor.userId)).toEqual(["rsvp-reminder"]);
      expect(await kinds(s.a1.actor.userId)).toEqual([]); // answered Going

      await queueReminders(db, new Date(kickoff.getTime() - 2 * HOUR)); // teams locked
      await queueReminders(db, new Date(kickoff.getTime() - 30 * 60_000)); // half an hour to go
      await queueReminders(db, new Date(kickoff.getTime() - 20 * 60_000));
      expect(await kinds(s.a1.actor.userId)).toEqual(["kickoff-soon", "teams-out"]);
      const [teamsOut] = await db
        .select({ text: notifications.text })
        .from(notifications)
        .where(and(eq(notifications.userId, s.b1.actor.userId), inArray(notifications.kind, ["teams-out"])));
      expect(teamsOut!.text).toContain("you're on Team B in match 1");
    }));
});
