import Link from "next/link";
import { playerCardHref } from "@/lib/links";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CHIP_INFO } from "@/lib/fantasy";
import { shirtName } from "@/lib/names";
import { requireUser } from "@/server/current-user";
import { getRevealedSquad } from "@/server/fantasy-points";
import { Shirt, formation } from "../../../components";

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
          <h1>{mine ? "My squad" : `${squad.manager}’s squad`}</h1>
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
          <LineupPitch score={shown} />
          {!shown.final && <p className="muted">Provisional: points can still change until the gameweek is locked.</p>}
        </>
      )}
    </main>
  );
}

type SquadScore = NonNullable<Awaited<ReturnType<typeof getRevealedSquad>>>["scores"][number];

/** Starters on the pitch, the bench below; each plate shows the points the player added to the squad. */
function LineupPitch({ score }: { score: SquadScore }) {
  const starters = score.players.filter((p) => p.role === "starter");
  const bench = score.players.filter((p) => p.role !== "starter");

  const card = (p: SquadScore["players"][number], onBench: boolean) => (
    <div key={p.playerId} className={`shirt-card${onBench ? " bench-card" : ""}`}>
      <Shirt />
      {p.captain && <span className="cap-badge" title={`Captain (scores ${score.chip === "TRIPLE_CAPTAIN" ? "triple" : "double"})`}>C</span>}
      <span className="plate">
        <Link href={playerCardHref(p.playerId)} scroll={false} className="plate-name" title={p.displayName}>{shirtName(p.displayName)}</Link>
        <span className="plate-meta">{p.points} pts{p.role === "substitute" ? " · on" : p.role === "boosted" ? " · boost" : ""}</span>
      </span>
    </div>
  );

  return (
    <section aria-label={`${score.gameweekName} lineup`}>
      <div className="pitch">
        <span className="pitch-lines" aria-hidden="true" />
        {formation(starters).map((row, i) => <div key={i} className="pitch-row">{row.map((p) => card(p, false))}</div>)}
      </div>
      {bench.length > 0 && (
        <div className="bench">
          <h3>Bench</h3>
          <div className="pitch-row">{bench.map((p) => card(p, true))}</div>
        </div>
      )}
    </section>
  );
}
