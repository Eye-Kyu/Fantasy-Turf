import Link from "next/link";
import { getDb } from "@/db/client";
import { getMyPointsSummary } from "@/server/fantasy-points";
import { PointsBadge } from "./components";

/**
 * Always-on points under the masthead: the manager's fantasy points and their own matchday
 * points, for the latest gameweek under way or played and for the season. Fantasy and
 * matchday use their own badge colours everywhere (see PointsBadge).
 */
export async function PointsStrip({ userId, playerId }: { userId: string; playerId: string | null }) {
  const summary = await getMyPointsSummary(getDb(), userId, playerId);
  if (!summary) return null;
  const show = (value: number | null) => (value === null ? "–" : value);
  return (
    <aside className="points-strip" aria-label="Your points">
      <div className="points-strip-inner">
        <Link href={`/fantasy?tab=points&gw=${summary.gameweekId}`} className="points-strip-gw">
          GW{summary.gameweekNumber}
          {summary.live && <span className="status live pulse">Live</span>}
        </Link>
        <Link href={`/fantasy?tab=points&gw=${summary.gameweekId}`} className="points-strip-group">
          <PointsBadge kind="fantasy" value={show(summary.fantasyGameweek)} label="Fantasy" />
          <span className="meta">Season {show(summary.fantasySeason)}</span>
        </Link>
        {playerId && (
          <Link href={`/gameweeks/${summary.gameweekId}/points`} className="points-strip-group">
            <PointsBadge kind="matchday" value={show(summary.matchdayGameweek)} label="Matchday" />
            <span className="meta">Season {show(summary.matchdaySeason)}</span>
          </Link>
        )}
      </div>
    </aside>
  );
}
