import Link from "next/link";
import { playerCardHref } from "@/lib/links";
import { CalendarDays, CircleCheck, ClipboardCheck, CircleExclamationPoint, Gavel, ListOrdered, Target, Trophy, Users, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { EVENT_POINTS, LOW_CONCEDE } from "@/lib/constants";
import type { Kit } from "@/lib/domain";
import type { ScoreSheetRow } from "@/server/points";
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
  noRsvpPoints?: number;
  adjustmentPoints: number;
  total: number;
}

/** A points figure with its sign, using a true minus: "+20", "−25", "0". */

/**
 * How a player's total is made, line by line, so nobody has to take a number on trust.
 * Lines that add nothing are left out.
 */
export function PointsExplained({ row }: { row: PointsRow }) {
  const defensive = (row.saves ?? 0) + (row.keyTackles ?? 0);
  const lines: [string, number][] = [
    [`Goals: ${row.goals} × ${EVENT_POINTS.GOAL}`, row.goals * EVENT_POINTS.GOAL],
    [`Assists: ${row.assists} × ${EVENT_POINTS.ASSIST}`, row.assists * EVENT_POINTS.ASSIST],
    [`Saves and tackles: ${defensive} × ${EVENT_POINTS.SAVE}`, defensive * EVENT_POINTS.SAVE],
    ["Team bonus and man of the match", row.bonusPoints],
    [`Conceded ${LOW_CONCEDE.MAX_CONCEDED} or fewer`, row.defencePoints],
    ["Fines", -row.finePoints],
    ["Late drop-out", -row.dropoutPoints],
    ["No RSVP", -(row.noRsvpPoints ?? 0)],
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

/**
 * Points table shared by the gameweek and season pages, kept simple: position, player and
 * points. Tap a row to open the details (matches, goals, assists, bonuses, deductions) and
 * the line-by-line sum.
 */
export function PointsTable({ rows, label = "Matchday points" }: { rows: PointsRow[]; label?: string }) {
  if (rows.length === 0) return null;
  return (
    <div className="ptable" role="list" aria-label={label}>
      <div className="ptable-head" aria-hidden="true"><span>Pos</span><span>Player</span><span>Pts</span></div>
      {rows.map((row, i) => {
        const deductions = row.finePoints + row.dropoutPoints + (row.noRsvpPoints ?? 0);
        return (
          <details key={row.playerId} className="ptable-row" role="listitem">
            <summary>
              <RankMark n={i + 1} />
              <span className="ptable-name"><Avatar playerId={row.playerId} name={row.displayName} size="xs" />{row.displayName}</span>
              <span className="ptable-pts"><PointsBadge kind="matchday" value={row.total} /></span>
            </summary>
            <div className="ptable-body">
              <dl className="stat-grid">
                <div><dt>Played</dt><dd>{row.matchesPlayed}</dd></div>
                <div><dt>Goals</dt><dd>{row.goals}</dd></div>
                <div><dt>Assists</dt><dd>{row.assists}</dd></div>
                <div><dt>Saves + tackles</dt><dd>{(row.saves ?? 0) + (row.keyTackles ?? 0)}</dd></div>
                <div><dt>Bonus</dt><dd className={row.bonusPoints > 0 ? "gain" : undefined}>{row.bonusPoints}</dd></div>
                <div><dt>Defence</dt><dd className={row.defencePoints > 0 ? "gain" : undefined}>{row.defencePoints}</dd></div>
                <div><dt>Deductions</dt><dd className={deductions > 0 ? "loss" : undefined}>{deductions > 0 ? `−${deductions}` : 0}</dd></div>
                {row.adjustmentPoints !== 0 && <div><dt>Adjusted</dt><dd className={row.adjustmentPoints > 0 ? "gain" : "loss"}>{signed(row.adjustmentPoints)}</dd></div>}
              </dl>
              <PointsExplained row={row} />
              <Link href={playerCardHref(row.playerId)} scroll={false}>Profile</Link>
            </div>
          </details>
        );
      })}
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
            <span className="row-title"><Link href={playerCardHref(fine.playerId)} scroll={false}>{fine.playerName}</Link>, {fine.violation}</span>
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

export interface SubTab {
  href: string;
  label: string;
  Icon?: LucideIcon;
}

/**
 * A row of sibling pages or views as a segmented control (server-rendered links, no script).
 * `current` is the href of the one being shown. `keepScroll` is for views of one page
 * (`?tab=`), where jumping back to the top would lose your place.
 */
export function SubTabs({ items, current, label, keepScroll = false }: { items: readonly SubTab[]; current: string; label: string; keepScroll?: boolean }) {
  return (
    <nav className="segmented" aria-label={label}>
      {items.map((item) => (
        <Link key={item.href} href={item.href} aria-current={item.href === current ? "page" : undefined} scroll={!keepScroll}>
          {item.Icon && <item.Icon aria-hidden="true" />}{item.label}
        </Link>
      ))}
    </nav>
  );
}

const GAMEWEEK_PAGES = [
  { path: "", label: "Overview", Icon: CalendarDays },
  { path: "/teams", label: "Teams", Icon: Users },
  { path: "/points", label: "Points", Icon: ListOrdered },
  { path: "/fines", label: "Fines", Icon: Gavel },
] as const;

/**
 * The tab row shared by a gameweek's overview, teams, points and fines pages; organizers
 * also get Run, the game-day screen.
 */
export function GameweekNav({ gameweekId, current, organizer = false }: {
  gameweekId: string;
  current: (typeof GAMEWEEK_PAGES)[number]["path"] | "/run";
  organizer?: boolean;
}) {
  const pages = organizer ? [...GAMEWEEK_PAGES, { path: "/run", label: "Run", Icon: ClipboardCheck }] : GAMEWEEK_PAGES;
  const items = pages.map((page) => ({ href: `/gameweeks/${gameweekId}${page.path}`, label: page.label, Icon: page.Icon }));
  return <SubTabs items={items} current={`/gameweeks/${gameweekId}${current}`} label="Gameweek pages" />;
}

/** The Table section's pages: real points, awards and every player. */
export const TABLE_PAGES: readonly SubTab[] = [
  { href: "/leaderboard", label: "Points", Icon: ListOrdered },
  { href: "/predictions", label: "Predictions", Icon: Target },
  { href: "/awards", label: "Awards", Icon: Trophy },
  { href: "/players", label: "Players", Icon: Users },
];

/** The tab row at the top of each Table page. */
export function TableNav({ current }: { current: string }) {
  return <SubTabs items={TABLE_PAGES} current={current} label="Table pages" />;
}

/**
 * A player's face: their picture, or their initials when they have none (the picture route
 * draws those). Decorative next to a name, so the alt text is empty unless it stands alone.
 */
export function Avatar({ playerId, name, size = "s", version, alone = false }: {
  playerId: string;
  name: string;
  size?: "xs" | "s" | "m" | "l";
  /** The picture's version, when known, so the browser can keep it for good. */
  version?: number | null;
  /** True when no name is printed next to it, so the image carries the name. */
  alone?: boolean;
}) {
  const px = { xs: 24, s: 32, m: 44, l: 104 }[size];
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/players/${playerId}/picture${version ? `?v=${version}` : ""}`}
      alt={alone ? name : ""}
      title={alone ? name : undefined}
      width={px}
      height={px}
      loading="lazy"
      decoding="async"
      className={`face face-${size}`}
    />
  );
}

/** Overlapping faces for a group ("who's going"), with "+N" for the ones that don't fit. */
export function AvatarStack({ people, max = 6, size = "s" }: { people: readonly { playerId: string; name: string }[]; max?: number; size?: "xs" | "s" | "m" }) {
  const shown = people.slice(0, max);
  const more = people.length - shown.length;
  return (
    <span className="face-stack" role="img" aria-label={people.map((p) => p.name).join(", ")}>
      {shown.map((p) => <Avatar key={p.playerId} playerId={p.playerId} name={p.name} size={size} />)}
      {more > 0 && <span className={`face face-${size} face-more`} aria-hidden="true">+{more}</span>}
    </span>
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
  return <td className="rank"><RankMark n={n} previous={previous} /></td>;
}

/** A position with its medal and up/down arrow, for tables built from rows rather than cells. */
export function RankMark({ n, previous }: { n: number; previous?: number | null }) {
  const moved = previous ? previous - n : 0;
  return (
    <span className="rank">
      {n <= 3 ? <span className={`medal medal-${n}`}>{n}</span> : n}
      {moved !== 0 && (
        <span className={`rank-move ${moved > 0 ? "gain" : "loss"}`} title={`${moved > 0 ? "Up" : "Down"} ${Math.abs(moved)} since last gameweek`}>
          {moved > 0 ? "▲" : "▼"}<span className="visually-hidden">{moved > 0 ? " up " : " down "}{Math.abs(moved)}</span>
        </span>
      )}
    </span>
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
/** Inline style that puts a gameweek photo behind a results block (see `.on-photo`). */
export function photoBackground(photoId?: string | null): React.CSSProperties | undefined {
  return photoId ? ({ "--photo": `url(/api/photos/${photoId})` } as React.CSSProperties) : undefined;
}

export function Scoreboard({ teams, score, scorers, photoId }: {
  /** The gameweek's group photo, shown behind the score. */
  photoId?: string | null;
  teams: { id: string; name: string }[];
  score: Record<string, number | undefined>;
  /** Goal scorers per team id, one entry per goal. */
  scorers?: Record<string, string[]>;
}) {
  const [home, away] = teams;
  if (teams.length !== 2 || !home || !away) {
    return (
      <section className={`scoreboard${photoId ? " on-photo" : ""}`} style={photoBackground(photoId)} aria-label="Score">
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
    <section className={`scoreboard${photoId ? " on-photo" : ""}`} style={photoBackground(photoId)} aria-label={`Score: ${home.name} ${score[home.id] ?? 0}, ${away.name} ${score[away.id] ?? 0}`}>
      <div className="side"><div className={`team-name ${kitClass(0)}`}>{home.name}</div><ScorerLine scorers={scorers?.[home.id]} /></div>
      <div aria-hidden="true">
        <div className="goals">{score[home.id] ?? 0}<span className="versus" />{score[away.id] ?? 0}</div>
      </div>
      <div className="side"><div className={`team-name ${kitClass(1)}`}>{away.name}</div><ScorerLine scorers={scorers?.[away.id]} /></div>
    </section>
  );
}

/** Pitch rows for the starters: a 1-2-1 diamond for four, otherwise rows of up to three. */
export function formation<T>(starters: T[]): T[][] {
  if (starters.length === 4) return [starters.slice(0, 1), starters.slice(1, 3), starters.slice(3)];
  const rows: T[][] = [];
  for (let i = 0; i < starters.length; i += 3) rows.push(starters.slice(i, i + 3));
  return rows;
}

const SHIRT_BODY = "M22 6h20l4 3 14 9-6 13-7-4v31H17V27l-7 4-6-13 14-9z";
const SHIRT_COLLAR = "M25 6h14c0 4-3 7-7 7s-7-3-7-7z";

/** The secondary-colour shapes for each kit pattern, drawn inside the shirt's outline. */
function KitPattern({ kit }: { kit: Kit }) {
  switch (kit.pattern) {
    case "STRIPES":
      return <>{[14, 26, 38, 50].map((x) => <rect key={x} x={x} y="0" width="6" height="64" fill={kit.secondary} />)}</>;
    case "HOOPS":
      return <>{[16, 30, 44].map((y) => <rect key={y} x="0" y={y} width="64" height="7" fill={kit.secondary} />)}</>;
    case "HALVES":
      return <rect x="32" y="0" width="32" height="64" fill={kit.secondary} />;
    case "SASH":
      return <path d="M14 10 26 6 56 58 44 62z" fill={kit.secondary} />;
    default:
      return null;
  }
}

/**
 * A football shirt for the pitch view; decorative, the name plate carries the meaning.
 * With a `kit` it wears the fantasy squad's colours and pattern; without one it uses the
 * theme's shirt colours (see tokens.css).
 */
export function Shirt({ kit }: { kit?: Kit }) {
  const clip = useId();
  if (!kit) {
    return (
      <svg className="shirt" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <path fill="currentColor" d={SHIRT_BODY} />
        <path className="trim" fill="currentColor" d={SHIRT_COLLAR} />
      </svg>
    );
  }
  return (
    <svg className="shirt shirt-kit" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <clipPath id={clip}><path d={SHIRT_BODY} /></clipPath>
      <g clipPath={`url(#${clip})`}>
        <path fill={kit.primary} d={SHIRT_BODY} />
        <KitPattern kit={kit} />
      </g>
      <path d={SHIRT_BODY} fill="none" stroke="rgb(0 0 0 / 0.3)" strokeWidth="1" />
      <path fill={kit.pattern === "PLAIN" ? kit.secondary : kit.primary} stroke={kit.secondary} strokeWidth="1.5" d={SHIRT_COLLAR} />
    </svg>
  );
}

/**
 * A points figure tagged as fantasy (what a player adds to a fantasy squad: captaincy,
 * bench and auto-subs applied) or matchday (the player's own points from playing,
 * bonuses and deductions). Each kind keeps one colour everywhere so they are never confused.
 */
export function PointsBadge({ kind, value, label }: { kind: "fantasy" | "matchday"; value: number | string; label?: string }) {
  const name = kind === "fantasy" ? "Fantasy points" : "Matchday points";
  return (
    <span className={`pts-badge pts-${kind}`} title={name}>
      {label && <span className="pts-badge-label">{label}</span>}
      <span className="pts-badge-value">{value}</span>
      {!label && <span className="visually-hidden"> {name.toLowerCase()}</span>}
    </span>
  );
}

/**
 * A match's score sheet: one table per team, a row per player with goals, assists, saves and
 * tackles, bonuses, fines by name and the matchday points this match earned them.
 */
export function ScoreSheet({ teams, sheet }: {
  teams: { id: string; name: string }[];
  sheet: { teamId: string; rows: ScoreSheetRow[] }[];
}) {
  if (sheet.every((t) => t.rows.length === 0)) return null;
  return (
    <section className="card score-sheet" aria-labelledby="score-sheet-head">
      <h2 id="score-sheet-head">Score sheet</h2>
      {teams.map((team, i) => {
        const rows = sheet.find((t) => t.teamId === team.id)?.rows ?? [];
        if (rows.length === 0) return null;
        return (
          <div key={team.id} className="table-wrap">
            <table>
              <caption className={`team-name ${kitClass(i)}`}>{team.name}</caption>
              <thead>
                <tr>
                  <th scope="col">Player</th><th scope="col" title="Goals">G</th><th scope="col" title="Assists">A</th>
                  <th scope="col" title="Saves and key tackles">Def</th><th scope="col" title="Team bonus, low concede and man of the match">Bon</th>
                  <th scope="col">Fines</th><th scope="col" title="Matchday points from this match">Pts</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.playerId} className={r.played ? undefined : "voided"}>
                    <th scope="row" className="wrap">
                      <Link href={playerCardHref(r.playerId)} scroll={false}>{r.displayName}</Link>
                      {r.motm && <span className="status ok" title="Man of the match">MOTM</span>}
                      {!r.played && <span className="meta"> did not play{r.dropoutPoints > 0 ? `, −${r.dropoutPoints}` : ""}</span>}
                    </th>
                    <td>{r.goals || "–"}</td>
                    <td>{r.assists || "–"}</td>
                    <td>{r.saves + r.keyTackles || "–"}</td>
                    <td>{r.bonusPoints || "–"}</td>
                    <td className="wrap">{r.fines.length === 0 ? "–" : r.fines.map((f, k) => <span key={k} className="loss">{k > 0 && ", "}{f.violation} −{f.points}</span>)}</td>
                    <td className="total">{r.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}
