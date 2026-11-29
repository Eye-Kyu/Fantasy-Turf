import Link from "next/link";
import { ClipboardList, Goal, Hand, Image as ImageIcon, ListChecks, Plus, Send, Share2, Shield, Timer } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { areTeamsLocked } from "@/lib/gameweek";
import { tallyScore } from "@/lib/match-events";
import { matchSummaryText, whatsappShareUrl } from "@/lib/share";
import { shirtName } from "@/lib/names";
import { formatClock, formatKickoff } from "@/lib/time";
import { requireUser, toActor } from "@/server/current-user";
import { NotFoundError } from "@/server/errors";
import { getMatchView, listMatchAudit } from "@/server/scoring";
import { getTalk, listMentionables } from "@/server/talk";
import { Notices, Scoreboard, kitClass } from "../../components";
import {
  addMissedEventAction, changePlayerAction, claimScoringAction, lockGameweekAction, motmAction, reconcileAction, releaseScoringAction, voidEventAction,
} from "./actions";
import { Talk } from "../../social/talk";
import { LiveRefresh } from "../../live-refresh";

const LABEL = { GOAL: "Goal", ASSIST: "Assist", SAVE: "Save", KEY_TACKLE: "Key tackle" } as const;
const AUDIT_VERB = { CREATE: "Recorded", VOID: "Voided", EDIT: "Changed", OVERRIDE: "Overrode" } as const;

/** ", Gaucho to Karanu" for a player change; nothing for the rest. */
function auditChange(before: unknown, after: unknown, names: Map<string, string>): string {
  const from = (before as { playerId?: string } | null)?.playerId;
  const to = (after as { playerId?: string } | null)?.playerId;
  return from && to && from !== to ? `, ${names.get(from) ?? "?"} to ${names.get(to) ?? "?"}` : "";
}
/** One icon per kind of event, so the timeline reads at a glance. */
const EVENT_ICON = { GOAL: Goal, ASSIST: Send, SAVE: Hand, KEY_TACKLE: Shield } as const;

function Post({ action, fields, label, ghost = true }: {
  action: (formData: FormData) => Promise<void>;
  fields: Record<string, string>;
  label: string;
  ghost?: boolean;
}) {
  return (
    <form action={action}>
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit" className={`small ${ghost ? "ghost" : ""}`}>{label}</button>
    </form>
  );
}

export default async function MatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { error, saved } = await searchParams;

  const db = getDb();
  let view;
  try {
    view = await getMatchView(db, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const { match, gameweek, teams, events, userIdsPlaying } = view;

  const open = areTeamsLocked(gameweek.kickoffAt, new Date());
  const isOrganizer = can(user.role, "reconcileMatches");
  const playing = userIdsPlaying.has(user.userId);
  const isScorer = match.liveScorerId === user.userId;
  const canScore = open && !playing && (isOrganizer || (isScorer && !gameweek.lockedAt));
  const canClaim = open && !playing && !isScorer && !gameweek.lockedAt && (!match.liveScorerId || isOrganizer);
  const canReview = open && !playing && isOrganizer;
  const locked = gameweek.lockedAt !== null;
  // From kick-off until the match is reconciled, the page follows the score by itself.
  const isLive = !locked && !match.reconciledAt && Date.now() >= gameweek.kickoffAt.getTime();

  const score = tallyScore(events, teams.map((team) => team.id));
  const playerName = new Map(teams.flatMap((team) => team.players.map((p) => [p.playerId, p.displayName] as const)));
  const teamName = new Map(teams.map((team) => [team.id, team.name] as const));
  const live = events.filter((e) => !e.voided);
  const scorers: Record<string, string[]> = {};
  for (const e of live) if (e.type === "GOAL") (scorers[e.teamId] ??= []).push(shirtName(playerName.get(e.playerId) ?? "?"));
  // Goals still without an assist: the ones a missed assist can be added to.
  const assisted = new Set(live.filter((e) => e.type === "ASSIST").map((e) => e.relatedClientId));
  const openGoals = live.filter((e) => e.type === "GOAL" && !assisted.has(e.clientId));
  const involvement = new Map<string, { name: string; goals: number; assists: number }>();
  for (const e of live) {
    if (e.type !== "GOAL" && e.type !== "ASSIST") continue;
    const entry = involvement.get(e.playerId) ?? { name: playerName.get(e.playerId) ?? "?", goals: 0, assists: 0 };
    if (e.type === "GOAL") entry.goals += 1;
    else entry.assists += 1;
    involvement.set(e.playerId, entry);
  }
  const shareText = matchSummaryText({
    gameweekNumber: gameweek.number,
    matchNumber: match.number,
    teams: teams.map((team) => ({ name: team.name, goals: score[team.id] ?? 0 })),
    scorers: [...involvement.values()],
  });
  const [audit, talk, people] = await Promise.all([isOrganizer ? listMatchAudit(db, id) : [], getTalk(db, { type: "MATCH", id }, toActor(user)), listMentionables(db)]);

  return (
    <main>
      <header className="page-head">
        <Link href={`/gameweeks/${gameweek.id}/teams`} className="crumb">Teams</Link>
        <h1>Match {match.number}, Gameweek {gameweek.number}</h1>
        <p>
          Kick-off {formatKickoff(gameweek.kickoffAt)}
          {locked ? <span className="status done">Gameweek locked</span> : match.reconciledAt ? <span className="status ok">Reconciled</span> : isLive ? <span className="status live pulse">Live</span> : null}
        </p>
      </header>
      <Notices error={error} saved={saved} />

      {isLive && <LiveRefresh />}
      <Scoreboard teams={teams} score={score} scorers={scorers} />

      <div className="row-actions">
        <a href={whatsappShareUrl(shareText)} target="_blank" rel="noopener noreferrer" className="button ghost"><Share2 aria-hidden="true" />Share result on WhatsApp</a>
        <a href={`/api/matches/${id}/card`} target="_blank" rel="noopener noreferrer" className="button ghost"><ImageIcon aria-hidden="true" />Result card (image)</a>
      </div>

      <section className="card">
        <h2><Timer aria-hidden="true" />Live scoring</h2>
        <p className="muted">
          {!open ? "Opens when teams lock, 3 hours before kick-off." : match.liveScorerId ? (isScorer ? "You are the live scorer." : "Someone is scoring this match.") : "Nobody is scoring yet."}
          {playing && " You play in this match, so you can't score or reconcile it."}
        </p>
        <div className="row-actions">
          {canScore && <Link className="button" href={`/matches/${id}/score`}>Open scoring screen</Link>}
          {canClaim && <Post action={claimScoringAction} fields={{ matchId: id }} label={match.liveScorerId ? "Take over scoring" : "Start scoring"} ghost={false} />}
          {match.liveScorerId && (isScorer || isOrganizer) && <Post action={releaseScoringAction} fields={{ matchId: id }} label="Release" />}
        </div>
      </section>

      <section className="card">
        <h2><Goal aria-hidden="true" />Events</h2>
        {events.length === 0 && <p className="muted">Nothing recorded yet.</p>}
        <ul className="plain timeline">
          {events.map((event) => {
            const sameTeam = teams.find((team) => team.id === event.teamId)?.players ?? [];
            const Icon = EVENT_ICON[event.type];
            return (
              <li key={event.clientId} className={`${kitClass(Math.max(0, teams.findIndex((t) => t.id === event.teamId)))}${event.voided ? " voided" : ""}`}>
                <span className={`event-icon ${event.type.toLowerCase()}`}><Icon aria-hidden="true" /></span>
                <span className="row-main">
                  <span className="row-title">{LABEL[event.type]}, {playerName.get(event.playerId)}</span>
                  <span className="meta">
                    {formatClock(new Date(event.occurredAt))}, <span className="kit-swatch" aria-hidden="true" />{teamName.get(event.teamId)}{event.voided && ". Voided"}
                  </span>
                </span>
                {canReview && !event.voided && (
                  <span className="row-actions">
                    <form action={changePlayerAction} className="row-actions">
                      <input type="hidden" name="matchId" value={id} />
                      <input type="hidden" name="clientId" value={event.clientId} />
                      <select name="playerId" defaultValue={event.playerId} aria-label="Player">
                        {sameTeam.map((p) => <option key={p.playerId} value={p.playerId}>{p.displayName}</option>)}
                      </select>
                      <button type="submit" className="small ghost">Change</button>
                    </form>
                    <Post action={voidEventAction} fields={{ matchId: id, clientId: event.clientId }} label="Void" />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <Talk target={{ type: "MATCH", id }} talk={talk} page={`/matches/${id}`} people={people} title="Banter" placeholder="Who was the real man of the match?" />

      {canReview && (
        <section className="card">
          <h2><ListChecks aria-hidden="true" />Reconciliation</h2>
          <p className="muted">
            Check the log above, fix anything wrong, then confirm. Changing events after confirming asks for another review.
            Mark who turned up on the <Link href={`/gameweeks/${gameweek.id}`}>gameweek page</Link> first, so team bonuses reach everyone who played.
          </p>
          <form action={motmAction} className="row-actions">
            <input type="hidden" name="matchId" value={id} />
            <label>Man of the match (+5)
              <select name="playerId" defaultValue={match.motmPlayerId ?? ""}>
                <option value="">None</option>
                {teams.flatMap((t) => t.players).map((p) => <option key={p.playerId} value={p.playerId}>{p.displayName}</option>)}
              </select>
            </label>
            <button type="submit" className="small">Save</button>
          </form>
          <form action={addMissedEventAction} className="stack missed-event" aria-labelledby="missed-head">
            <h3 id="missed-head"><Plus aria-hidden="true" />Add a missed event</h3>
            <input type="hidden" name="matchId" value={id} />
            <div className="form-grid">
              <label>Event
                <select name="type" defaultValue="GOAL">
                  {(Object.keys(LABEL) as (keyof typeof LABEL)[]).map((type) => <option key={type} value={type}>{LABEL[type]}</option>)}
                </select>
              </label>
              <label>Player
                <select name="playerId" required>
                  {teams.map((team) => (
                    <optgroup key={team.id} label={team.name}>
                      {team.players.map((p) => <option key={p.playerId} value={p.playerId}>{p.displayName}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>For the goal (assists only)
                <select name="goalClientId" defaultValue="">
                  <option value="">None</option>
                  {openGoals.map((g) => (
                    <option key={g.clientId} value={g.clientId}>{formatClock(new Date(g.occurredAt))}, {playerName.get(g.playerId)}</option>
                  ))}
                </select>
              </label>
              <label>Time (optional)
                <input type="time" name="time" />
              </label>
            </div>
            <button type="submit" className="ghost"><Plus aria-hidden="true" />Add event</button>
          </form>
          <div className="row-actions">
            {!locked && <Post action={reconcileAction} fields={{ matchId: id }} label={match.reconciledAt ? "Re-confirm match" : "Confirm match"} ghost={false} />}
            {!locked && (
              <Post action={lockGameweekAction} fields={{ matchId: id, gameweekId: gameweek.id }} label="Lock gameweek" />
            )}
          </div>
          {locked && <p className="muted">Locked. Changes from here are recorded as overrides.</p>}
        </section>
      )}

      {isOrganizer && audit.length > 0 && (
        <section className="card">
          <h2><ClipboardList aria-hidden="true" />Audit log</h2>
          <ul className="plain">
            {audit.map((row) => (
              <li key={row.id}>
                <span className="row-main">
                  <span className="row-title">{AUDIT_VERB[row.action]} {LABEL[row.eventType].toLowerCase()}, {playerName.get(row.eventPlayerId) ?? "?"}</span>
                  <span className="meta">by {row.actorName}{auditChange(row.before, row.after, playerName)}</span>
                </span>
                <span className="muted">{formatClock(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
