import Link from "next/link";
import { CalendarDays, Check, ChevronRight, Clock, Coins, Shirt as ShirtIcon, Star, Users, X } from "lucide-react";
import type { HomePhase } from "@/lib/gameweek";
import { teamsLockAt } from "@/lib/gameweek";
import { type GameweekRecap, recapHighlights } from "@/lib/share";
import { formatCountdown, formatKickoff } from "@/lib/time";
import { AvatarStack } from "./components";
import { rsvpAction } from "./gameweeks/actions";

const PHASE_STATUS: Record<HomePhase, { label: string; className: string }> = {
  rsvp: { label: "RSVPs open", className: "next" },
  locked: { label: "Teams are out", className: "soon" },
  live: { label: "Live", className: "live pulse" },
  after: { label: "Full time", className: "done" },
};

/** Each match's score as a row that opens the match. */
function Results({ results }: { results: GameweekRecap["results"] }) {
  if (results.length === 0) return <p className="gd-quiet">No matches yet.</p>;
  return (
    <ul className="gd-results">
      {results.map((r) => {
        const [home, away] = r.teams;
        const row = <>{home?.name} <strong>{home?.goals ?? 0}–{away?.goals ?? 0}</strong> {away?.name}</>;
        return <li key={r.matchNumber}>{r.matchId ? <Link href={`/matches/${r.matchId}`}>{row}<ChevronRight aria-hidden="true" /></Link> : row}</li>;
      })}
    </ul>
  );
}

/**
 * The home screen's one raised card: what to do about this week's game right now. Before
 * the lock you answer and pick your team; then the teams are out; then the matches are
 * live; afterwards the results and the vote. One primary action at each stage.
 */
export function GameDayCard({ gameweek, phase, now, rsvp, going, recap, voteOpen }: {
  gameweek: { id: string; number: number; kickoffAt: Date };
  phase: HomePhase;
  now: Date;
  /** The viewer's own answer, or null if they have no player profile. */
  rsvp: "GOING" | "NOT_GOING" | "NO_RESPONSE" | null;
  going: readonly { playerId: string; name: string }[];
  recap: GameweekRecap | null;
  voteOpen: boolean;
}) {
  const status = PHASE_STATUS[phase];
  const page = `/gameweeks/${gameweek.id}`;
  const lockIn = formatCountdown(teamsLockAt(gameweek.kickoffAt), now);
  const kickoffIn = formatCountdown(gameweek.kickoffAt, now);
  const highlights = recap ? recapHighlights(recap).slice(0, 2) : [];

  return (
    <section className="next-match gameday" aria-labelledby="gameday-head">
      <header className="next-match-gw">
        <span>Gameweek</span><strong id="gameday-head">{gameweek.number}</strong>
        <span className={`status ${status.className}`}>{status.label}</span>
      </header>

      {(phase === "rsvp" || phase === "locked") && (
        <p className="gd-when">
          <Clock aria-hidden="true" />
          <span>
            Kick-off {formatKickoff(gameweek.kickoffAt)}
            <small>{phase === "rsvp" ? (lockIn ? `Teams lock in ${lockIn}` : "") : kickoffIn ? `Starts in ${kickoffIn}` : ""}</small>
          </span>
        </p>
      )}

      {(phase === "rsvp" || phase === "locked") && (
        <p className="gd-going">
          {going.length > 0 ? <AvatarStack people={going} max={7} /> : <Users aria-hidden="true" />}
          <span>{going.length === 0 ? "Nobody has said they're going yet." : `${going.length} going`}{phase === "rsvp" && rsvp === "NO_RESPONSE" && going.length > 0 ? ". Are you?" : ""}</span>
        </p>
      )}

      {phase === "rsvp" && rsvp && (
        <div className="next-match-rsvp">
          <span>Are you playing?</span>
          {(["GOING", "NOT_GOING"] as const).map((status) => (
            <form key={status} action={rsvpAction}>
              <input type="hidden" name="gameweekId" value={gameweek.id} />
              <input type="hidden" name="status" value={status} />
              <input type="hidden" name="from" value="home" />
              <button type="submit" className={`small${rsvp === status ? "" : " ghost"}`} aria-pressed={rsvp === status}>
                {status === "GOING" ? <><Check aria-hidden="true" />Going</> : <><X aria-hidden="true" />Not going</>}
              </button>
            </form>
          ))}
        </div>
      )}

      {(phase === "live" || phase === "after") && recap && <Results results={recap.results} />}
      {phase === "after" && highlights.length > 0 && (
        <dl className="gd-highlights">
          {highlights.map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{h.text}</dd></div>)}
        </dl>
      )}

      <div className="gd-actions">
        {phase === "rsvp" && <Link href="/fantasy" className="button"><ShirtIcon aria-hidden="true" />Pick your team</Link>}
        {phase === "locked" && <Link href={`${page}/teams`} className="button"><Users aria-hidden="true" />See the teams</Link>}
        {phase === "locked" && <Link href="/bets" className="button ghost"><Coins aria-hidden="true" />Place a bet</Link>}
        {phase === "live" && <Link href={page} className="button"><CalendarDays aria-hidden="true" />Follow the game day</Link>}
        {phase === "after" && voteOpen && <Link href={`${page}#vote`} className="button"><Star aria-hidden="true" />Vote for player of the week</Link>}
        <Link href={page} className="next-match-go">{phase === "after" && !voteOpen ? "The gameweek in review" : "RSVPs and teams"}<ChevronRight aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
