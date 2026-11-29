"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarCog, CalendarDays, Gavel, House, KeyRound, ListOrdered, Scale, Settings, Shirt, Sparkles, UserPlus, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  /** A shorter label for the phone tab bar, if the label would not fit there. */
  short?: string;
}

/** True when `pathname` is the tab's page or one of its sub-pages. */
function isCurrent(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Pages without a tab of their own, and the section tab they belong under: the Table hub's
 * other pages, and the match pages, which are part of Games.
 */
const SECTION_OF: readonly [prefix: string, tab: string][] = [
  ["/awards", "/leaderboard"],
  ["/predictions", "/leaderboard"],
  ["/players", "/leaderboard"],
  ["/pundits", "/leaderboard"],
  ["/matches", "/gameweeks"],
];

/** The path a tab should match: a page's own section when it has none of its own. */
function sectionPath(pathname: string): string {
  const hit = SECTION_OF.find(([prefix]) => isCurrent(pathname, prefix));
  return hit ? hit[1] : pathname;
}

/** A line icon per destination; decorative, the label carries the meaning. */
const ICONS: Record<string, LucideIcon> = {
  "/": House,
  "/gameweeks": CalendarDays,
  "/fantasy": Shirt,
  "/leaderboard": ListOrdered,
  "/admin/calendar": CalendarCog,
  "/admin/adjustments": Scale,
  "/admin/violations": Gavel,
  "/admin/invites": UserPlus,
  "/admin/resets": KeyRound,
  "/admin/traits": Sparkles,
};

function TabIcon({ href }: { href: string }) {
  const Icon = ICONS[href];
  return Icon ? <Icon aria-hidden="true" /> : null;
}

/**
 * The masthead's tab row, an icon on every tab; on phones the sections move to a bottom tab bar, as match apps do.
 * A client component only so it can mark the current tab; the list of links (including admin ones) is decided on the server.
 */
export function NavTabs({ items, admin }: { items: NavItem[]; admin: NavItem[] }) {
  const pathname = sectionPath(usePathname());
  // /fantasy/leaderboard belongs to Fantasy, not Leaderboard, so pick the longest match.
  const all = [...items, ...admin];
  const current = all
    .filter((item) => isCurrent(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const adminCurrent = admin.find((item) => item.href === current);

  return (
    <>
      <div className="tabs tabs-sections" role="navigation" aria-label="Sections">
        {items.map((item) => (
          <Link key={item.href} href={item.href} className="tab" aria-current={item.href === current ? "page" : undefined}>
            <TabIcon href={item.href} />
            <span className={item.short ? "tab-long" : undefined}>{item.label}</span>
            {item.short && <span className="tab-short">{item.short}</span>}
          </Link>
        ))}
      </div>
      {admin.length > 0 && (
        <div className="tabs tabs-admin" role="navigation" aria-label="Admin">
          {admin.map((item) => (
            <Link key={item.href} href={item.href} className="tab tab-admin" aria-current={item.href === current ? "page" : undefined}>
              <TabIcon href={item.href} />
              {item.label}
            </Link>
          ))}
        </div>
      )}
      {admin.length > 0 && (
        // Phones: the admin pages fold into one menu instead of a row that scrolls off screen.
        <details className="admin-menu">
          <summary className="tab">
            <Settings aria-hidden="true" />Admin{adminCurrent ? `: ${adminCurrent.label}` : ""}
          </summary>
          <div className="admin-menu-list" role="navigation" aria-label="Admin">
            {admin.map((item) => (
              <Link key={item.href} href={item.href} className="tab" aria-current={item.href === current ? "page" : undefined}>
                <TabIcon href={item.href} />
                {item.label}
              </Link>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
