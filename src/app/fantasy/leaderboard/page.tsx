import Link from "next/link";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/current-user";
import { CHIP_INFO } from "@/lib/fantasy";
import { getCurrentSeason } from "@/server/fantasy";
import { getFantasyLeaderboard } from "@/server/fantasy-points";
import { playerCardHref } from "@/lib/links";
import { Avatar, PointsBadge, RankMark, Shirt } from "../../components";

const ROLE_TAG = { starter: null, substitute: "Came on", unused: null, boosted: "Boost" } as const;

export default async function FantasyLeaderboardPage() {
  const user = await requireUser();
  const db = getDb();
  const season = await getCurrentSeason(db);
  const rows = season ? await getFantasyLeaderboard(db, season.id) : [];
  const mySquad = rows.find((r) => r.userId === user.userId)?.squadId;

  return (
    <main>
      <header className="page-head">
        <Link href="/fantasy" className="crumb">My squad</Link>
        <h1>Fantasy leaderboard</h1>
        {season && <p>{season.name}</p>}
        <p>Counts locked gameweeks only. Tap a squad to see who scored for them last gameweek.</p>
      </header>
      {rows.length === 0 ? (
        <div className="empty"><p>No squads have scored yet.</p></div>
      ) : (
        <div className="ptable ptable-fantasy" role="list" aria-label="Fantasy standings">
          <div className="ptable-head" aria-hidden="true"><span>Pos</span><span>Squad</span><span>GW</span><span>Total</span></div>
          {rows.map((r, i) => (
            <details key={r.squadId} className={`ptable-row${r.userId === user.userId ? " me" : ""}`} role="listitem">
              <summary>
                <RankMark n={i + 1} previous={r.previousRank} />
                <span className="ptable-name">
                  <Shirt kit={r.kit} />
                  <span className="row-main"><strong>{r.squadName}</strong><span className="meta">{r.manager}</span></span>
                </span>
                <span className="ptable-gw"><span className="visually-hidden">Last gameweek </span>{r.lastGameweek ?? "–"}</span>
                <span className="ptable-pts"><PointsBadge kind="fantasy" value={r.total} /></span>
              </summary>
              <div className="ptable-body">
                {r.lastChip && <p><span className={`chip-tag chip-${r.lastChip.toLowerCase()}`}>{CHIP_INFO[r.lastChip].name}</span> played last gameweek</p>}
                {r.lastPlayers.length > 0 ? (
                  <ul className="ptable-players" aria-label="Last gameweek's players">
                    {r.lastPlayers.map((p) => (
                      <li key={p.playerId}>
                        <Avatar playerId={p.playerId} name={p.name} size="xs" />
                        <Link href={playerCardHref(p.playerId)} scroll={false}>{p.name}</Link>
                        {p.captain && <span className="meta" title="Captain">C</span>}
                        {ROLE_TAG[p.role] && <span className="meta">{ROLE_TAG[p.role]}</span>}
                        <PointsBadge kind="fantasy" value={p.points} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="meta">No points counted yet.</p>
                )}
                <div className="ptable-links">
                  <Link href={`/fantasy/squads/${r.squadId}`} className="button small">View team</Link>
                  {mySquad && r.squadId !== mySquad && <Link href={`/fantasy/compare?a=${mySquad}&b=${r.squadId}`} className="button small ghost">Compare</Link>}
                </div>
              </div>
            </details>
          ))}
        </div>
      )}
    </main>
  );
}
