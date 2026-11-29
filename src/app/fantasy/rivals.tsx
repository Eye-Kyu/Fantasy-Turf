import Link from "next/link";
import { Check, ChevronRight, LogIn, Plus, Swords, Users, X } from "lucide-react";
import type { DuelView } from "@/server/duels";
import { createLeagueAction, joinLeagueAction, respondDuelAction } from "./actions";

/** Who won a duel, from the viewer's side. */
function outcome(score: NonNullable<DuelView["score"]>): { text: string; className: string } {
  if (!score.final) return { text: "so far", className: "" };
  if (score.mine > score.theirs) return { text: "Won", className: "gain" };
  if (score.mine < score.theirs) return { text: "Lost", className: "loss" };
  return { text: "Drawn", className: "" };
}

/**
 * The viewer's duels: ones to answer, this week's, and results. A challenge is made from
 * the head-to-head page (the leaderboard's Compare).
 */
export function DuelsCard({ duels }: { duels: DuelView[] }) {
  return (
    <section className="card" id="duels" aria-labelledby="duels-head">
      <div className="section-head">
        <h2 id="duels-head"><Swords aria-hidden="true" />Duels</h2>
        <Link href="/fantasy/leaderboard">Find a rival</Link>
      </div>
      {duels.length === 0 ? (
        <p className="muted">Challenge another manager for a gameweek: open the leaderboard, tap Compare, then Challenge. Higher score wins the bragging rights.</p>
      ) : (
        <ul className="plain">
          {duels.map((d) => {
            const result = d.score ? outcome(d.score) : null;
            return (
              <li key={d.id}>
                <span className="row-main">
                  <span className="row-title">{d.challenged ? `${d.opponent.name} challenged you` : `You v ${d.opponent.name}`}</span>
                  <span className="meta">
                    Gameweek {d.gameweekNumber}
                    {d.status === "PENDING" && (d.challenged ? (d.open ? ", waiting for your answer" : ", not answered in time") : d.open ? ", waiting for their answer" : ", never answered")}
                    {d.status === "DECLINED" && ", declined"}
                    {d.status === "ACCEPTED" && !d.score && ", accepted: game on"}
                  </span>
                </span>
                {d.status === "PENDING" && d.challenged && d.open ? (
                  <span className="row-actions">
                    {([true, false] as const).map((accept) => (
                      <form key={String(accept)} action={respondDuelAction}>
                        <input type="hidden" name="duelId" value={d.id} />
                        <input type="hidden" name="accept" value={String(accept)} />
                        <button type="submit" className={`small${accept ? "" : " ghost"}`}>{accept ? <><Check aria-hidden="true" />Accept</> : <><X aria-hidden="true" />Decline</>}</button>
                      </form>
                    ))}
                  </span>
                ) : d.score && result ? (
                  <span className={`row-figure ${result.className}`}>{d.score.mine}–{d.score.theirs} <span className="meta">{result.text}</span></span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The viewer's mini-leagues, with forms to start one or join one by code. */
export function LeaguesCard({ leagues }: { leagues: { id: string; name: string; members: number; rank: number | null }[] }) {
  return (
    <section className="card" id="leagues" aria-labelledby="leagues-head">
      <h2 id="leagues-head"><Users aria-hidden="true" />Mini-leagues</h2>
      {leagues.length === 0 ? (
        <p className="muted">A private table for you and your friends. Start one and share the code, or join with a code you were sent.</p>
      ) : (
        <ul className="plain">
          {leagues.map((l) => (
            <li key={l.id}>
              <Link href={`/fantasy/leagues/${l.id}`} className="row-main row-link">
                <span className="row-title">{l.name}</span>
                <span className="meta">{l.members} member{l.members === 1 ? "" : "s"}{l.rank && `, you're ${l.rank}${l.rank === 1 ? " 👑" : ""}`}</span>
              </Link>
              <ChevronRight aria-hidden="true" />
            </li>
          ))}
        </ul>
      )}
      <div className="league-forms">
        <form action={createLeagueAction} className="inline-form">
          <label>New league<input name="name" required minLength={3} maxLength={40} placeholder="Saturday Lads" /></label>
          <button type="submit" className="small"><Plus aria-hidden="true" />Start</button>
        </form>
        <form action={joinLeagueAction} className="inline-form">
          <label>Join with a code<input name="code" required minLength={4} maxLength={10} autoCapitalize="characters" placeholder="K7RM2Q" /></label>
          <button type="submit" className="small ghost"><LogIn aria-hidden="true" />Join</button>
        </form>
      </div>
    </section>
  );
}
