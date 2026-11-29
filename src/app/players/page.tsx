import Link from "next/link";
import { playerCardHref } from "@/lib/links";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/current-user";
import { listPlayers } from "@/server/players";
import { getCurrentSeason } from "@/server/fantasy";
import { getRecentForm } from "@/server/form";
import { Avatar, FormBars, TableNav } from "../components";

export default async function PlayersPage() {
  await requireUser();
  const db = getDb();
  const players = await listPlayers(db);
  const season = await getCurrentSeason(db);
  const recent = season ? await getRecentForm(db, season.id) : { gameweeks: [], form: new Map<string, number[]>() };

  return (
    <main>
      <header className="page-head"><h1>Players</h1></header>
      <TableNav current="/players" />
      {players.length === 0 ? (
        <div className="empty"><p>No players yet.</p></div>
      ) : (
        <ul className="plain card">
          {players.map((player) => (
            <li key={player.id}>
              <Link href={playerCardHref(player.id)} scroll={false} className="row-title person"><Avatar playerId={player.id} name={player.displayName} />{player.displayName}</Link>
              <span className="row-actions">
                <FormBars points={recent.form.get(player.id) ?? []} gameweeks={recent.gameweeks} />
                <span className="row-figure" title="Rating">{Math.round(player.rating)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
