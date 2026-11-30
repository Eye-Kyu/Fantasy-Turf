import { CalendarClock, Hand } from "lucide-react";
import { BONUS_POINTS } from "@/lib/constants";
import { teamsLockAt } from "@/lib/gameweek";
import { formatKickoff } from "@/lib/time";
import { rsvpAction } from "./gameweeks/actions";
import { RsvpButtons } from "./instant";

/**
 * The match-day RSVP screen, shown by the layout in place of every page until the player
 * answers (see getRsvpGate). Answering refreshes the layout, which lifts the gate.
 */
export function RsvpGate({ gameweek }: { gameweek: { id: string; number: number; kickoffAt: Date } }) {
  return (
    <main className="rsvp-gate">
      <section className="card raised rsvp-gate-card" aria-labelledby="gate-head">
        <p className="eyebrow"><CalendarClock aria-hidden="true" />Match day</p>
        <h1 id="gate-head"><Hand aria-hidden="true" />Gameweek {gameweek.number}: are you playing?</h1>
        <p>
          Kick-off <strong>{formatKickoff(gameweek.kickoffAt)}</strong>. Answer before RSVPs close at{" "}
          <strong>{formatKickoff(teamsLockAt(gameweek.kickoffAt))}</strong>: no answer costs {-BONUS_POINTS.NO_RSVP} points.
        </p>
        <RsvpButtons gameweekId={gameweek.id} status="NO_RESPONSE" action={rsvpAction} />
        <p className="meta">Coming late still counts as going, with the Late arrival fine once you&rsquo;re marked here.</p>
      </section>
    </main>
  );
}
