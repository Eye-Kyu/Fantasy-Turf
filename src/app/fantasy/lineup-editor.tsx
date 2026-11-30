"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { Armchair, ArrowLeftRight, Check, Info, Zap } from "lucide-react";
import type { Kit } from "@/lib/domain";
import { playerGameweekHref } from "@/lib/links";
import { shirtName } from "@/lib/names";
import { Shirt, formation } from "../components";

export interface LineupPlayer {
  id: string;
  displayName: string;
  shortName: string | null;
  price: number;
}

/**
 * Runs a state change inside a view transition where the browser has them, so swapped
 * shirts glide to their new places; elsewhere (and with reduced motion, see the CSS)
 * the change simply happens.
 */
function withTransition(change: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (typeof doc.startViewTransition === "function") doc.startViewTransition(() => flushSync(change));
  else change();
}

/**
 * The pitch as a lineup editor: tap one player, then another, and they swap places
 * (starter for sub, or two subs to reorder the bench). Tap C to choose the captain.
 * Posts the same fields as before (slot_<id>, captainId), so the server is unchanged.
 */
export function LineupEditor({ action, gameweekId, starters: initialStarters, bench: initialBench, captainId: initialCaptain, captainTimes, benchBoost, freeHit, kit, last }: {
  action: (formData: FormData) => Promise<void>;
  gameweekId: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  captainId: string | undefined;
  captainTimes: "double" | "triple";
  benchBoost: boolean;
  freeHit: boolean;
  /** The squad's kit, worn on the pitch. */
  kit?: Kit;
  /** The last gameweek's matchday points by player id, shown on each plate. */
  last?: { gameweekId: string; gameweekNumber: number; points: Record<string, number> };
}) {
  const [starters, setStarters] = useState(initialStarters);
  const [bench, setBench] = useState(initialBench);
  const [captainId, setCaptainId] = useState(initialCaptain ?? initialStarters[0]?.id);
  const [selected, setSelected] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const dirty =
    captainId !== initialCaptain ||
    starters.map((p) => p.id).join() !== initialStarters.map((p) => p.id).join() ||
    bench.map((p) => p.id).join() !== initialBench.map((p) => p.id).join();

  const byId = new Map([...starters, ...bench].map((p) => [p.id, p]));

  function tap(id: string) {
    if (selected === null) {
      setSelected(id);
      setAnnounce(`${byId.get(id)?.displayName} picked. Tap another player to swap.`);
      return;
    }
    if (selected === id) {
      setSelected(null);
      setAnnounce("");
      return;
    }
    const a = selected;
    const b = id;
    withTransition(() => {
      const place = (list: LineupPlayer[]) => list.map((p) => (p.id === a ? byId.get(b)! : p.id === b ? byId.get(a)! : p));
      const nextStarters = place(starters);
      setStarters(nextStarters);
      setBench(place(bench));
      // The armband stays on the pitch: a captain who goes to the bench hands it on.
      if (captainId && !nextStarters.some((p) => p.id === captainId)) setCaptainId(nextStarters.find((p) => p.id === a || p.id === b)?.id);
      setSelected(null);
    });
    setAnnounce(`Swapped ${byId.get(a)?.displayName} and ${byId.get(b)?.displayName}.`);
  }

  const card = (player: LineupPlayer, slot: string, onBench: boolean) => {
    const isSelected = selected === player.id;
    return (
      <div key={player.id} className={`shirt-card${onBench ? " bench-card" : ""}${isSelected ? " picked" : ""}`} style={{ viewTransitionName: `p-${player.id}` }}>
        <input type="hidden" name={`slot_${player.id}`} value={slot} />
        <button
          type="button"
          className="shirt-tap"
          aria-pressed={isSelected}
          aria-label={`${player.displayName}, ${onBench ? slot.replace("bench", "sub ") : "starter"}. ${isSelected ? "Picked: tap another player to swap." : "Tap to move."}`}
          onClick={() => tap(player.id)}
        >
          <Shirt kit={kit} />
        </button>
        {!onBench && (
          <label className="cap-toggle">
            <input type="radio" name="captainId" value={player.id} checked={captainId === player.id} onChange={() => setCaptainId(player.id)} aria-label={`Captain ${player.displayName}`} />
            <span aria-hidden="true">C</span>
          </label>
        )}
        <span className="plate" title={player.displayName}>
          <span className="plate-name">{shirtName(player.displayName, player.shortName)}</span>
          <span className="plate-meta plate-points" title={last ? `Gameweek ${last.gameweekNumber} matchday points` : undefined}>
            {onBench ? `Sub ${slot.replace("bench", "")} · ` : ""}{last ? `${last.points[player.id] ?? 0} pts` : "–"}
          </span>
        </span>
        {last && (
          <Link href={playerGameweekHref(player.id, last.gameweekId)} scroll={false} className="plate-info" aria-label={`${player.displayName}: Gameweek ${last.gameweekNumber} points`}>
            <Info aria-hidden="true" />
          </Link>
        )}
      </div>
    );
  };

  return (
    <form action={action} className="stack lineup-editor" aria-labelledby="lineup-head">
      <div className="section-head">
        <h2 id="lineup-head">{freeHit ? <Zap aria-hidden="true" /> : null}{freeHit ? "Free Hit lineup" : "Lineup"}</h2>
        <span className="meta"><ArrowLeftRight aria-hidden="true" /> Tap two players to swap them. C is your captain (scores {captainTimes}).</span>
      </div>
      <input type="hidden" name="gameweekId" value={gameweekId} />
      <div className="pitch" aria-label="Pitch: tap players to swap them">
        <span className="pitch-lines" aria-hidden="true" />
        {formation(starters).map((row, i) => (
          <div key={i} className="pitch-row">{row.map((p) => card(p, "starter", false))}</div>
        ))}
      </div>
      {bench.length > 0 && (
        <div className="bench">
          <h3><Armchair aria-hidden="true" />Bench{benchBoost ? " (boosted: they all score)" : ", in order of who comes on first"}</h3>
          <div className="pitch-row">{bench.map((p, i) => card(p, `bench${i + 1}`, true))}</div>
        </div>
      )}
      <p className="visually-hidden">
        Starting: {starters.map((p) => `${p.displayName}${p.id === captainId ? " (captain)" : ""}`).join(", ")}.
        {bench.length > 0 && ` Bench, in order: ${bench.map((p) => p.displayName).join(", ")}.`}
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">{announce}</p>
      <div className="lineup-save">
        <button type="submit" disabled={!dirty}><Check aria-hidden="true" />{dirty ? "Save lineup" : "Lineup saved"}</button>
        {dirty && <span className="status soon">Unsaved changes</span>}
      </div>
    </form>
  );
}
