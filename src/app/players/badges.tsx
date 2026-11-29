import { ACHIEVEMENT_INFO, ACHIEVEMENT_KINDS } from "@/lib/achievements";
import type { Badge } from "@/server/achievements";

/** A player's badges, one per kind with how many times it was earned, in the catalogue's order. */
export function Badges({ badges }: { badges: readonly Badge[] }) {
  if (badges.length === 0) return null;
  const counts = new Map<string, number>();
  for (const b of badges) counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1);
  return (
    <ul className="badges" aria-label="Badges">
      {ACHIEVEMENT_KINDS.filter((kind) => counts.has(kind)).map((kind) => (
        <li key={kind} title={ACHIEVEMENT_INFO[kind].description}>
          <span className="badge-emoji" aria-hidden="true">{ACHIEVEMENT_INFO[kind].emoji}</span>
          <span>{ACHIEVEMENT_INFO[kind].label}{counts.get(kind)! > 1 && <span className="meta"> ×{counts.get(kind)}</span>}</span>
        </li>
      ))}
    </ul>
  );
}
