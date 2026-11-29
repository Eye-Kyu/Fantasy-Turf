import Link from "next/link";
import { Target } from "lucide-react";
import { PREDICTION } from "@/lib/constants";
import { playerCardHref } from "@/lib/links";
import type { MatchPredictionView } from "@/server/predictions";
import { predictAction } from "../actions";
import { ScorePicker } from "./score-picker";

const score = (s: { side1: number; side2: number }) => `${s.side1}–${s.side2}`;

/**
 * Predict the scores: steppers for each match until kick-off, then how everyone called it
 * (and, once a match is reconciled, who got it right).
 */
export function PredictionsCard({ gameweekId, open, matches }: { gameweekId: string; open: boolean; matches: MatchPredictionView[] }) {
  if (matches.length === 0) return null;
  const back = `/gameweeks/${gameweekId}#predict`;
  return (
    <section className="card" id="predict" aria-labelledby="predict-head">
      <div className="section-head">
        <h2 id="predict-head"><Target aria-hidden="true" />Predict the scores</h2>
        <Link href="/predictions">Table</Link>
      </div>
      <p className="muted">
        {open
          ? `Free for everyone, until kick-off. Exact score ${PREDICTION.EXACT} points, right result ${PREDICTION.RESULT}. Nobody sees your pick until kick-off.`
          : "Predictions are closed. Here's how everyone called it."}
      </p>
      <ul className="plain predictions">
        {matches.map((m) => (
          <li key={m.matchId}>
            <span className="row-main">
              <span className="row-title">Match {m.number}{m.score && <>: {m.names[0]} {score(m.score)} {m.names[1]}{!m.reconciled && " so far"}</>}</span>
              {open ? (
                <ScorePicker matchId={m.matchId} names={m.names} saved={m.mine ? { side1: m.mine.side1, side2: m.mine.side2 } : null} back={back} action={predictAction} />
              ) : (
                <>
                  <span className="meta">
                    You: {m.mine ? <>{score(m.mine)}{m.mine.points !== null && <strong className={m.mine.points > 0 ? "gain" : undefined}> +{m.mine.points}</strong>}</> : "no prediction"}
                  </span>
                  {m.everyone.length > 0 && (
                    <span className="called">
                      {m.everyone.map((e) => (
                        <span key={e.userId} className={`called-one${e.points === PREDICTION.EXACT ? " exact" : ""}`}>
                          {e.playerId ? <Link href={playerCardHref(e.playerId)} scroll={false}>{e.name}</Link> : e.name} {score(e.prediction)}
                        </span>
                      ))}
                    </span>
                  )}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
