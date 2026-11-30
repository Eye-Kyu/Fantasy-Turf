import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CHIP_INFO } from "@/lib/fantasy";
import { requireUser } from "@/server/current-user";
import { getRevealedSquad } from "@/server/fantasy-points";
import { Shirt } from "../../../components";
import { LineupPitch } from "../../lineup-pitch";

/**
 * Any manager's squad, gameweek by gameweek, once that gameweek's deadline has passed.
 * The open gameweek's picks stay private until the lock (see getRevealedSquad).
 */
export default async function SquadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gw?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { gw } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const squad = await getRevealedSquad(getDb(), id);
  if (!squad) notFound();

  const mine = squad.userId === user.userId;
  const shown = squad.scores.find((s) => s.gameweekId === gw) ?? squad.scores.at(-1);
  const seasonTotal = squad.scores.filter((s) => s.final).reduce((sum, s) => sum + s.total, 0);

  return (
    <main>
      <section className="band">
        <div className="section-head">
          <h1 className="squad-name"><Shirt kit={squad.kit} />{squad.squadName}</h1>
          <Link href="/fantasy/leaderboard">Fantasy leaderboard</Link>
        </div>
        <dl className="band-figures">
          {shown && <div><dt>{shown.gameweekName}{shown.final ? "" : " (so far)"}</dt><dd className="lead">{shown.total}</dd></div>}
          <div><dt>Season</dt><dd>{seasonTotal}</dd></div>
        </dl>
      </section>

      {!shown ? (
        <div className="empty">
          <p>Nothing to see yet. Squads are revealed when the first gameweek’s teams lock.</p>
        </div>
      ) : (
        <>
          {squad.scores.length > 1 && (
            <nav className="segmented" aria-label="Gameweeks">
              {squad.scores.map((s) => (
                <Link key={s.gameweekId} href={`/fantasy/squads/${squad.squadId}?gw=${s.gameweekId}`} aria-current={s.gameweekId === shown.gameweekId ? "page" : undefined}>
                  GW{s.gameweekName.replace("Gameweek ", "")}
                </Link>
              ))}
            </nav>
          )}
          {shown.chip && <p><span className={`chip-tag chip-${shown.chip.toLowerCase()}`}>{CHIP_INFO[shown.chip].name} played this gameweek</span></p>}
          <LineupPitch score={shown} kit={squad.kit} squadId={mine ? undefined : squad.squadId} />
          {!shown.final && <p className="muted">Provisional: points can still change until the gameweek is locked.</p>}
        </>
      )}
    </main>
  );
}
