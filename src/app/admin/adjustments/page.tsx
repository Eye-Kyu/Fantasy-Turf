import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { MAX_ADJUSTMENT_POINTS } from "@/lib/constants";
import { listAdjustments } from "@/server/adjustments";
import { listSeasons } from "@/server/calendar";
import { requireUser } from "@/server/current-user";
import { listPlayers } from "@/server/players";
import { Notices } from "../../components";
import { adjustPointsAction, voidAdjustmentAction } from "./actions";

/** The points and reason inputs, shared by the everyone and selected-players forms. */
function AmountFields({ seasonId }: { seasonId: string }) {
  return (
    <>
      <input type="hidden" name="seasonId" value={seasonId} />
      <label>Points (use a minus to take away)
        <input type="number" name="points" min={-MAX_ADJUSTMENT_POINTS} max={MAX_ADJUSTMENT_POINTS} step={1} required />
      </label>
      <label>Reason<input type="text" name="reason" minLength={2} maxLength={120} required placeholder="e.g. Season starting bonus" /></label>
    </>
  );
}

export default async function AdjustmentsAdminPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  if (!can(user.role, "adjustPoints")) notFound();
  const { error, saved } = await searchParams;
  const db = getDb();
  const [season] = await listSeasons(db);
  if (!season) {
    return (
      <main>
        <h1>Points adjustments</h1>
        <div className="empty"><p>Create a season first.</p></div>
      </main>
    );
  }
  const [players, adjustments] = await Promise.all([listPlayers(db), listAdjustments(db, season.id)]);

  return (
    <main>
      <header className="page-head">
        <h1>Points adjustments</h1>
        <p>{season.name}</p>
        <p>
          Add or take away season leaderboard points outside any gameweek. They show in the Adj column of the
          leaderboard. Fantasy points, ratings and bets are not affected.
        </p>
      </header>
      <Notices error={error} saved={saved} />

      <div className="split-even split">
        <form action={adjustPointsAction} className="card stack">
          <h2>Everyone ({players.length})</h2>
          {players.map((p) => <input key={p.id} type="hidden" name="playerIds" value={p.id} />)}
          <AmountFields seasonId={season.id} />
          <button type="submit">Adjust everyone</button>
        </form>

        <form action={adjustPointsAction} className="card stack">
          <h2>Selected players</h2>
          <AmountFields seasonId={season.id} />
          <fieldset className="stack">
            <legend>Players</legend>
            {players.map((p) => (
              <label key={p.id} className="check"><input type="checkbox" name="playerIds" value={p.id} /> {p.displayName}</label>
            ))}
          </fieldset>
          <button type="submit">Adjust selected</button>
        </form>
      </div>

      <h2>History</h2>
      <ul className="plain card">
        {adjustments.length === 0 && <li className="muted">No adjustments yet.</li>}
        {adjustments.map((a) => (
          <li key={a.id} className={a.voidedAt ? "voided" : ""}>
            <span className="row-main">
              <span className="row-title">{a.playerName}</span>
              <span className="meta">{a.reason}{a.issuedBy ? ` · by ${a.issuedBy}` : ""}</span>
            </span>
            <span className="row-actions">
              <strong className="row-figure">{a.points > 0 ? `+${a.points}` : `−${-a.points}`}</strong>
              {!a.voidedAt && (
                <form action={voidAdjustmentAction}>
                  <input type="hidden" name="adjustmentId" value={a.id} />
                  <button type="submit" className="small ghost">Void</button>
                </form>
              )}
            </span>
          </li>
        ))}
      </ul>
    </main>
  );
}
