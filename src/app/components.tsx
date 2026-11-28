import Link from "next/link";
import { CalendarDays, CircleCheck, CircleExclamationPoint, Gavel, ListOrdered, Users } from "lucide-react";
import { errorMessage, noticeMessage } from "./messages";

/** The error / confirmation banner for the `?error=` and `?saved=` URL codes. */
export function Notices({ error, saved }: { error?: string; saved?: string }) {
  const errorText = errorMessage(error);
  const savedText = noticeMessage(saved);
  return (
    <>
      {errorText && <p className="notice error" role="alert"><CircleExclamationPoint aria-hidden="true" />{errorText}</p>}
      {savedText && <p className="notice ok" role="status"><CircleCheck aria-hidden="true" />{savedText}</p>}
    </>
  );
}

interface PointsRow {
  playerId: string;
  displayName: string;
  matchesPlayed: number;
  goals: number;
  assists: number;
  bonusPoints: number;
  finePoints: number;
  dropoutPoints: number;
  adjustmentPoints: number;
  total: number;
}

/** A points figure with its sign, using a true minus: "+20", "−25", "0". */
const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : "0");

/** Points table shared by the gameweek and season pages. */
export function PointsTable({ rows }: { rows: PointsRow[] }) {
  // Only season tables can carry adjustments; hide the column when there are none.
  const adjusted = rows.some((row) => row.adjustmentPoints !== 0);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th title="Position">Pos</th><th>Player</th><th title="Matches played">MP</th><th title="Goals">G</th><th title="Assists">A</th><th title="Team bonus">Bonus</th><th title="Fines and late drop-outs">Deductions</th>{adjusted && <th title="Points added or taken away by an organizer">Adj</th>}<th>Pts</th></tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.playerId}>
              <td className="rank">{i + 1}</td>
              <td><a href={`/players/${row.playerId}`}>{row.displayName}</a></td>
              <td>{row.matchesPlayed}</td><td>{row.goals}</td><td>{row.assists}</td>
              <td>{row.bonusPoints}</td><td title={row.dropoutPoints > 0 ? `includes ${row.dropoutPoints} for a late drop-out` : undefined}>{row.finePoints + row.dropoutPoints > 0 ? `−${row.finePoints + row.dropoutPoints}` : 0}</td>
              {adjusted && <td>{signed(row.adjustmentPoints)}</td>}
              <td className="total">{row.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface FineRow {
  id: string;
  playerId: string;
  playerName: string;
  gameweekId: string;
  gameweekNumber: number;
  violation: string;
  points: number;
  note: string | null;
  issuedBy: string | null;
  voidedAt: Date | null;
}

/** Fines newest first; voided ones are struck through. Pass `voidAction` to show Void buttons. */
export function FineList({ fines, voidAction }: { fines: FineRow[]; voidAction?: (formData: FormData) => Promise<void> }) {
  if (fines.length === 0) return <div className="empty"><p>No fines.</p></div>;
  return (
    <ul className="plain card">
      {fines.map((fine) => (
        <li key={fine.id} className={fine.voidedAt ? "voided" : ""}>
          <span className="row-main">
            <span className="row-title"><a href={`/players/${fine.playerId}`}>{fine.playerName}</a>, {fine.violation}</span>
            <span className="meta">
              GW{fine.gameweekNumber}
              {fine.note ? `, ${fine.note}` : ""}
              {fine.issuedBy ? `. Issued by ${fine.issuedBy}` : ""}
              {fine.voidedAt ? ". Voided" : ""}
            </span>
          </span>
          <span className="row-actions">
            <strong className="row-figure">−{fine.points}</strong>
            {voidAction && !fine.voidedAt && (
              <form action={voidAction}>
                <input type="hidden" name="gameweekId" value={fine.gameweekId} />
                <input type="hidden" name="fineId" value={fine.id} />
                <button type="submit" className="small ghost">Void</button>
              </form>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

const GAMEWEEK_PAGES = [
  { path: "", label: "Overview", Icon: CalendarDays },
  { path: "/teams", label: "Teams", Icon: Users },
  { path: "/points", label: "Points", Icon: ListOrdered },
  { path: "/fines", label: "Fines", Icon: Gavel },
] as const;

/** The tab row shared by a gameweek's overview, teams, points and fines pages. */
export function GameweekNav({ gameweekId, current }: { gameweekId: string; current: (typeof GAMEWEEK_PAGES)[number]["path"] }) {
  return (
    <nav className="segmented" aria-label="Gameweek pages">
      {GAMEWEEK_PAGES.map((page) => (
        <Link key={page.path} href={`/gameweeks/${gameweekId}${page.path}`} aria-current={page.path === current ? "page" : undefined}>
          <page.Icon aria-hidden="true" />{page.label}
        </Link>
      ))}
    </nav>
  );
}

/** The match score in a fixture band: home name, the two scores, away name. */
export function Scoreboard({ teams, score }: { teams: { id: string; name: string }[]; score: Record<string, number | undefined> }) {
  const [home, away] = teams;
  if (teams.length !== 2 || !home || !away) {
    return (
      <section className="scoreboard" aria-label="Score">
        {teams.map((team) => (
          <div key={team.id}>
            <div className="team-name">{team.name}</div>
            <div className="goals">{score[team.id] ?? 0}</div>
          </div>
        ))}
      </section>
    );
  }
  return (
    <section className="scoreboard" aria-label={`Score: ${home.name} ${score[home.id] ?? 0}, ${away.name} ${score[away.id] ?? 0}`}>
      <div className="team-name">{home.name}</div>
      <div aria-hidden="true">
        <div className="goals">{score[home.id] ?? 0}<span className="versus" />{score[away.id] ?? 0}</div>
      </div>
      <div className="team-name">{away.name}</div>
    </section>
  );
}

/** A football shirt icon for the pitch view; decorative, the name plate carries the meaning. */
/** Pitch rows for the starters: a 1-2-1 diamond for four, otherwise rows of up to three. */
export function formation<T>(starters: T[]): T[][] {
  if (starters.length === 4) return [starters.slice(0, 1), starters.slice(1, 3), starters.slice(3)];
  const rows: T[][] = [];
  for (let i = 0; i < starters.length; i += 3) rows.push(starters.slice(i, i + 3));
  return rows;
}

export function Shirt() {
  return (
    <svg className="shirt" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M22 6h20l4 3 14 9-6 13-7-4v31H17V27l-7 4-6-13 14-9z" />
      <path className="trim" fill="currentColor" d="M25 6h14c0 4-3 7-7 7s-7-3-7-7z" />
    </svg>
  );
}
