import Link from "next/link";
import { notFound } from "next/navigation";
import { Swords } from "lucide-react";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CHIP_INFO } from "@/lib/fantasy";
import { requireUser } from "@/server/current-user";
import { duelBetween } from "@/server/duels";
import { getCurrentSeason, getOpenGameweek, getSquad } from "@/server/fantasy";
import { challengeAction } from "../actions";
import { Notices } from "../../components";
import { getRevealedSquad, type RevealedSquad } from "@/server/fantasy-points";

const ROLE_NOTE = { starter: null, substitute: "came on", unused: "bench", boosted: "Bench Boost" } as const;

/**
 * Two squads side by side, gameweek by gameweek: who each started, who scored, and the
 * difference. Only revealed gameweeks (past the deadline) are shown, the same rule as a
 * single revealed squad, so nobody sees picks before the lock.
 */
export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string; gw?: string; error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { a, b, gw, error, saved } = await searchParams;
  if (!z.uuid().safeParse(a).success || !z.uuid().safeParse(b).success) notFound();
  const db = getDb();
  const [left, right] = await Promise.all([getRevealedSquad(db, a!), getRevealedSquad(db, b!)]);
  if (!left || !right) notFound();

  // The viewer looking at a rival (their own squad on the left) can challenge them for the open gameweek.
  const season = await getCurrentSeason(db);
  const mine = season ? await getSquad(db, user.userId, season.id) : null;
  const open = season ? await getOpenGameweek(db, season.id) : null;
  const duel = mine && open && mine.id === left.squadId && right.squadId !== mine.id ? await duelBetween(db, open.id, mine.id, right.squadId) : undefined;
  const canChallenge = duel === null;

  const shared = left.scores.filter((s) => right.scores.some((r) => r.gameweekId === s.gameweekId));
  const shown = shared.find((s) => s.gameweekId === gw) ?? shared.at(-1);
  const seasonTotal = (squad: RevealedSquad) => squad.scores.filter((s) => s.final).reduce((sum, s) => sum + s.total, 0);
  const leftWeek = shown && left.scores.find((s) => s.gameweekId === shown.gameweekId);
  const rightWeek = shown && right.scores.find((s) => s.gameweekId === shown.gameweekId);

  return (
    <main>
      <header className="page-head">
        <Link href="/fantasy/leaderboard" className="crumb">Fantasy leaderboard</Link>
        <h1><Swords aria-hidden="true" /> {left.manager} v {right.manager}</h1>
        <p>Season: {seasonTotal(left)} to {seasonTotal(right)} points.</p>
      </header>
      <Notices error={error} saved={saved} />
      {canChallenge && open && (
        <form action={challengeAction} className="card challenge">
          <input type="hidden" name="opponentSquadId" value={right.squadId} />
          <input type="hidden" name="back" value={`/fantasy/compare?a=${a}&b=${b}`} />
          <p>Think you&rsquo;ll outscore {right.manager} in Gameweek {open.number}?</p>
          <button type="submit"><Swords aria-hidden="true" />Challenge to a duel</button>
        </form>
      )}
      {duel && open && <p className="muted">You and {right.manager} have a duel for Gameweek {open.number} ({duel.status === "PENDING" ? "waiting for an answer" : duel.status.toLowerCase()}).</p>}

      {!shown || !leftWeek || !rightWeek ? (
        <div className="empty"><p>Nothing to compare yet: squads are revealed once a gameweek&rsquo;s deadline passes.</p></div>
      ) : (
        <>
          {shared.length > 1 && (
            <nav className="segmented" aria-label="Gameweeks">
              {shared.map((s) => (
                <Link key={s.gameweekId} href={`/fantasy/compare?a=${a}&b=${b}&gw=${s.gameweekId}`} aria-current={s.gameweekId === shown.gameweekId ? "page" : undefined}>
                  GW{s.gameweekName.replace("Gameweek ", "")}
                </Link>
              ))}
            </nav>
          )}
          <div className="split split-even">
            {[{ squad: left, week: leftWeek, other: rightWeek }, { squad: right, week: rightWeek, other: leftWeek }].map(({ squad, week, other }) => (
              <section key={squad.squadId} className="card">
                <div className="section-head">
                  <h2>{squad.manager}</h2>
                  <span className={`row-figure ${week.total > other.total ? "gain" : week.total < other.total ? "loss" : ""}`}>{week.total}</span>
                </div>
                {week.chip && <p><span className={`chip-tag chip-${week.chip.toLowerCase()}`}>{CHIP_INFO[week.chip].name}</span></p>}
                {!week.final && <p className="meta">Provisional until the gameweek is locked.</p>}
                <ul className="plain">
                  {week.players.map((p) => {
                    const common = other.players.some((o) => o.playerId === p.playerId);
                    return (
                      <li key={p.playerId}>
                        <span className="row-main">
                          <span className="row-title">{p.displayName}{p.captain ? " (C)" : ""}</span>
                          <span className="meta">{[ROLE_NOTE[p.role], common ? "in both" : null].filter(Boolean).join(", ")}</span>
                        </span>
                        <span className="row-figure">{p.points}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
