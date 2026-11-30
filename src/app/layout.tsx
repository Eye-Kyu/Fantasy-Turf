import type { ReactNode } from "react";
import Link from "next/link";
import { Gabarito, Manrope } from "next/font/google";
import { Bell, LogIn } from "lucide-react";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/server/current-user";
import { getRsvpGate } from "@/server/calendar";
import { RsvpGate } from "./rsvp-gate";
import { PointsStrip } from "./points-strip";
import { unreadCount } from "@/server/notifications";
import { logoutAction } from "./auth-actions";
import { NavTabs, type NavItem } from "./nav-tabs";
import { SignOutButton } from "./sign-out";
import { MeMenu } from "./me-menu";
import { PendingForms } from "./pending-forms";
import { OfflineBanner } from "./app-shell";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import { ThemeToggle } from "./theme-toggle";
import "./globals.css";

export const metadata = {
  title: "Turf Gong",
  description: "Weekly street football in Nairobi, with fantasy squads on top.",
  manifest: "/manifest.webmanifest",
};
// The masthead's colour in each theme, so the phone's browser bar matches it (the toggle
// updates it when someone switches).
export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#03160e" },
  ],
};

/**
 * Before first paint, for someone who never chose a theme: follow the device's setting.
 * (A chosen theme comes from the cookie, already on <html> in the server's HTML.)
 */
const SYSTEM_THEME_SCRIPT = `if(!document.documentElement.dataset.theme&&matchMedia("(prefers-color-scheme: light)").matches)document.documentElement.dataset.theme="light"`;

// Squeeze faces, self-hosted by next/font at build time (no request to Google at runtime).
const gabarito = Gabarito({ subsets: ["latin"], weight: ["800"], variable: "--font-gabarito", display: "swap" });
const manrope = Manrope({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-manrope", display: "swap" });

// Four sections, so the phone tab bar has room to breathe. Awards and players live under
// Table, bets under each match and the Me menu (see nav-tabs.tsx for which tab lights up).
const SECTIONS: NavItem[] = [
  { href: "/", label: "Home" },
  { href: "/gameweeks", label: "Games" },
  { href: "/fantasy", label: "Fantasy" },
  { href: "/leaderboard", label: "Table" },
];

export default async function RootLayout({ children, sheet }: { children: ReactNode; sheet: ReactNode }) {
  const user = await getCurrentUser();
  const admin: NavItem[] = [];
  if (user && can(user.role, "manageCalendar")) admin.push({ href: "/admin/calendar", label: "Calendar" });
  if (user && can(user.role, "adjustPoints")) admin.push({ href: "/admin/adjustments", label: "Points" });
  if (user && can(user.role, "manageViolations")) admin.push({ href: "/admin/violations", label: "Violations" });
  if (user && can(user.role, "inviteUsers")) admin.push({ href: "/admin/invites", label: "Invites" });
  if (user && can(user.role, "resetPasswords")) admin.push({ href: "/admin/resets", label: "Resets" });
  if (user && can(user.role, "setTraits")) admin.push({ href: "/admin/traits", label: "Traits" });
  const unread = user ? await unreadCount(getDb(), user.userId) : 0;
  // Match day: nobody gets past this screen until they answer the RSVP (see rsvpGateGameweek).
  const gate = user ? await getRsvpGate(getDb(), user.playerId) : null;
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang="en" className={`${gabarito.variable} ${manrope.variable}`} data-theme={theme} suppressHydrationWarning>
      <head>
        {!theme && <script dangerouslySetInnerHTML={{ __html: SYSTEM_THEME_SCRIPT }} />}
      </head>
      <body>
        <header className="masthead">
          <nav className="masthead-inner">
            <div className="masthead-top">
              <Link href="/" className="brand" aria-label="Turf Gong, home">
                <span className="crest" aria-hidden="true">TG</span>
                <span className="brand-name">Turf Gong</span>
              </Link>
              <div className="account">
                <ThemeToggle />
                {user ? (
                  <>
                    <Link href="/notifications" className="account-link bell" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}>
                      <Bell aria-hidden="true" />
                      {unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 9 ? "9+" : unread}</span>}
                    </Link>
                    <MeMenu
                      name={user.displayName ?? "You"}
                      playerId={user.playerId}
                      picture={
                        user.playerId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={`/api/players/${user.playerId}/picture${user.pictureVersion !== null ? `?v=${user.pictureVersion}` : ""}`} alt="" width={36} height={36} className="crest crest-photo" />
                        ) : (
                          <span className="crest" aria-hidden="true">{(user.displayName ?? "?").slice(0, 1).toUpperCase()}</span>
                        )
                      }
                      signOut={<SignOutButton action={logoutAction} />}
                    />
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
        {gate ? (
          <RsvpGate gameweek={gate} />
        ) : (
          <>
            {user && <Suspense fallback={null}><PointsStrip userId={user.userId} playerId={user.playerId} /></Suspense>}
            {children}
            {sheet}
          </>
        )}
        <footer className="site-footer">
          Crafted by <a href="https://studiomizani.com/" target="_blank" rel="noopener noreferrer">Studio Mizani</a>
        </footer>
        <Suspense fallback={null}><PendingForms /></Suspense>
      </body>
    </html>
  );
}
