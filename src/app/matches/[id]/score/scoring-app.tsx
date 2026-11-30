"use client";

/**
 * The live scoring screen. Works with no signal: every tap becomes a queued operation
 * saved on the phone, shown immediately, and sent to the server whenever a connection
 * exists. Each event has a client-made id, so sending twice never double-counts.
 * Organizers also fine from here (violations next to goals and tackles), queued the same way.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { newClientId } from "@/lib/client-id";
import type { EventType } from "@/lib/domain";
import { type EventView, type FineView, type ScoringOp, applyFineOps, applyOps, lastUndoable, mergeEvents, tallyScore } from "@/lib/match-events";
import { Scoreboard } from "../../../components";

interface Team {
  id: string;
  name: string;
  players: { playerId: string; displayName: string }[];
}

const ACTIONS: { type: Exclude<EventType, "ASSIST">; label: string }[] = [
  { type: "GOAL", label: "Goal" },
  { type: "SAVE", label: "Save" },
  { type: "KEY_TACKLE", label: "Tackle" },
];
interface Violation {
  id: string;
  name: string;
  points: number;
}

const LABEL: Record<EventType, string> = { GOAL: "Goal", ASSIST: "Assist", SAVE: "Save", KEY_TACKLE: "Tackle" };

/** Reads a saved array; a missing, blocked or corrupt store just means an empty one. */
function loadSaved<T>(key: string): T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: everything still works until the page is closed.
  }
}

export function ScoringApp({
  matchId,
  matchNumber,
  teams,
  initialEvents,
  initialFines = [],
  violations = [],
}: {
  matchId: string;
  matchNumber: number;
  teams: Team[];
  initialEvents: EventView[];
  initialFines?: FineView[];
  /** Empty for anyone who may not fine, which hides the Fine button. */
  violations?: Violation[];
}) {
  const storageKey = `scoring-queue:${matchId}`;
  const eventsKey = `scoring-events:${matchId}`;
  const finesKey = `scoring-fines:${matchId}`;
  const canFine = violations.length > 0;
  const [serverEvents, setServerEvents] = useState(initialEvents);
  const [serverFines, setServerFines] = useState(initialFines);
  const [fining, setFining] = useState(false);
  const [queue, setQueue] = useState<ScoringOp[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(true);
  const [selected, setSelected] = useState<{ teamId: string; playerId: string } | null>(null);
  const [assistFor, setAssistFor] = useState<EventView | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const sending = useRef(false);

  // Restore saved state after the first render (localStorage does not exist on the
  // server). The page itself may be an old cached copy when offline, so also merge in
  // the newest events this phone last got from the server.
  useEffect(() => {
    setQueue(loadSaved<ScoringOp>(storageKey));
    setServerEvents((current) => mergeEvents(current, loadSaved<EventView>(eventsKey)));
    setServerFines((current) => mergeEvents(current, loadSaved<FineView>(finesKey)));
    setOnline(navigator.onLine);
    setLoaded(true);
    navigator.serviceWorker?.register("/sw.js").catch(() => {});
  }, [storageKey, eventsKey, finesKey]);

  useEffect(() => {
    if (loaded) save(storageKey, queue);
  }, [queue, loaded, storageKey]);

  useEffect(() => {
    if (loaded) save(eventsKey, serverEvents);
  }, [serverEvents, loaded, eventsKey]);

  useEffect(() => {
    if (loaded) save(finesKey, serverFines);
  }, [serverFines, loaded, finesKey]);

  const events = useMemo(() => applyOps(serverEvents, queue), [serverEvents, queue]);
  const fines = useMemo(() => applyFineOps(serverFines, queue), [serverFines, queue]);
  const score = tallyScore(events, teams.map((team) => team.id));
  const nameOf = useMemo(() => new Map(teams.flatMap((t) => t.players.map((p) => [p.playerId, p.displayName] as const))), [teams]);

  const flush = useCallback(async () => {
    if (sending.current || queue.length === 0 || !navigator.onLine) return;
    sending.current = true;
    const sent = queue;
    try {
      const response = await fetch(`/api/matches/${matchId}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: sent }),
      });
      if (response.status === 401) {
        setProblems(["You've been signed out. Sign in again; your queued events are kept on this phone."]);
        return;
      }
      if (!response.ok) return; // try again later; nothing was lost
      const data = (await response.json()) as {
        results: { clientId: string; status: "ok" | "rejected"; message?: string }[];
        events: EventView[];
        fines?: FineView[];
      };
      const rejected = data.results.filter((r) => r.status === "rejected").map((r) => r.message ?? "An event was rejected");
      if (rejected.length > 0) setProblems((prev) => [...prev, ...rejected]);
      setServerEvents(data.events);
      if (data.fines) setServerFines(data.fines);
      // Drop what was sent (accepted or rejected); keep anything added while sending.
      setQueue((current) => current.slice(sent.length));
    } catch {
      // Offline or server unreachable: keep the queue and try again.
    } finally {
      sending.current = false;
    }
  }, [queue, matchId]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Send whenever something is waiting and we are online, and retry every 10 seconds.
  useEffect(() => {
    if (!loaded || !online) return;
    void flush();
    const timer = setInterval(() => void flush(), 10_000);
    return () => clearInterval(timer);
  }, [loaded, online, flush]);

  const add = (type: EventType, teamId: string, playerId: string, relatedClientId: string | null = null): EventView => {
    const op: ScoringOp = { kind: "add", clientId: newClientId(), type, teamId, playerId, relatedClientId, occurredAt: new Date().toISOString() };
    // A buzz confirms the tap without looking down: a longer one for a goal.
    navigator.vibrate?.(type === "GOAL" ? [40, 40, 40] : 25);
    setQueue((q) => [...q, op]);
    return { ...op, voided: false };
  };

  const record = (type: Exclude<EventType, "ASSIST">) => {
    if (!selected) return;
    const event = add(type, selected.teamId, selected.playerId);
    setSelected(null);
    if (type === "GOAL") setAssistFor(event); // ask who assisted
  };

  const recordAssist = (teamId: string, playerId: string, goal: EventView) => {
    add("ASSIST", teamId, playerId, goal.clientId);
    setAssistFor(null);
  };

  const fine = (violation: Violation) => {
    if (!selected) return;
    const op: ScoringOp = {
      kind: "fine", clientId: newClientId(), playerId: selected.playerId, violationTypeId: violation.id,
      violation: violation.name, points: violation.points, occurredAt: new Date().toISOString(),
    };
    navigator.vibrate?.([80, 40, 80]);
    setQueue((q) => [...q, op]);
    setFining(false);
    setSelected(null);
  };

  const removeFine = (clientId: string) => setQueue((q) => [...q, { kind: "unfine", clientId }]);

  const undo = () => {
    const last = lastUndoable(events);
    if (!last) return;
    setQueue((q) => [...q, { kind: "void", clientId: last.clientId }]);
    setAssistFor(null);
  };

  const teamOf = (teamId: string) => teams.find((t) => t.id === teamId);
  const teamOfPlayer = (playerId: string) => teams.find((t) => t.players.some((p) => p.playerId === playerId));
  // Events and fines in one log, newest first.
  const log = [
    ...events.map((event) => ({ kind: "event" as const, at: event.occurredAt, event })),
    ...fines.map((f) => ({ kind: "fine" as const, at: f.occurredAt, fine: f })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" });
  // The last few players involved, newest first: one tap to pick the usual suspects again.
  const recent = [...events].reverse().filter((e) => !e.voided).map((e) => ({ teamId: e.teamId, playerId: e.playerId }))
    .filter((p, i, all) => all.findIndex((q) => q.playerId === p.playerId) === i).slice(0, 3);
  const totalGoals = Object.values(score).reduce<number>((sum, n) => sum + (n ?? 0), 0);

  return (
    <main className="scoring">
      <Link href={`/matches/${matchId}`} className="crumb">Match {matchNumber}</Link>

      {/* Keyed on the goal count, so a new goal re-mounts the score and it bumps. */}
      <div key={totalGoals} className={totalGoals > 0 ? "score-bump" : undefined}><Scoreboard teams={teams} score={score} /></div>

      <div className={`sync ${online ? "" : "offline"}${queue.length > 0 ? " waiting" : ""}`} role="status">
        {online ? "Online" : "Offline: events are saved on this phone"},{" "}
        {queue.length === 0 ? "all synced" : `${queue.length} waiting to sync`}
        {online && queue.length > 0 && (
          <button type="button" className="small ghost" onClick={() => void flush()}>Sync now</button>
        )}
      </div>

      {problems.length > 0 && (
        <div className="notice error" role="alert">
          {problems.map((message, i) => <div key={i}>{message}</div>)}
          <button type="button" className="link" onClick={() => setProblems([])}>Dismiss</button>
        </div>
      )}

      {assistFor && (
        <div className="card">
          <h2>Assist for {nameOf.get(assistFor.playerId)}’s goal?</h2>
          <div className="chips">
            {teamOf(assistFor.teamId)?.players
              .filter((p) => p.playerId !== assistFor.playerId)
              .map((p) => (
                <button key={p.playerId} type="button" onClick={() => recordAssist(assistFor.teamId, p.playerId, assistFor)}>
                  {p.displayName}
                </button>
              ))}
            <button type="button" className="ghost" onClick={() => setAssistFor(null)}>No assist</button>
          </div>
        </div>
      )}

      {recent.length > 0 && !assistFor && (
        <div className="recent-players">
          <span className="meta">Recent</span>
          <div className="chips">
            {recent.map((p) => (
              <button key={p.playerId} type="button" className={selected?.playerId === p.playerId ? "" : "ghost"} onClick={() => setSelected(p)}>
                {nameOf.get(p.playerId)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="teams">
        {teams.map((team) => (
          <div key={team.id} className="card team-col">
            <h2>{team.name}</h2>
            <div className="chips">
              {team.players.map((p) => (
                <button
                  key={p.playerId}
                  type="button"
                  className={selected?.playerId === p.playerId ? "" : "ghost"}
                  onClick={() => { setSelected({ teamId: team.id, playerId: p.playerId }); setFining(false); }}
                >
                  {p.displayName}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {selected && (
        <div className="card action-bar">
          <strong>{nameOf.get(selected.playerId)}</strong>
          <div className="chips">
            {!fining && ACTIONS.map((a) => (
              <button key={a.type} type="button" onClick={() => record(a.type)}>{a.label}</button>
            ))}
            {!fining && canFine && <button type="button" className="danger" onClick={() => setFining(true)}>Fine</button>}
            <button type="button" className="ghost" onClick={() => { setSelected(null); setFining(false); }}>Cancel</button>
          </div>
          {fining && (
            <div className="violation-picker">
              <span className="meta">Fine {nameOf.get(selected.playerId)} for</span>
              <div className="chips">
                {violations.map((v) => (
                  <button key={v.id} type="button" className="ghost" onClick={() => fine(v)}>
                    {v.name} <span className="loss">−{v.points}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="row-actions">
        <button type="button" className="ghost" onClick={undo} disabled={!lastUndoable(events)}>Undo last event</button>
      </div>

      <h2>Log</h2>
      <ul className="plain card">
        {log.length === 0 && <li className="muted">Nothing recorded yet.</li>}
        {log.map((item) =>
          item.kind === "event" ? (
            <li key={item.event.clientId} className={item.event.voided ? "voided" : ""}>
              <span className="row-main">
                <span className="row-title">{LABEL[item.event.type]}, {nameOf.get(item.event.playerId)}</span>
                <span className="meta">{teamOf(item.event.teamId)?.name}</span>
              </span>
              <span className="muted">{clock(item.at)}</span>
            </li>
          ) : (
            <li key={item.fine.clientId} className={`fine-row${item.fine.voided ? " voided" : ""}`}>
              <span className="row-main">
                <span className="row-title">Fine, {nameOf.get(item.fine.playerId) ?? "Player"} <span className="loss">−{item.fine.points}</span></span>
                <span className="meta">{item.fine.violation}{teamOfPlayer(item.fine.playerId) ? ` · ${teamOfPlayer(item.fine.playerId)?.name}` : ""}</span>
              </span>
              {canFine && !item.fine.voided ? (
                <button type="button" className="small ghost" onClick={() => removeFine(item.fine.clientId)}>Remove</button>
              ) : (
                <span className="muted">{clock(item.at)}</span>
              )}
            </li>
          ),
        )}
      </ul>
    </main>
  );
}
