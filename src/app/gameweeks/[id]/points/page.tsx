import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { getGameweek } from "@/server/calendar";
import { requireUser } from "@/server/current-user";
import { getGameweekPoints } from "@/server/points";
import { GameweekNav, PointsTable } from "../../../components";
import { LiveRefresh } from "../../../live-refresh";

export default async function GameweekPointsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const db = getDb();
  const gameweek = await getGameweek(db, id);
  if (!gameweek) notFound();
  const { final, rows } = await getGameweekPoints(db, id);

  return (
    <main>
      <header className="page-head">
        <Link href={`/gameweeks/${id}`} className="crumb">Gameweek {gameweek.number}</Link>
        <h1>Points</h1>
        <p>{final ? "Final" : "Provisional: can still change until the gameweek is locked"}</p>
      </header>
      <GameweekNav gameweekId={id} current="/points" organizer={can(user.role, "confirmAttendance")} />
      {!final && gameweek.kickoffAt.getTime() <= Date.now() && <LiveRefresh seconds={30} />}
      {rows.length === 0 ? <div className="empty"><p>No points yet.</p></div> : <PointsTable rows={rows} />}
      <p className="muted">Goal 2, assist 1, save or key tackle 1. +1 to everyone on a team that led by 2 at any point, +2 to everyone on a team that conceded 2 or fewer, +5 for man of the match. Fines and late drop-outs are deducted. Tap a name to see the sum.</p>
    </main>
  );
}
