import Link from "next/link";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/current-user";
import { CHIP_INFO } from "@/lib/fantasy";
import { getCurrentSeason } from "@/server/fantasy";
import { getFantasyLeaderboard } from "@/server/fantasy-points";
import { Rank } from "../../components";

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
        <p>Counts locked gameweeks only. Tap a manager to see their squad once a gameweek’s teams lock.</p>
      </header>
      {rows.length === 0 ? (
        <div className="empty"><p>No squads have scored yet.</p></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>#</th><th>Manager</th><th>Last gameweek</th><th>Total</th><th><span className="visually-hidden">Compare</span></th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.squadId} className={r.userId === user.userId ? "me" : undefined}>
                  <Rank n={i + 1} previous={r.previousRank} /><td className="wrap"><Link href={`/fantasy/squads/${r.squadId}`}><strong>{r.manager}</strong></Link></td><td>{r.lastGameweek ?? "–"}{r.lastChip && <> <span className={`chip-tag chip-${r.lastChip.toLowerCase()}`}>{CHIP_INFO[r.lastChip].name}</span></>}</td><td className="total">{r.total}</td>
                  <td>{mySquad && r.squadId !== mySquad && <Link href={`/fantasy/compare?a=${mySquad}&b=${r.squadId}`} className="button small ghost">Compare</Link>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
