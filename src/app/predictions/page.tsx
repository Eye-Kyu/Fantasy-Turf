import Link from "next/link";
import { getDb } from "@/db/client";
import { PREDICTION } from "@/lib/constants";
import { playerCardHref } from "@/lib/links";
import { getCurrentSeason } from "@/server/fantasy";
import { requireUser } from "@/server/current-user";
import { getPredictionTable } from "@/server/predictions";
import { Avatar, Rank, TableNav } from "../components";

/** The season's score predictions table: anyone can play, nothing else changes. */
export default async function PredictionsPage() {
  const user = await requireUser();
  const db = getDb();
  const season = await getCurrentSeason(db);
  const table = season ? await getPredictionTable(db, season.id) : [];

  return (
    <main>
      <header className="page-head">
        <h1>Predictions</h1>
        <p>Exact score {PREDICTION.EXACT} points, right result {PREDICTION.RESULT}. Predict each match on its gameweek page until kick-off.</p>
      </header>
      <TableNav current="/predictions" />
      {table.length === 0 ? (
        <div className="empty"><p>No predictions have been scored yet. <Link href="/gameweeks">Pick a gameweek</Link> and call the scores.</p></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th scope="col">#</th><th scope="col">Player</th><th scope="col" className="num">Exact</th><th scope="col" className="num">Result</th><th scope="col" className="num">Pts</th></tr>
            </thead>
            <tbody>
              {table.map((row, i) => (
                <tr key={row.userId} className={row.userId === user.userId ? "me" : undefined}>
                  <td><Rank n={i + 1} /></td>
                  <td>
                    {row.playerId ? (
                      <Link href={playerCardHref(row.playerId)} scroll={false} className="person"><Avatar playerId={row.playerId} name={row.name} />{row.name}</Link>
                    ) : row.name}
                  </td>
                  <td className="num">{row.exact}</td>
                  <td className="num">{row.results}</td>
                  <td className="num"><strong>{row.points}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
