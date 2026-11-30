import Link from "next/link";
import type { Kit } from "@/lib/domain";
import { playerGameweekHref } from "@/lib/links";
import { shirtName } from "@/lib/names";
import type { SquadGameweekScore } from "@/server/fantasy-points";
import { Shirt, formation } from "../components";

const ROLE_TAG = { starter: null, substitute: "Came on", unused: null, boosted: "Boost" } as const;

/**
 * A scored lineup, FPL style: starters on the pitch, the bench below, each shirt in the
 * squad's kit over a name plate and the fantasy points that player added. Tapping a plate
 * opens that player's gameweek (matchday points and how they became fantasy points).
 */
export function LineupPitch({ score, kit, squadId }: {
  score: SquadGameweekScore;
  kit?: Kit;
  /** Set for someone else's squad, so a shirt explains that squad's fantasy points. */
  squadId?: string;
}) {
  const starters = score.players.filter((p) => p.role === "starter");
  const bench = score.players.filter((p) => p.role !== "starter");
  const times = score.chip === "TRIPLE_CAPTAIN" ? "triple" : "double";

  const card = (p: SquadGameweekScore["players"][number], onBench: boolean) => {
    const tag = ROLE_TAG[p.role];
    return (
      <Link key={p.playerId} href={playerGameweekHref(p.playerId, score.gameweekId, squadId)} scroll={false} className={`shirt-card shirt-link${onBench ? " bench-card" : ""}`}>
        <Shirt kit={kit} />
        {p.captain && <span className="cap-badge" title={`Captain (scores ${times})`}>C</span>}
        {tag && <span className="role-tag">{tag}</span>}
        <span className="plate" title={p.displayName}>
          <span className="plate-name">{shirtName(p.displayName)}</span>
          <span className="plate-meta plate-points">{p.points}<span className="visually-hidden"> fantasy points</span></span>
        </span>
      </Link>
    );
  };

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
