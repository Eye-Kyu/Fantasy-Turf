import Link from "next/link";
import { LogIn, Newspaper, Shirt as ShirtIcon, Trophy, UserPlus } from "lucide-react";
import { getDb } from "@/db/client";
import { SOCIAL } from "@/lib/constants";
import { isGoing } from "@/lib/domain";
import { feedItemKey } from "@/lib/feed";
import { homePhase, pickHomeGameweek } from "@/lib/gameweek";
import { votePhase } from "@/lib/social";
import { getOwnRsvp, listAttendance, listGameweeks, listSeasons } from "@/server/calendar";
import { getCurrentUser, toActor } from "@/server/current-user";
import { getFantasyLeaderboard } from "@/server/fantasy-points";
import { getFeed } from "@/server/feed";
import { getGameweekRecap } from "@/server/recap";
import { getGroupPhotoId } from "@/server/photos";
import { runPushWorkOccasionally } from "@/server/push-runner";
import { after } from "next/server";
import { InstallButton } from "./app-shell";
import { Notices, Shirt } from "./components";
import { CountUp } from "./count-up";
import { FeedCard } from "./feed/feed-card";
import { GameDayCard } from "./game-day-card";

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

export default async function HomePage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; before?: string }> }) {
  const user = await getCurrentUser();
  const { error, saved, before } = await searchParams;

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
  const now = new Date();
  const actor = toActor(user);
  // Reminders go out even where nothing calls the schedule: the home page nudges it now and then.
  after(() => runPushWorkOccasionally().catch((error) => console.error("Push work failed", error)));
  const [season] = await listSeasons(db);
  const weeks = season ? await listGameweeks(db, season.id) : [];
  const current = pickHomeGameweek(weeks, now, SOCIAL.VOTE_WINDOW_HOURS);
  const phase = current ? homePhase(current, now) : null;
  const going = current
    ? (await listAttendance(db, current.id)).filter((p) => isGoing(p.rsvp)).map((p) => ({ playerId: p.playerId, name: p.displayName }))
    : [];
  const rsvp = current && user.playerId ? await getOwnRsvp(db, user.userId, current.id) : null;
  const recap = current && (phase === "live" || phase === "after") ? await getGameweekRecap(db, current.id, now) : null;
  const groupPhotoId = recap && current ? await getGroupPhotoId(db, current.id) : null;
  const voteOpen = current ? votePhase(current.kickoffAt, now) === "open" : false;
  // Your fantasy standing, in one line: what the home screen is for between game days.
  const standings = season ? await getFantasyLeaderboard(db, season.id) : [];
  const myIndex = standings.findIndex((s) => s.userId === user.userId);
  const mine = myIndex >= 0 ? standings[myIndex] : undefined;
  const beforeDate = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : undefined;
  const feed = await getFeed(db, actor, { before: beforeDate, now });

  return (
    <main className="home">
      <h1 className="visually-hidden">Home</h1>
      <Notices error={error} saved={saved} />
      {!beforeDate && (
        <>
          <div className="home-strip">
            {mine ? (
              <Link href="/fantasy" className="standing">
                <Trophy aria-hidden="true" />
                <span>Your squad: <strong><CountUp value={mine.total} /> pts</strong>, {ordinal(myIndex + 1)} of {standings.length}
                {mine.lastGameweek !== null && <> ({mine.lastGameweek} last gameweek)</>}</span>
              </Link>
            ) : (
              <Link href="/fantasy" className="standing"><ShirtIcon aria-hidden="true" /><span>Pick your fantasy squad</span></Link>
            )}
            <InstallButton />
          </div>
          {current && phase ? (
            <GameDayCard gameweek={current} phase={phase} now={now} rsvp={rsvp} going={going} recap={recap} voteOpen={voteOpen} photoId={groupPhotoId} />
          ) : (
            <div className="empty"><p>No game day is planned yet. {season ? "" : "The season starts soon."}</p></div>
          )}
        </>
      )}

      <section className="section feed" aria-labelledby="feed-head">
        <div className="section-head">
          <h2 id="feed-head"><Newspaper aria-hidden="true" />{beforeDate ? "Earlier" : "The touchline"}</h2>
          {beforeDate && <Link href="/">Back to the latest</Link>}
        </div>
        {feed.items.length === 0 ? (
          <div className="empty"><p>Nothing has happened yet. Goals, results, transfers and fines show up here.</p></div>
        ) : (
          <div className="feed-list">
            {feed.items.map((entry) => <FeedCard key={feedItemKey(entry)} entry={entry} page={beforeDate ? `/?before=${encodeURIComponent(before!)}` : "/"} now={now} />)}
          </div>
        )}
        {feed.nextBefore && (
          <Link href={`/?before=${encodeURIComponent(feed.nextBefore.toISOString())}`} className="button ghost feed-more">Show earlier</Link>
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
