import Link from "next/link";
import { CalendarDays, ChevronRight, Clock, ListOrdered, Lock, LogIn, Shirt as ShirtIcon, UserPlus, UserRound } from "lucide-react";
import { getDb } from "@/db/client";
import { teamsLockAt } from "@/lib/gameweek";
import { formatKickoff } from "@/lib/time";
import { getNextGameweek, listSeasons } from "@/server/calendar";
import { getCurrentUser } from "@/server/current-user";
import { getSeasonTotals } from "@/server/points";
import { Shirt } from "./components";

/** The programme cover's pitch: the 1-2-1 diamond a four-a-side squad lines up in. */
function CoverPitch() {
  return (
    <div className="cover-pitch" aria-hidden="true">
      <span className="pitch-lines" />
      <div className="pitch-row"><Shirt /></div>
      <div className="pitch-row"><Shirt /><Shirt /></div>
      <div className="pitch-row"><Shirt /></div>
    </div>
  );
}

export default async function HomePage() {
  const user = await getCurrentUser();

  if (!user) {
    return (
      <main className="home">
        <section className="cover">
          <div className="cover-copy">
            <h1>Turf Gong</h1>
            <p>Weekly street football in Nairobi, with fantasy squads on top.</p>
            <div className="band-actions">
              <Link href="/register" className="button"><UserPlus aria-hidden="true" />Join the league</Link>
              <Link href="/login" className="button ghost"><LogIn aria-hidden="true" />Sign in</Link>
            </div>
          </div>
          <CoverPitch />
        </section>
      </main>
    );
  }

  const db = getDb();
  const [season] = await listSeasons(db);
  const next = await getNextGameweek(db);
  const table = season ? (await getSeasonTotals(db, season.id)).slice(0, 5) : [];

  return (
    <main className="home">
      <section className="cover">
        <div className="cover-copy">
          {season && <p className="cover-issue"><CalendarDays aria-hidden="true" />{season.name}</p>}
          <h1>Turf Gong</h1>
          <p>Weekly street football in Nairobi, with fantasy squads on top.</p>
          <div className="band-actions">
            <Link href="/fantasy" className="button"><ShirtIcon aria-hidden="true" />Pick your team</Link>
            {user.playerId && <Link href={`/players/${user.playerId}`} className="button ghost"><UserRound aria-hidden="true" />Go to your profile</Link>}
          </div>
        </div>
        {next ? (
          // The next match is the screen's one raised card: the gameweek set as a figure.
          <Link href={`/gameweeks/${next.id}`} className="next-match">
            <span className="next-match-gw"><span>Gameweek</span><strong>{next.number}</strong></span>
            <dl>
              <div>
                <dt><Clock aria-hidden="true" /></dt>
                <dd><small>Next kickoff</small>{formatKickoff(next.kickoffAt)}</dd>
              </div>
              <div>
                <dt><Lock aria-hidden="true" /></dt>
                <dd><small>Teams lock</small>{formatKickoff(teamsLockAt(next.kickoffAt))}</dd>
              </div>
            </dl>
            <span className="next-match-go">RSVP and teams<ChevronRight aria-hidden="true" /></span>
          </Link>
        ) : (
          <CoverPitch />
        )}
      </section>

      <section className="section" aria-labelledby="table-head">
        <div className="section-head">
          <h2 id="table-head"><ListOrdered aria-hidden="true" />Top of the table</h2>
          <Link href="/leaderboard">Full leaderboard</Link>
        </div>
        {table.length === 0 ? (
          <div className="empty"><p>No points yet.</p></div>
        ) : (
          <ol className="podium">
            {table.map((row, i) => (
              <li key={row.playerId} className={row.playerId === user.playerId ? "me" : undefined}>
                <span className="podium-rank">{i + 1}</span>
                <a href={`/players/${row.playerId}`} className="podium-name">{row.displayName}</a>
                <span className="podium-pts"><strong>{row.total}</strong> pts</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
