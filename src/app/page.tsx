import Link from "next/link";
import { CalendarDays, Check, ChevronRight, Clock, ListOrdered, Lock, LogIn, Shirt as ShirtIcon, Trophy, UserPlus, UserRound, X } from "lucide-react";
import { getDb } from "@/db/client";
import { areRsvpsOpen, teamsLockAt } from "@/lib/gameweek";
import { formatCountdown, formatKickoff } from "@/lib/time";
import { getNextGameweek, getOwnRsvp, listSeasons } from "@/server/calendar";
import { getFantasyLeaderboard } from "@/server/fantasy-points";
import { getCurrentUser } from "@/server/current-user";
import { getSeasonTotals } from "@/server/points";
import { Notices, Shirt } from "./components";
import { rsvpAction } from "./gameweeks/actions";
import { CountUp } from "./count-up";
import { InstallButton } from "./app-shell";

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

export default async function HomePage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await getCurrentUser();
  const { error, saved } = await searchParams;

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
  const now = new Date();
  const rsvp = next && user.playerId ? await getOwnRsvp(db, user.userId, next.id) : null;
  const rsvpOpen = next ? areRsvpsOpen(next.kickoffAt, now) : false;
  const countdown = next ? formatCountdown(teamsLockAt(next.kickoffAt), now) : null;
  // Your fantasy standing, in one line: what the home screen is for between game days.
  const standings = season ? await getFantasyLeaderboard(db, season.id) : [];
  const myIndex = standings.findIndex((s) => s.userId === user.userId);
  const mine = myIndex >= 0 ? standings[myIndex] : undefined;

  return (
    <main className="home">
      <Notices error={error} saved={saved} />
      <section className="cover">
        <div className="cover-copy">
          {season && <p className="cover-issue"><CalendarDays aria-hidden="true" />{season.name}</p>}
          <h1>Turf Gong</h1>
          {mine ? (
            <p className="standing">
              <Trophy aria-hidden="true" />
              <span>Your squad: <strong><CountUp value={mine.total} /> pts</strong>, {ordinal(myIndex + 1)} of {standings.length}
              {mine.lastGameweek !== null && <> ({mine.lastGameweek} last gameweek)</>}</span>
            </p>
          ) : (
            <p>Weekly street football in Nairobi, with fantasy squads on top.</p>
          )}
          <div className="band-actions">
            <Link href="/fantasy" className="button"><ShirtIcon aria-hidden="true" />Pick your team</Link>
            {user.playerId && <Link href={`/players/${user.playerId}`} className="button ghost"><UserRound aria-hidden="true" />Go to your profile</Link>}
            <InstallButton />
          </div>
        </div>
        {next ? (
          // The next match is the screen's one raised card: the gameweek set as a figure, and your answer.
          <div className="next-match">
            <span className="next-match-gw"><span>Gameweek</span><strong>{next.number}</strong>{countdown && rsvpOpen && <span className="status soon">locks in {countdown}</span>}</span>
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
            {rsvp && rsvpOpen && (
              <div className="next-match-rsvp">
                <span>Are you playing?</span>
                {(["GOING", "NOT_GOING"] as const).map((status) => (
                  <form key={status} action={rsvpAction}>
                    <input type="hidden" name="gameweekId" value={next.id} />
                    <input type="hidden" name="status" value={status} />
                    <input type="hidden" name="from" value="home" />
                    <button type="submit" className={`small${rsvp === status ? "" : " ghost"}`} aria-pressed={rsvp === status}>
                      {status === "GOING" ? <><Check aria-hidden="true" />Going</> : <><X aria-hidden="true" />Not going</>}
                    </button>
                  </form>
                ))}
              </div>
            )}
            <Link href={`/gameweeks/${next.id}`} className="next-match-go">RSVPs and teams<ChevronRight aria-hidden="true" /></Link>
          </div>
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

/** "1st", "2nd", "3rd", "11th". */
function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}
