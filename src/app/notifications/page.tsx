import Link from "next/link";
import { Bell, CheckCheck, Coins, Gavel, Lock, MessageCircle, Scale, type LucideIcon } from "lucide-react";
import { getDb } from "@/db/client";
import { formatKickoff } from "@/lib/time";
import { requireUser } from "@/server/current-user";
import { listNotifications } from "@/server/notifications";
import { markAllReadAction } from "./actions";

const ICON: Record<string, LucideIcon> = {
  fined: Gavel, "fine-voided": Gavel, "bets-settled": Coins, comment: MessageCircle, appeal: Scale, "appeal-resolved": Scale, "gameweek-locked": Lock,
};

export default async function NotificationsPage() {
  const user = await requireUser();
  const { items, unread } = await listNotifications(getDb(), user.userId);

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
