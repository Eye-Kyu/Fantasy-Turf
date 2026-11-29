"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { z } from "zod";
import { PUSH_GROUP_KEYS, type PushGroup } from "@/lib/notification-kinds";
import { requireUser, toActor } from "@/server/current-user";
import { removePushSubscription, savePushSubscription, setPushMuted } from "@/server/push";
import { runFormAction } from "../action-helper";
import { markAllRead } from "@/server/notifications";

/** Clears the bell: every notification of the signed-in user becomes read. */
export async function markAllReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(getDb(), user.userId);
  revalidatePath("/", "layout");
  redirect("/notifications");
}

const subscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((url) => url.startsWith("https://"), "Push endpoints are https"),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

/** Saves this browser's push subscription for the signed-in user (called from PushSettings). */
export async function savePushAction(subscription: unknown): Promise<boolean> {
  const user = await requireUser();
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) return false;
  await savePushSubscription(getDb(), toActor(user), { endpoint: parsed.data.endpoint, ...parsed.data.keys });
  return true;
}

/** Forgets this browser's subscription (push turned off here). */
export async function removePushAction(endpoint: unknown): Promise<void> {
  const user = await requireUser();
  if (typeof endpoint !== "string") return;
  await removePushSubscription(getDb(), toActor(user), endpoint);
}

const muteSchema = z.object({ group: z.enum(PUSH_GROUP_KEYS as [PushGroup, ...PushGroup[]]), muted: z.enum(["true", "false"]).transform((v) => v === "true") });

/** Mutes or unmutes one group of pushes (an instant toggle). */
export async function pushMuteAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: muteSchema, page: () => "/notifications", invalidPage: "/notifications", notice: "push-settings",
    change: (actor, i) => setPushMuted(getDb(), actor, i.group, i.muted),
  });
}
