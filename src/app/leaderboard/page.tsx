import { getDb } from "@/db/client";
import { hasLiveGameweek, listSeasons } from "@/server/calendar";
import { requireUser } from "@/server/current-user";
import { getSeasonTotals } from "@/server/points";
import Link from "next/link";
import { PointsTable, TableNav } from "../components";
import { LiveRefresh } from "../live-refresh";

export default async function LeaderboardPage() {
  await requireUser();
  const db = getDb();
  const [season] = await listSeasons(db);
  const rows = season ? await getSeasonTotals(db, season.id) : [];
  const live = season ? await hasLiveGameweek(db, season.id) : false;

  return (
    <main>
      <header className="page-head">
        <h1>Table</h1>
        <p>{season ? `${season.name}: ` : ""}real match points for every player. Fantasy squads have <Link href="/fantasy/leaderboard">their own table</Link>.</p>
      </header>
      <TableNav current="/leaderboard" />
      {live && <LiveRefresh seconds={30} />}
      {rows.length === 0 ? <div className="empty"><p>No points yet.</p></div> : <PointsTable rows={rows} />}
    </main>
  );
}
