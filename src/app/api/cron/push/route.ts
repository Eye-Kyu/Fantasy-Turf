import { runPushWork } from "@/server/push-runner";

/**
 * The schedule for phone reminders: call it every 10 to 15 minutes with
 * `Authorization: Bearer $CRON_SECRET` (a homelab crontab, or any cron service).
 * It writes the reminders that are due and sends whatever is waiting.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await runPushWork();
  return Response.json(result ?? { sent: 0, note: "VAPID keys are not set" });
}
