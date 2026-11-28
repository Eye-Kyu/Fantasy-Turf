import type { ReactNode } from "react";
import Link from "next/link";
import { Gabarito, Manrope } from "next/font/google";
import { Bell, LogIn, UserRound } from "lucide-react";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/server/current-user";
import { unreadCount } from "@/server/notifications";
import { logoutAction } from "./auth-actions";
import { NavTabs, type NavItem } from "./nav-tabs";
import { SignOutButton } from "./sign-out";
import { PendingForms } from "./pending-forms";
import { OfflineBanner } from "./app-shell";
import { Suspense } from "react";
import "./globals.css";

export const metadata = {
  title: "Turf Gong",
  description: "Weekly street football in Nairobi, with fantasy squads on top.",
  manifest: "/manifest.webmanifest",
};
// The masthead's deep green (--color-paper-4), so the phone's browser bar matches it.
export const viewport = { themeColor: "#03160e" };

// Squeeze faces, self-hosted by next/font at build time (no request to Google at runtime).
const gabarito = Gabarito({ subsets: ["latin"], weight: ["800"], variable: "--font-gabarito", display: "swap" });
const manrope = Manrope({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-manrope", display: "swap" });

const SECTIONS: NavItem[] = [
  { href: "/gameweeks", label: "Games" },
  { href: "/fantasy", label: "Fantasy" },
  { href: "/leaderboard", label: "Leaderboard", short: "Table" },
  { href: "/awards", label: "Awards" },
  { href: "/bets", label: "Bets" },
  { href: "/players", label: "Players" },
];

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  const admin: NavItem[] = [];
  if (user && can(user.role, "manageCalendar")) admin.push({ href: "/admin/calendar", label: "Calendar" });
  if (user && can(user.role, "adjustPoints")) admin.push({ href: "/admin/adjustments", label: "Points" });
  if (user && can(user.role, "manageViolations")) admin.push({ href: "/admin/violations", label: "Violations" });
  if (user && can(user.role, "inviteUsers")) admin.push({ href: "/admin/invites", label: "Invites" });
  if (user && can(user.role, "resetPasswords")) admin.push({ href: "/admin/resets", label: "Resets" });
  if (user && can(user.role, "setTraits")) admin.push({ href: "/admin/traits", label: "Traits" });
  const unread = user ? await unreadCount(getDb(), user.userId) : 0;

  return (
    <html lang="en" className={`${gabarito.variable} ${manrope.variable}`}>
      <body>
        <header className="masthead">
          <nav className="masthead-inner">
            <div className="masthead-top">
              {user?.displayName ? (
                // Signed in, the masthead greets the player rather than naming the app.
                <Link href="/" className="brand" aria-label={`${user.displayName}, home`}>
                  {user.pictureVersion !== null && user.playerId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/players/${user.playerId}/picture?v=${user.pictureVersion}`} alt="" width={36} height={36} className="crest crest-photo" />
                  ) : (
                    <span className="crest" aria-hidden="true">{user.displayName.slice(0, 1).toUpperCase()}</span>
                  )}
                  <span className="brand-name">{user.displayName}</span>
                </Link>
              ) : (
                <Link href="/" className="brand" aria-label="Turf Gong, home">
                  <span className="crest" aria-hidden="true">TG</span>
                  <span>Turf Gong</span>
                </Link>
              )}
              <div className="account">
                {user ? (
                  <>
                    <Link href="/notifications" className="account-link bell" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
                      <Bell aria-hidden="true" />
                      {unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
                    </Link>
                    {user.playerId && (
                      <Link href={`/players/${user.playerId}`} className="account-link" aria-label="My profile">
                        <UserRound aria-hidden="true" /><span>My profile</span>
                      </Link>
                    )}
                    <SignOutButton action={logoutAction} />
                  </>
                ) : (
                  <Link href="/login" className="account-link"><LogIn aria-hidden="true" /><span>Sign in</span></Link>
                )}
              </div>
            </div>
            <div className="tab-row">
              <NavTabs items={SECTIONS} admin={admin} />
            </div>
          </nav>
        </header>
        <OfflineBanner />
        {children}
        <Suspense fallback={null}><PendingForms /></Suspense>
      </body>
    </html>
  );
}
