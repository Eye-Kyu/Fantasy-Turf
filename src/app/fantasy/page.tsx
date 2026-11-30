import Link from "next/link";
import {
  Armchair, ArrowLeftRight, ChevronLeft, ChevronRight, TrendingUp, Check, Clock, Crown, History, ListOrdered, Plus, Repeat, Shirt, Sparkles, UserPlus, X, Zap, type LucideIcon,
} from "lucide-react";
import { getDb } from "@/db/client";
import { CAPTAIN_MULTIPLIER, FANTASY_BUDGET, PLAYERS_PER_SIDE, SQUAD, SQUAD_NAME, TRIPLE_CAPTAIN_MULTIPLIER } from "@/lib/constants";
import { CHIPS, type Chip } from "@/lib/domain";
import { CHIP_INFO, captainHindsight } from "@/lib/fantasy";
import { teamsLockAt } from "@/lib/gameweek";
import { formatCountdown, formatKickoff } from "@/lib/time";
import { getChipState, type ChipState } from "@/server/chips";
import { requireUser } from "@/server/current-user";
import { getCurrentSeason, getLineupForDisplay, getOpenGameweek, getSquad, hasTransferFor, listMarket } from "@/server/fantasy";
import { type GameweekFantasyStats, getFantasyLeaderboard, getGameweekFantasyStats, getSquadScores } from "@/server/fantasy-points";
import { getPriceMoves, getRecentForm } from "@/server/form";
import { getGameweekPoints } from "@/server/points";
import { FormBars, Notices, PointsBadge, SubTabs } from "../components";
import { LineupPitch } from "./lineup-pitch";
import { KitEditor } from "./kit-editor";
import { LineupEditor } from "./lineup-editor";
import { DuelsCard, LeaguesCard } from "./rivals";
import { listMyDuels } from "@/server/duels";
import { listMyLeagues } from "@/server/leagues";
import { LiveRefresh } from "../live-refresh";
import { CountUp } from "../count-up";
import {
  addPlayerAction, cancelChipAction, createSquadAction, freeHitSwapAction, playChipAction, setLineupAction, squadIdentityAction, transferAction,
} from "./actions";

const money = (value: number) => `${value.toFixed(1)}M`;

const CHIP_ICON: Record<Chip, LucideIcon> = { TRIPLE_CAPTAIN: Crown, BENCH_BOOST: Armchair, FREE_HIT: Zap };

type MarketPlayer = Awaited<ReturnType<typeof listMarket>>[number];

/** The fantasy page's three views. */
const TABS = [
  { key: "points", label: "Points", Icon: ListOrdered },
  { key: "team", label: "Pick Team", Icon: Shirt },
  { key: "transfers", label: "Transfers", Icon: ArrowLeftRight },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default async function FantasyPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; tab?: string; gw?: string }> }) {
  const user = await requireUser();
  const { error, saved, tab: tabParam, gw } = await searchParams;
  const db = getDb();
  const season = await getCurrentSeason(db);
  if (!season) {
    return (
      <main>
        <h1>Fantasy</h1>
        <div className="empty"><p>There is no season yet.</p></div>
      </main>
    );
  }

  const squad = await getSquad(db, user.userId, season.id);
  const market = await listMarket(db);

  if (!squad) {
    const recent = await getRecentForm(db, season.id);
    return (
      <main>
        <header className="page-head">
          <h1>Pick your squad</h1>
          <p>
            Choose {SQUAD.SIZE} players within a budget of {money(FANTASY_BUDGET)}. Each week you start as many as that week&rsquo;s
            format ({PLAYERS_PER_SIDE.MIN}- to {PLAYERS_PER_SIDE.MAX}-a-side) and the rest wait on the bench.
          </p>
        </header>
        <Notices error={error} saved={saved} />
        <form action={createSquadAction} className="stack">
          <input type="hidden" name="seasonId" value={season.id} />
          <label>Squad name
            <input name="name" required minLength={SQUAD_NAME.MIN} maxLength={SQUAD_NAME.MAX} placeholder="Kibra Galacticos" />
          </label>
          <ul className="market">
            {market.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" name="playerIds" value={p.id} />
                  <span className="row-main">
                    <span className="row-title">{p.displayName}</span>
                    <span className="meta">Rating {Math.round(p.rating)}</span>
                  </span>
                  <FormBars points={recent.form.get(p.id) ?? []} gameweeks={recent.gameweeks} />
                  <span className="row-figure">{money(p.price)}</span>
                </label>
              </li>
            ))}
          </ul>
          <button type="submit" className="sticky-submit"><Check aria-hidden="true" />Create squad</button>
        </form>
      </main>
    );
  }

  const open = await getOpenGameweek(db, season.id);
  const lineup = open ? await getLineupForDisplay(db, squad, open.id) : [];
  const chips = await getChipState(db, squad.id, open?.id ?? null);
  const freeHit = chips.active === "FREE_HIT";
  const transferUsed = open ? await hasTransferFor(db, squad.id, open.id) : false;
  const value = squad.players.reduce((sum, p) => sum + p.price, 0);
  const scores = await getSquadScores(db, squad.id);
  const [standings, moves] = await Promise.all([getFantasyLeaderboard(db, season.id), getPriceMoves(db, season.id)]);
  const myIndex = standings.findIndex((s) => s.squadId === squad.id);
  const standing = myIndex >= 0 ? { rank: myIndex + 1, previousRank: standings[myIndex]!.previousRank, of: standings.length } : undefined;
  const latest = scores.filter((s) => s.final).at(-1);
  // A gameweek under way (kicked off, not locked yet): its points so far, refreshed live.
  const live = scores.find((s) => !s.final && s.kickoffAt.getTime() <= Date.now());
  // Points come first once a gameweek is under way; before that, picking the team does.
  const tab: Tab = TABS.some((t) => t.key === tabParam) ? (tabParam as Tab) : live ? "points" : "team";
  // The Points tab steps through every gameweek that has kicked off (?gw=), newest by default.
  const played = scores.filter((s) => s.final || s.kickoffAt.getTime() <= Date.now());
  const viewed = played.find((s) => s.gameweekId === gw) ?? live ?? latest;
  // On Pick Team every plate shows what that player earned last gameweek.
  const lastPoints = tab === "team" && latest
    ? {
      gameweekId: latest.gameweekId,
      gameweekNumber: latest.gameweekNumber,
      points: Object.fromEntries((await getGameweekPoints(db, latest.gameweekId)).rows.map((r) => [r.playerId, r.total])),
    }
    : undefined;
  const viewedStats = tab === "points" && viewed ? await getGameweekFantasyStats(db, viewed.gameweekId) : null;
  const byId = new Map(market.map((p) => [p.id, p]));
  const missing = SQUAD.SIZE - squad.players.length;

  // The lineup is who plays this week: the squad, or the Free Hit picks.
  const inLineup = new Set(lineup.map((e) => e.playerId));
  const lineupPlayers = lineup.map((e) => ({ entry: e, player: byId.get(e.playerId)! })).filter((x) => x.player);
  const starters = lineupPlayers.filter((x) => x.entry.slot === "STARTER");
  const bench = lineupPlayers.filter((x) => x.entry.slot === "BENCH").sort((a, b) => a.entry.benchOrder! - b.entry.benchOrder!);
  const kit = { pattern: squad.kitPattern, primary: squad.kitPrimary, secondary: squad.kitSecondary };
  const captainId = lineup.find((e) => e.isCaptain)?.playerId;
  const captainTimes = chips.active === "TRIPLE_CAPTAIN" ? "triple" : "double";
  const countdown = open ? formatCountdown(teamsLockAt(open.kickoffAt), new Date()) : null;
  const [myDuels, myLeagues] = tab === "points"
    ? [await listMyDuels(db, { userId: user.userId, role: user.role }, season.id), await listMyLeagues(db, user.userId, season.id)]
    : [[], []];

  return (
    <main>
      <section className="band">
        <h1>{squad.name}</h1>
        <dl className="band-figures">
          {live && (
            <div className="live-figure"><dt><span className="status live pulse">Live</span> {live.gameweekName} so far</dt><dd className="lead"><CountUp value={live.total} /></dd></div>
          )}
          {latest && (
            <div><dt>{latest.gameweekName} points</dt><dd className="lead"><CountUp value={latest.total} /></dd></div>
          )}
          <div><dt>Squad value</dt><dd>{money(value)}</dd></div>
          <div><dt>In the bank</dt><dd>{money(squad.bank)}</dd></div>
        </dl>
      </section>
      <SubTabs
        items={TABS.map((t) => ({ href: `/fantasy?tab=${t.key}`, label: t.label, Icon: t.Icon }))}
        current={`/fantasy?tab=${tab}`}
        label="Fantasy views"
        keepScroll
      />
      <Notices error={error} saved={saved} />
      {tab === "team" && <KitEditor action={squadIdentityAction} seasonId={season.id} name={squad.name} kit={kit} />}
      {live && <LiveRefresh seconds={30} />}

      {open && tab !== "points" && (
        <p className="deadline">
          <Clock aria-hidden="true" />
          <span>Gameweek {open.number} deadline</span>
          <strong>{formatKickoff(teamsLockAt(open.kickoffAt))}</strong>
          {countdown && <span className="status soon">in {countdown}</span>}
          {tab === "team" && <span>{open.playersPerSide}-a-side: start {Math.min(open.playersPerSide, lineup.length)}.</span>}
        </p>
      )}

      {tab === "team" && (open ? (
        <>
          {missing > 0 && (
            <p className="notice"><UserPlus aria-hidden="true" />Your squad has {missing} empty place{missing === 1 ? "" : "s"}. <Link href="/fantasy?tab=transfers">Fill {missing === 1 ? "it" : "them"}</Link>, free.</p>
          )}
          <LineupEditor
            action={setLineupAction}
            gameweekId={open.id}
            starters={starters.map((x) => x.player)}
            bench={bench.map((x) => x.player)}
            captainId={captainId}
            captainTimes={captainTimes}
            benchBoost={chips.active === "BENCH_BOOST"}
            freeHit={freeHit}
            kit={kit}
            last={lastPoints}
          />
          <ChipsCard gameweekId={open.id} chips={chips} />
        </>
      ) : (
        <div className="empty"><p>No upcoming gameweek is open for changes. <Link href="/fantasy?tab=points">See your points</Link>.</p></div>
      ))}

      {tab === "transfers" && (
        <div className="stack">
          {!open && <div className="empty"><p>Transfers open with the next gameweek.</p></div>}
          {open && missing > 0 && (
            <form action={addPlayerAction} className="card">
              <h2><UserPlus aria-hidden="true" />Fill your squad</h2>
              <p className="muted">
                Squads have {SQUAD.SIZE} players. Add {missing} more; this doesn&rsquo;t use your transfer.
              </p>
              <input type="hidden" name="seasonId" value={season.id} />
              <label>Add
                <select name="playerId" required>
                  {market.filter((p) => !squad.players.some((s) => s.id === p.id) && p.price <= squad.bank).map((p) => (
                    <option key={p.id} value={p.id}>{p.displayName} ({money(p.price)})</option>
                  ))}
                </select>
              </label>
              <button type="submit"><Plus aria-hidden="true" />Add player</button>
            </form>
          )}
          {open && (freeHit ? (
            <FreeHitSwap
              gameweekId={open.id}
              out={lineupPlayers.map((x) => x.player)}
              candidates={market.filter((p) => !inLineup.has(p.id))}
            />
          ) : (
            <form action={transferAction} className="card">
              <h2><ArrowLeftRight aria-hidden="true" />Transfer</h2>
              {transferUsed ? (
                <p className="muted">You&rsquo;ve used this gameweek&rsquo;s transfer.</p>
              ) : (
                <>
                  <p className="muted">One a gameweek, at today&rsquo;s prices. You have {money(squad.bank)} in the bank.</p>
                  <input type="hidden" name="seasonId" value={season.id} />
                  <label>Sell
                    <select name="playerOutId" required>
                      {squad.players.map((p) => <option key={p.id} value={p.id}>{p.displayName} ({money(p.price)})</option>)}
                    </select>
                  </label>
                  <label>Buy
                    <select name="playerInId" required>
                      {market.filter((m) => !squad.players.some((p) => p.id === m.id)).map((p) => (
                        <option key={p.id} value={p.id}>{p.displayName} ({money(p.price)})</option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className="ghost"><ArrowLeftRight aria-hidden="true" />Make transfer</button>
                </>
              )}
            </form>
          ))}
          <PriceMovesCard moves={moves} />
        </div>
      )}

      {tab === "points" && (
        <div className="stack">
          {viewed ? (
            <>
              <PointsHeader viewed={viewed} played={played} stats={viewedStats} mySquadId={squad.id} />
              <LineupPitch score={viewed} kit={kit} />
              <GameweekRecap score={viewed} standing={viewed === latest ? standing : undefined} />
              {played.length > 1 && <GameweekHistory played={played} viewedId={viewed.gameweekId} />}
            </>
          ) : <div className="empty"><p>Points appear once your first gameweek kicks off.</p></div>}
          <DuelsCard duels={myDuels} />
          <LeaguesCard leagues={myLeagues} />
          <div className="row-links">
            <Link href="/fantasy/leaderboard" className="button ghost"><ListOrdered aria-hidden="true" />Fantasy leaderboard</Link>
            <Link href={`/fantasy/squads/${squad.id}`} className="button ghost"><History aria-hidden="true" />Past lineups</Link>
          </div>
        </div>
      )}
    </main>
  );
}

/** The three chips, folded away unless one is on: played on this gameweek (cancel), used earlier, or ready to play. */
function ChipsCard({ gameweekId, chips }: { gameweekId: string; chips: ChipState }) {
  return (
    <details className="card chips-panel" open={chips.active !== null}>
      <summary>
        <h2><Sparkles aria-hidden="true" />Chips</h2>
        <span className="meta">{chips.active ? `${CHIP_INFO[chips.active].name} is on` : `${CHIPS.length - chips.used.length} ready to play`}</span>
      </summary>
      <p className="muted">Each chip once a season, one per gameweek. You can cancel until the deadline.</p>
      <ul className="chip-list">
        {CHIPS.map((chip) => {
          const used = chips.used.find((u) => u.chip === chip);
          const activeHere = chips.active === chip;
          const Icon = CHIP_ICON[chip];
          return (
            <li key={chip} className={`chip-${chip.toLowerCase()}${activeHere ? " on" : used ? " used" : ""}`}>
              <span className="chip-icon"><Icon aria-hidden="true" /></span>
              <span className="row-main">
                <span className="row-title">{CHIP_INFO[chip].name}</span>
                <span className="meta">{CHIP_INFO[chip].description}</span>
              </span>
              {activeHere ? (
                <form action={cancelChipAction}>
                  <input type="hidden" name="gameweekId" value={gameweekId} />
                  <span className="status chip-on">On</span>
                  <button type="submit" className="small ghost"><X aria-hidden="true" />Cancel</button>
                </form>
              ) : used ? (
                <span className="status done">Used GW{used.gameweekNumber}</span>
              ) : (
                <form action={playChipAction}>
                  <input type="hidden" name="gameweekId" value={gameweekId} />
                  <input type="hidden" name="chip" value={chip} />
                  <button type="submit" className="small" disabled={chips.active !== null} aria-describedby={chips.active ? `chip-why-${chip}` : undefined}>Play</button>
                  {chips.active && <span id={`chip-why-${chip}`} className="meta">One chip a week: cancel {CHIP_INFO[chips.active].name} first</span>}
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

/** With a Free Hit on: swap anyone in this week's lineup for anyone outside it. */
function FreeHitSwap({ gameweekId, out, candidates }: { gameweekId: string; out: MarketPlayer[]; candidates: MarketPlayer[] }) {
  return (
    <form action={freeHitSwapAction} className="card">
      <h2><Zap aria-hidden="true" />Free Hit swaps</h2>
      <p className="muted">As many as you like, for this week only, within your squad&rsquo;s value. Your squad comes back next week.</p>
      <input type="hidden" name="gameweekId" value={gameweekId} />
      <label>Drop
        <select name="playerOutId" required>
          {out.map((p) => <option key={p.id} value={p.id}>{p.displayName} ({money(p.price)})</option>)}
        </select>
      </label>
      <label>Bring in
        <select name="playerInId" required>
          {candidates.map((p) => <option key={p.id} value={p.id}>{p.displayName} ({money(p.price)})</option>)}
        </select>
      </label>
      <button type="submit" className="ghost"><Repeat aria-hidden="true" />Swap</button>
    </form>
  );
}

type SquadScore = Awaited<ReturnType<typeof getSquadScores>>[number];

const pointsHref = (gameweekId: string) => `/fantasy?tab=points&gw=${gameweekId}`;

/**
 * FPL-style head of the Points tab: arrows to the gameweek before and after, the squad's
 * fantasy total for the one shown, and the average and highest across every squad.
 */
function PointsHeader({ viewed, played, stats, mySquadId }: {
  viewed: SquadScore; played: SquadScore[]; stats: GameweekFantasyStats | null; mySquadId: string;
}) {
  const i = played.findIndex((s) => s.gameweekId === viewed.gameweekId);
  const before = played[i - 1];
  const after = played[i + 1];
  return (
    <section className="points-head">
      <nav className="gw-stepper" aria-label="Gameweeks">
        {before
          ? <Link href={pointsHref(before.gameweekId)} scroll={false} className="button ghost small" aria-label={`Previous: ${before.gameweekName}`}><ChevronLeft aria-hidden="true" /></Link>
          : <span className="button ghost small" aria-disabled="true"><ChevronLeft aria-hidden="true" /></span>}
        <h2>{viewed.gameweekName}{!viewed.final && <> <span className="status live pulse">Live</span></>}</h2>
        {after
          ? <Link href={pointsHref(after.gameweekId)} scroll={false} className="button ghost small" aria-label={`Next: ${after.gameweekName}`}><ChevronRight aria-hidden="true" /></Link>
          : <span className="button ghost small" aria-disabled="true"><ChevronRight aria-hidden="true" /></span>}
      </nav>
      <dl className="points-figures">
        <div><dt>Average</dt><dd>{stats?.average ?? "–"}</dd></div>
        <div className="points-total"><dt>{viewed.final ? "Final points" : "Points so far"}</dt><dd><CountUp value={viewed.total} /></dd></div>
        <div>
          <dt>Highest</dt>
          <dd>
            {stats?.highest
              ? stats.highest.squadId === mySquadId ? stats.highest.points : <Link href={`/fantasy/squads/${stats.highest.squadId}`}>{stats.highest.points}</Link>
              : "–"}
          </dd>
        </div>
      </dl>
      {viewed.chip && <p className="points-chip"><span className={`chip-tag chip-${viewed.chip.toLowerCase()}`}>{CHIP_INFO[viewed.chip].name} played</span></p>}
    </section>
  );
}

/** The shown gameweek made personal: where it left you, your best player, and what a different captain would have scored. */
function GameweekRecap({ score, standing }: { score: SquadScore; standing?: { rank: number; previousRank: number | null; of: number } }) {
  const multiplier = score.chip === "TRIPLE_CAPTAIN" ? TRIPLE_CAPTAIN_MULTIPLIER : CAPTAIN_MULTIPLIER;
  const hindsight = captainHindsight(score.players, multiplier);
  const best = [...score.players].filter((p) => p.role !== "unused").sort((a, b) => b.points - a.points)[0];
  const moved = standing?.previousRank ? standing.previousRank - standing.rank : 0;
  return (
    <section className="card">
      <dl className="recap">
        {standing && (
          <div>
            <dt>Your position</dt>
            <dd>
              {standing.rank} of {standing.of}
              {moved !== 0 && <span className={moved > 0 ? "gain" : "loss"}> ({moved > 0 ? "up" : "down"} {Math.abs(moved)})</span>}
            </dd>
          </div>
        )}
        {best && best.points > 0 && <div><dt>Best player</dt><dd className="honour">{best.displayName}, {best.points} pts</dd></div>}
        {score.final && (
          <div>
            <dt>Captain</dt>
            <dd>
              {hindsight.missed > 0 && hindsight.bestPlayerId
                ? <>Captaining {score.players.find((p) => p.playerId === hindsight.bestPlayerId)?.displayName} would have added <span className="loss">{hindsight.missed}</span></>
                : "You picked the right captain."}
            </dd>
          </div>
        )}
      </dl>
      <p className="meta">Tap a shirt to see how that player&rsquo;s matchday points became your fantasy points.</p>
    </section>
  );
}

/** Every gameweek the squad has played, newest first; each opens on the pitch above. */
function GameweekHistory({ played, viewedId }: { played: SquadScore[]; viewedId: string }) {
  return (
    <details className="card">
      <summary><h2><History aria-hidden="true" />Your gameweeks</h2><span className="meta">{played.length}</span></summary>
      <ul className="plain">
        {[...played].reverse().map((s) => (
          <li key={s.gameweekId}>
            <Link href={pointsHref(s.gameweekId)} scroll={false} className="row-main" aria-current={s.gameweekId === viewedId ? "page" : undefined}>
              <span className="row-title">{s.gameweekName}</span>
              <span className="meta">{s.final ? "Final" : "Live"}{s.chip ? ` · ${CHIP_INFO[s.chip].name}` : ""}</span>
            </Link>
            <PointsBadge kind="fantasy" value={s.total} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Who got dearer and cheaper when the last gameweek locked: worth knowing before a transfer. */
function PriceMovesCard({ moves }: { moves: Awaited<ReturnType<typeof getPriceMoves>> }) {
  if (moves.risers.length === 0 && moves.fallers.length === 0) return null;
  const row = (m: (typeof moves.risers)[number], up: boolean) => (
    <li key={m.playerId}>
      <span className="row-title">{m.displayName}</span>
      <span className={`row-figure ${up ? "gain" : "loss"}`}>{up ? "▲" : "▼"} {money(m.after)}<span className="meta"> from {money(m.before)}</span></span>
    </li>
  );
  return (
    <section className="card">
      <h2><TrendingUp aria-hidden="true" />Price changes after Gameweek {moves.gameweekNumber}</h2>
      <ul className="plain">
        {moves.risers.map((m) => row(m, true))}
        {moves.fallers.map((m) => row(m, false))}
      </ul>
    </section>
  );
}
