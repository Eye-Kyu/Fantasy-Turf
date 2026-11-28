import Link from "next/link";
import {
  Armchair, ArrowLeftRight, Check, Clock, Crown, History, ListOrdered, Plus, Repeat, Sparkles, UserPlus, X, Zap, type LucideIcon,
} from "lucide-react";
import { getDb } from "@/db/client";
import { FANTASY_BUDGET, PLAYERS_PER_SIDE, SQUAD } from "@/lib/constants";
import { CHIPS, type Chip } from "@/lib/domain";
import { CHIP_INFO } from "@/lib/fantasy";
import { teamsLockAt } from "@/lib/gameweek";
import { formatKickoff } from "@/lib/time";
import { getChipState, type ChipState } from "@/server/chips";
import { requireUser } from "@/server/current-user";
import { getCurrentSeason, getLineupForDisplay, getOpenGameweek, getSquad, hasTransferFor, listMarket } from "@/server/fantasy";
import { getSquadScores } from "@/server/fantasy-points";
import { Notices, Shirt, formation } from "../components";
import {
  addPlayerAction, cancelChipAction, createSquadAction, freeHitSwapAction, playChipAction, setLineupAction, transferAction,
} from "./actions";

const money = (value: number) => `${value.toFixed(1)}M`;

const CHIP_ICON: Record<Chip, LucideIcon> = { TRIPLE_CAPTAIN: Crown, BENCH_BOOST: Armchair, FREE_HIT: Zap };

type MarketPlayer = Awaited<ReturnType<typeof listMarket>>[number];

export default async function FantasyPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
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
          <ul className="market">
            {market.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" name="playerIds" value={p.id} />
                  <span className="row-main">
                    <span className="row-title">{p.displayName}</span>
                    <span className="meta">Rating {p.rating}</span>
                  </span>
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
  const latest = scores.filter((s) => s.final).at(-1);
  const byId = new Map(market.map((p) => [p.id, p]));
  const missing = SQUAD.SIZE - squad.players.length;

  // The lineup is who plays this week: the squad, or the Free Hit picks.
  const inLineup = new Set(lineup.map((e) => e.playerId));
  const lineupPlayers = lineup.map((e) => ({ entry: e, player: byId.get(e.playerId)! })).filter((x) => x.player);
  const starters = lineupPlayers.filter((x) => x.entry.slot === "STARTER");
  const bench = lineupPlayers.filter((x) => x.entry.slot === "BENCH").sort((a, b) => a.entry.benchOrder! - b.entry.benchOrder!);
  const captainId = lineup.find((e) => e.isCaptain)?.playerId;
  const captainTimes = chips.active === "TRIPLE_CAPTAIN" ? "triple" : "double";

  const card = ({ entry, player }: (typeof lineupPlayers)[number], onBench: boolean) => (
    <div key={player.id} className={`shirt-card${onBench ? " bench-card" : ""}`}>
      <Shirt />
      <label className="cap-toggle">
        <input type="radio" name="captainId" value={player.id} defaultChecked={player.id === captainId} aria-label={`Captain ${player.displayName}`} />
        <span aria-hidden="true">C</span>
      </label>
      <span className="plate">
        <span className="plate-name">{player.displayName}</span>
        <span className="plate-meta">{money(player.price)}</span>
      </span>
      <select name={`slot_${player.id}`} defaultValue={entry.slot === "STARTER" ? "starter" : `bench${entry.benchOrder}`} aria-label={`Slot for ${player.displayName}`}>
        <option value="starter">Starts</option>
        {bench.map((_, i) => <option key={i} value={`bench${i + 1}`}>Sub {i + 1}</option>)}
      </select>
    </div>
  );

  return (
    <main>
      <section className="band">
        <div className="section-head">
          <h1>My squad</h1>
          <span className="row-links">
            <Link href={`/fantasy/squads/${squad.id}`} className="button small ghost"><History aria-hidden="true" />Past lineups</Link>
            <Link href="/fantasy/leaderboard" className="button small ghost"><ListOrdered aria-hidden="true" />Fantasy leaderboard</Link>
          </span>
        </div>
        <dl className="band-figures">
          {latest && (
            <div><dt>{latest.gameweekName} points</dt><dd className="lead">{latest.total}</dd></div>
          )}
          <div><dt>Squad value</dt><dd>{money(value)}</dd></div>
          <div><dt>In the bank</dt><dd>{money(squad.bank)}</dd></div>
        </dl>
      </section>
      <Notices error={error} saved={saved} />

      {open ? (
        <>
          <p className="deadline">
            <Clock aria-hidden="true" />
            <span>Gameweek {open.number} deadline</span>
            <strong>{formatKickoff(teamsLockAt(open.kickoffAt))}</strong>
            <span>{open.playersPerSide}-a-side: start {Math.min(open.playersPerSide, lineup.length)}. Lineups, transfers and chips close then.</span>
          </p>

          {missing > 0 && (
            <form action={addPlayerAction} className="card">
              <h2><UserPlus aria-hidden="true" />Fill your squad</h2>
              <p className="muted">
                Squads now have {SQUAD.SIZE} players. Add {missing} more; this doesn&rsquo;t use your transfer.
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

          <div className="split">
            <form action={setLineupAction} className="stack" aria-labelledby="lineup-head">
              <div className="section-head">
                <h2 id="lineup-head">{freeHit ? <Zap aria-hidden="true" /> : null}{freeHit ? "Free Hit lineup" : "Lineup"}</h2>
                <span className="meta">Tap C to pick your captain (scores {captainTimes}).</span>
              </div>
              <input type="hidden" name="gameweekId" value={open.id} />
              <div className="pitch">
                <span className="pitch-lines" aria-hidden="true" />
                {formation(starters).map((row, i) => (
                  <div key={i} className="pitch-row">{row.map((x) => card(x, false))}</div>
                ))}
              </div>
              {bench.length > 0 && (
                <div className="bench">
                  <h3><Armchair aria-hidden="true" />Bench{chips.active === "BENCH_BOOST" ? " (boosted: they all score)" : ""}</h3>
                  <div className="pitch-row">{bench.map((x) => card(x, true))}</div>
                </div>
              )}
              <div className="lineup-save">
                <button type="submit"><Check aria-hidden="true" />Save lineup</button>
              </div>
            </form>

            <div className="stack">
              <ChipsCard gameweekId={open.id} chips={chips} />
              {freeHit ? (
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
              )}
              {latest && <LatestPoints latest={latest} />}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="empty"><p>No upcoming gameweek is open for changes.</p></div>
          {latest && <LatestPoints latest={latest} />}
        </>
      )}
    </main>
  );
}

/** The three chips: played on this gameweek (cancel), used earlier, or ready to play. */
function ChipsCard({ gameweekId, chips }: { gameweekId: string; chips: ChipState }) {
  return (
    <section className="card" aria-labelledby="chips-head">
      <h2 id="chips-head"><Sparkles aria-hidden="true" />Chips</h2>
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
                  <button type="submit" className="small" disabled={chips.active !== null}>Play</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </section>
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

const ROLE_NOTE = { starter: null, substitute: "Came on", unused: "Bench", boosted: "Bench Boost" } as const;

/** The last locked gameweek's points, player by player. */
function LatestPoints({ latest }: { latest: SquadScore }) {
  return (
    <section className="card">
      <h2>{latest.gameweekName}: {latest.total} points</h2>
      {latest.chip && <p><span className={`chip-tag chip-${latest.chip.toLowerCase()}`}>{CHIP_INFO[latest.chip].name} played</span></p>}
      <ul className="plain">
        {latest.players.map((p) => (
          <li key={p.playerId}>
            <span className="row-main">
              <span className="row-title">{p.displayName}{p.captain ? " (C)" : ""}</span>
              {ROLE_NOTE[p.role] && <span className="meta">{ROLE_NOTE[p.role]}</span>}
            </span>
            <span className="row-figure">{p.points}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
