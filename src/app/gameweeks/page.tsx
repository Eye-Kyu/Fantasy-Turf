import Link from "next/link";
import { getDb } from "@/db/client";
import { teamsLockAt } from "@/lib/gameweek";
import { formatKickoff } from "@/lib/time";
import { listGameweeks, listSeasons } from "@/server/calendar";
import { requireUser } from "@/server/current-user";
import { Notices } from "../components";

const HOUR = 60 * 60 * 1000;

/** Played is grey, live red, locking within a day amber, the next fixture sky, the rest plain. */
function FixtureStatus({ kickoffAt, next, now }: { kickoffAt: Date; next: boolean; now: Date }) {
  const sinceKickoff = now.getTime() - kickoffAt.getTime();
  if (sinceKickoff >= 0 && sinceKickoff < MATCH_DAY_HOURS * HOUR) return <span className="status live">Live</span>;
  if (sinceKickoff >= 0) return <span className="status done">Played</span>;
  const untilLock = teamsLockAt(kickoffAt).getTime() - now.getTime();
  if (untilLock <= 0) return <span className="status soon">Teams locked</span>;
  if (untilLock < 24 * HOUR) return <span className="status soon">Locks soon</span>;
  return next ? <span className="status next">Next up</span> : <span className="status">Upcoming</span>;
}

/** How long after kick-off a game day counts as live on the fixtures list. */
const MATCH_DAY_HOURS = 3;

export default async function GameweeksPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { error } = await searchParams;
  const db = getDb();
  const [season] = await listSeasons(db);
  const weeks = season ? await listGameweeks(db, season.id) : [];
  const now = new Date();
  // The first gameweek still to kick off is the one people are looking for.
  const nextId = weeks.filter((w) => w.kickoffAt >= now).sort((a, b) => +a.kickoffAt - +b.kickoffAt)[0]?.id;

  return (
    <main>
      <header className="page-head">
        <h1>Games</h1>
        {season && <p>{season.name}</p>}
      </header>
      <Notices error={error} />
      {weeks.length === 0 ? (
        <div className="empty"><p>No gameweeks scheduled yet.</p></div>
      ) : (
        <ul className="tickets">
          {weeks.map((week) => (
            <li key={week.id}>
              <Link href={`/gameweeks/${week.id}`} className={`ticket${week.id === nextId ? " ticket-next" : ""}${week.kickoffAt < now ? " ticket-played" : ""}`}>
                <span className="ticket-stub">
                  <span className="ticket-label">GW</span>
                  <span className="ticket-number">{week.number}</span>
                </span>
                <span className="ticket-body">
                  <span className="row-title">Gameweek {week.number}</span>
                  <span className="meta">{formatKickoff(week.kickoffAt)}</span>
                </span>
                <FixtureStatus kickoffAt={week.kickoffAt} next={week.id === nextId} now={now} />

              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
