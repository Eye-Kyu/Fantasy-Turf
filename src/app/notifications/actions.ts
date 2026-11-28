"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/current-user";
import { markAllRead } from "@/server/notifications";

/** Clears the bell: every notification of the signed-in user becomes read. */
export async function markAllReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(getDb(), user.userId);
  revalidatePath("/", "layout");
  redirect("/notifications");
}
