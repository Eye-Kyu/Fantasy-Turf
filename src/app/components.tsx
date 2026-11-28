import Link from "next/link";
import { CalendarDays, CircleCheck, CircleExclamationPoint, Gavel, ListOrdered, Users } from "lucide-react";
import { EVENT_POINTS, LOW_CONCEDE } from "@/lib/constants";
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
  saves?: number;
  keyTackles?: number;
  bonusPoints: number;
  defencePoints: number;
  finePoints: number;
  dropoutPoints: number;
  adjustmentPoints: number;
  total: number;
}

/** A points figure with its sign, using a true minus: "+20", "−25", "0". */

/**
 * How a player's total is made, line by line, so nobody has to take a number on trust.
 * Lines that add nothing are left out.
 */
function PointsExplained({ row }: { row: PointsRow }) {
  const defensive = (row.saves ?? 0) + (row.keyTackles ?? 0);
  const lines: [string, number][] = [
    [`Goals: ${row.goals} × ${EVENT_POINTS.GOAL}`, row.goals * EVENT_POINTS.GOAL],
    [`Assists: ${row.assists} × ${EVENT_POINTS.ASSIST}`, row.assists * EVENT_POINTS.ASSIST],
    [`Saves and tackles: ${defensive} × ${EVENT_POINTS.SAVE}`, defensive * EVENT_POINTS.SAVE],
    ["Team bonus and man of the match", row.bonusPoints],
    [`Conceded ${LOW_CONCEDE.MAX_CONCEDED} or fewer`, row.defencePoints],
    ["Fines", -row.finePoints],
    ["Late drop-out", -row.dropoutPoints],
    ["Organizer adjustments", row.adjustmentPoints],
  ];
  return (
    <dl className="explain-lines">
      {lines.filter(([, points]) => points !== 0).map(([label, points]) => (
        <div key={label}><dt>{label}</dt><dd className={points > 0 ? "gain" : "loss"}>{signed(points)}</dd></div>
      ))}
      <div className="explain-total"><dt>Total</dt><dd>{row.total}</dd></div>
    </dl>
  );
}
const signed = (points: number) => (points > 0 ? `+${points}` : points < 0 ? `−${-points}` : "0");

/** Points table shared by the gameweek and season pages. */
export function PointsTable({ rows }: { rows: PointsRow[] }) {
  // Only season tables can carry adjustments; hide the column when there are none.
  const adjusted = rows.some((row) => row.adjustmentPoints !== 0);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th title="Position">Pos</th><th>Player</th><th title="Matches played">MP</th><th title="Goals">G</th><th title="Assists">A</th><th title="Goal-difference bonus and man of the match">Bonus</th><th title="Team conceded 2 or fewer">Def</th><th title="Fines and late drop-outs">Deductions</th>{adjusted && <th title="Points added or taken away by an organizer">Adj</th>}<th>Pts</th></tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.playerId}>
              <Rank n={i + 1} />
              <td className="wrap">
                <details className="explain">
                  <summary>{row.displayName}</summary>
                  <PointsExplained row={row} />
                  <a href={`/players/${row.playerId}`}>Profile</a>
                </details>
              </td>
              <td>{row.matchesPlayed}</td><td>{row.goals}</td><td>{row.assists}</td>
              <td className={row.bonusPoints > 0 ? "gain" : undefined}>{row.bonusPoints}</td><td className={row.defencePoints > 0 ? "gain" : undefined}>{row.defencePoints}</td><td className={row.finePoints + row.dropoutPoints > 0 ? "loss" : undefined} title={row.dropoutPoints > 0 ? `includes ${row.dropoutPoints} for a late drop-out` : undefined}>{row.finePoints + row.dropoutPoints > 0 ? `−${row.finePoints + row.dropoutPoints}` : 0}</td>
              {adjusted && <td className={row.adjustmentPoints > 0 ? "gain" : row.adjustmentPoints < 0 ? "loss" : undefined}>{signed(row.adjustmentPoints)}</td>}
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
  playerUserId?: string | null;
  issuedById?: string;
  appealId?: string | null;
  appealStatus?: "OPEN" | "UPHELD" | "REJECTED" | null;
  appealReason?: string | null;
  appealResponse?: string | null;
}

type FormAction = (formData: FormData) => Promise<void>;

const APPEAL_LABEL = { OPEN: "Appeal pending", UPHELD: "Appeal upheld", REJECTED: "Appeal turned down" } as const;
const APPEAL_CLASS = { OPEN: "soon", UPHELD: "ok", REJECTED: "done" } as const;

/**
 * Fines newest first; voided ones are struck through. Pass `voidAction` to show Void buttons,
 * `appeal` (with the viewer) to let a player contest their own fine, and `resolve` to let an
 * organizer decide appeals on fines someone else issued.
 */
export function FineList({ fines, voidAction, viewerUserId, appeal, resolve }: {
  fines: FineRow[];
  voidAction?: FormAction;
  viewerUserId?: string;
  appeal?: FormAction;
  resolve?: FormAction;
}) {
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
            {fine.appealStatus && (
              <span className="meta">
                <span className={`status ${APPEAL_CLASS[fine.appealStatus]}`}>{APPEAL_LABEL[fine.appealStatus]}</span> “{fine.appealReason}”
                {fine.appealResponse ? ` Reply: ${fine.appealResponse}` : ""}
              </span>
            )}
            {appeal && viewerUserId && fine.playerUserId === viewerUserId && !fine.voidedAt && !fine.appealStatus && (
              <details className="rename">
                <summary>Appeal this fine</summary>
                <form action={appeal} className="row">
                  <input type="hidden" name="gameweekId" value={fine.gameweekId} />
                  <input type="hidden" name="fineId" value={fine.id} />
                  <label>Why it should go<input type="text" name="reason" minLength={3} maxLength={280} required /></label>
                  <button type="submit" className="small">Send appeal</button>
                </form>
              </details>
            )}
            {resolve && fine.appealStatus === "OPEN" && fine.appealId && fine.issuedById !== viewerUserId && (
              <form action={resolve} className="row">
                <input type="hidden" name="gameweekId" value={fine.gameweekId} />
                <input type="hidden" name="appealId" value={fine.appealId} />
                <label>Reply (optional)<input type="text" name="response" maxLength={200} /></label>
                <button type="submit" name="upheld" value="true" className="small">Uphold: void fine</button>
                <button type="submit" name="upheld" value="false" className="small ghost">Turn down</button>
              </form>
            )}
          </span>
          <span className="row-actions">
            <strong className={`row-figure${fine.voidedAt ? "" : " loss"}`}>−{fine.points}</strong>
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

/**
 * Recent form as small bars, oldest to newest, one per gameweek; a negative week dips
 * below the line in coral. The numbers are in the label, the bars only repeat them.
 */
export function FormBars({ points, gameweeks }: { points: number[]; gameweeks: number[] }) {
  if (points.length === 0) return null;
  const max = Math.max(4, ...points.map(Math.abs));
  const label = `Form, gameweeks ${gameweeks.join(", ")}: ${points.join(", ")} points`;
  return (
    <svg className="form-bars" viewBox={`0 0 ${points.length * 8} 24`} role="img" aria-label={label}>
      <title>{label}</title>
      <line x1="0" x2={points.length * 8} y1="16" y2="16" className="form-axis" />
      {points.map((p, i) => {
        const h = Math.max(1.5, (Math.abs(p) / max) * (p >= 0 ? 15 : 7));
        return <rect key={i} x={i * 8 + 1} width="6" y={p >= 0 ? 16 - h : 16} height={h} rx="1" className={p < 0 ? "form-loss" : p === 0 ? "form-zero" : "form-gain"} />;
      })}
    </svg>
  );
}

/** A table's position cell; the top three wear gold, silver and bronze. */
export function Rank({ n, previous }: { n: number; previous?: number | null }) {
  const moved = previous ? previous - n : 0;
  return (
    <td className="rank">
      {n <= 3 ? <span className={`medal medal-${n}`}>{n}</span> : n}
      {moved !== 0 && (
        <span className={`rank-move ${moved > 0 ? "gain" : "loss"}`} title={`${moved > 0 ? "Up" : "Down"} ${Math.abs(moved)} since last gameweek`}>
          {moved > 0 ? "▲" : "▼"}<span className="visually-hidden">{moved > 0 ? " up " : " down "}{Math.abs(moved)}</span>
        </span>
      )}
    </td>
  );
}

/** The kit class for a game-day team by its position in the match: white bibs, then sky. */
export const kitClass = (index: number) => `kit-${(index % 2) + 1}`;

/** Who scored for a side, under its name on the scoreboard: "Kariuki 3, Blair". */
function ScorerLine({ scorers }: { scorers?: string[] }) {
  if (!scorers || scorers.length === 0) return null;
  const counts = new Map<string, number>();
  for (const name of scorers) counts.set(name, (counts.get(name) ?? 0) + 1);
  return <span className="scorers">{[...counts].map(([name, n]) => (n > 1 ? `${name} ${n}` : name)).join(", ")}</span>;
}

/** The match score in a fixture band: home name, the two scores, away name, and who scored. */
export function Scoreboard({ teams, score, scorers }: {
  teams: { id: string; name: string }[];
  score: Record<string, number | undefined>;
  /** Goal scorers per team id, one entry per goal. */
  scorers?: Record<string, string[]>;
}) {
  const [home, away] = teams;
  if (teams.length !== 2 || !home || !away) {
    return (
      <section className="scoreboard" aria-label="Score">
        {teams.map((team, i) => (
          <div key={team.id}>
            <div className={`team-name ${kitClass(i)}`}>{team.name}</div>
            <div className="goals">{score[team.id] ?? 0}</div>
          </div>
        ))}
      </section>
    );
  }
  return (
    <section className="scoreboard" aria-label={`Score: ${home.name} ${score[home.id] ?? 0}, ${away.name} ${score[away.id] ?? 0}`}>
      <div className="side"><div className={`team-name ${kitClass(0)}`}>{home.name}</div><ScorerLine scorers={scorers?.[home.id]} /></div>
      <div aria-hidden="true">
        <div className="goals">{score[home.id] ?? 0}<span className="versus" />{score[away.id] ?? 0}</div>
      </div>
      <div className="side"><div className={`team-name ${kitClass(1)}`}>{away.name}</div><ScorerLine scorers={scorers?.[away.id]} /></div>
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
