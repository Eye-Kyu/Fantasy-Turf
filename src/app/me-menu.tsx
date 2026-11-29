"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Bell, Coins, UserRound } from "lucide-react";

/**
 * The signed-in person's menu behind their picture in the masthead: profile, bets,
 * notifications and signing out. A plain <details>, so it works before any script runs;
 * the script only closes it after a link is followed or a tap lands outside it.
 */
export function MeMenu({ name, picture, playerId, signOut }: {
  name: string;
  picture: ReactNode;
  playerId: string | null;
  signOut: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    ref.current?.removeAttribute("open");
  }, [pathname]);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) ref.current.removeAttribute("open");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  return (
    <details className="me-menu" ref={ref}>
      <summary className="account-link me-summary" aria-label={`${name}: your menu`}>
        {picture}
        <span className="me-name">{name}</span>
      </summary>
      <div className="me-menu-list" role="navigation" aria-label="Your pages">
        {playerId && <Link href={`/players/${playerId}`} className="tab"><UserRound aria-hidden="true" />My profile</Link>}
        <Link href="/bets" className="tab"><Coins aria-hidden="true" />My bets</Link>
        <Link href="/notifications" className="tab"><Bell aria-hidden="true" />Notifications</Link>
        {signOut}
      </div>
    </details>
  );
}
