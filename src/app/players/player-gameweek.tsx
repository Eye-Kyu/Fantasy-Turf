import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CHIP_INFO } from "@/lib/fantasy";
import { requireUser } from "@/server/current-user";
import { getPlayerGameweek, type PlayerGameweek as PlayerGameweekData } from "@/server/player-gameweek";
import { Avatar, PointsBadge, PointsExplained } from "../components";

/** How the player's matchday points turned into fantasy points for the viewer's squad. */
function fantasyLine(f: NonNullable<PlayerGameweekData["fantasy"]>, matchday: number): string {
  switch (f.role) {
    case "starter":
      if (f.points === matchday * f.multiplier && f.multiplier > 1) return `Captain: ${matchday} × ${f.multiplier}`;
      return f.points === matchday ? "Started" : "Started but did not play: only deductions count";
    case "substitute":
      return "Came on from the bench";
    case "boosted":
      return `Bench, counted by ${CHIP_INFO.BENCH_BOOST.name}`;
    case "unused":
      return "Bench, not needed: does not count";
  }
}

/**
 * One player's gameweek: what they earned on the pitch (matchday points, line by line,
 * with the fines by name) and, if they were in the viewer's lineup, the fantasy points
 * they gave that squad. Opened as a sheet from a shirt on the fantasy pitch.
 */
export async function PlayerGameweek({ playerId, gameweekId, squadId }: { playerId: string; gameweekId: string; squadId?: string }) {
  if (!z.uuid().safeParse(playerId).success || !z.uuid().safeParse(gameweekId).success) notFound();
  const otherSquad = squadId && z.uuid().safeParse(squadId).success ? squadId : undefined;
  const user = await requireUser();
  const data = await getPlayerGameweek(getDb(), playerId, gameweekId, user.userId, new Date(), otherSquad);
  if (!data) notFound();
  const { matchday, fantasy } = data;

  return (
    <div className="player-card player-gameweek">
      <div className="player-card-head">
        <Avatar playerId={playerId} name={data.displayName} size="l" />
        <div>
          <p className="player-card-name">{data.displayName}</p>
          <p className="meta">Gameweek {data.gameweekNumber}{data.final ? "" : " · provisional"}</p>
        </div>
      </div>

      <section aria-labelledby="pg-matchday">
        <h3 id="pg-matchday" className="pg-head">Matchday points <PointsBadge kind="matchday" value={matchday.total} /></h3>
        <dl className="stat-grid">
          <div><dt>Played</dt><dd>{matchday.matchesPlayed}</dd></div>
          <div><dt>Goals</dt><dd>{matchday.goals}</dd></div>
          <div><dt>Assists</dt><dd>{matchday.assists}</dd></div>
          <div><dt>Saves + tackles</dt><dd>{matchday.saves + matchday.keyTackles}</dd></div>
        </dl>
        <PointsExplained row={matchday} />
        {data.fines.length > 0 && (
          <ul className="plain pg-fines" aria-label="Fines">
            {data.fines.map((f, i) => (
              <li key={i}><span className="row-title">{f.violation}</span><span className="row-figure loss">−{f.points}</span></li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pg-fantasy">
        <h3 id="pg-fantasy" className="pg-head">
          Fantasy points {fantasy && <PointsBadge kind="fantasy" value={fantasy.points} />}
        </h3>
        {fantasy ? (
          <dl className="explain-lines">
            <div><dt>{fantasy.squadName}: {fantasyLine(fantasy, matchday.total)}</dt><dd>{fantasy.points}</dd></div>
            {fantasy.chip && <div><dt>Chip played</dt><dd>{CHIP_INFO[fantasy.chip].name}</dd></div>}
          </dl>
        ) : (
          <p className="muted">{otherSquad ? "Not in this lineup" : "Not in your lineup"} this gameweek.</p>
        )}
      </section>

      <Link href={`/players/${playerId}`} className="button ghost">Full profile<ChevronRight aria-hidden="true" /></Link>
    </div>
  );
}
