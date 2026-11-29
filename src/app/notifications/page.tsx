import Link from "next/link";
import { AtSign, Bell, CalendarClock, CheckCheck, Coins, Gavel, Lock, MessageCircle, Scale, Shirt, Timer, Users, type LucideIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { formatKickoff } from "@/lib/time";
import { requireUser } from "@/server/current-user";
import { listNotifications } from "@/server/notifications";
import { markAllReadAction, pushMuteAction, removePushAction, savePushAction } from "./actions";
import { PushSettings } from "./push-settings";
import { listPushMutes } from "@/server/push";

const ICON: Record<string, LucideIcon> = {
  fined: Gavel, "fine-voided": Gavel, "bets-settled": Coins, comment: MessageCircle, mention: AtSign, appeal: Scale, "appeal-resolved": Scale, "gameweek-locked": Lock,
  "rsvp-reminder": CalendarClock, deadline: Shirt, "teams-out": Users, "kickoff-soon": Timer,
};

export default async function NotificationsPage() {
  const user = await requireUser();
  const db = getDb();
  const { items, unread } = await listNotifications(db, user.userId);
  const muted = await listPushMutes(db, user.userId);

  return (
    <main className="narrow">
      <header className="page-head">
        <div className="section-head">
          <h1>Notifications</h1>
          {unread > 0 && (
            <form action={markAllReadAction}>
              <button type="submit" className="small ghost"><CheckCheck aria-hidden="true" />Mark all read</button>
            </form>
          )}
        </div>
        <p>{unread > 0 ? `${unread} new` : "You're all caught up."}</p>
      </header>
      <PushSettings publicKey={process.env.VAPID_PUBLIC_KEY ?? null} muted={[...muted]} save={savePushAction} remove={removePushAction} mute={pushMuteAction} />
      {items.length === 0 ? (
        <div className="empty"><p>Nothing yet. Fines, results, bets and replies to your matches show up here.</p></div>
      ) : (
        <ul className="plain card notifications">
          {items.map((n) => {
            const Icon = ICON[n.kind] ?? Bell;
            return (
              <li key={n.id} className={n.readAt ? undefined : "unread"}>
                <span className="event-icon"><Icon aria-hidden="true" /></span>
                <span className="row-main">
                  <Link href={n.href} className="row-title">{n.text}</Link>
                  <span className="meta">{formatKickoff(n.createdAt)}{n.readAt ? "" : ", new"}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
