"use client";

import { Check, Minus, Plus } from "lucide-react";
import { useOptimistic, useState } from "react";
import { PREDICTION } from "@/lib/constants";
import { StayField } from "../../instant";

/**
 * Predict one match: tap + and − for each side, then Save. Shows "Saved" once the
 * prediction on the server matches what is on screen.
 */
export function ScorePicker({ matchId, names, saved, back, action }: {
  matchId: string;
  names: [string, string];
  saved: { side1: number; side2: number } | null;
  back: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const [goals, setGoals] = useState<[number, number]>([saved?.side1 ?? 0, saved?.side2 ?? 0]);
  const [stored, store] = useOptimistic(saved, (_, next: { side1: number; side2: number }) => next);
  const isSaved = stored !== null && stored.side1 === goals[0] && stored.side2 === goals[1];
  const bump = (side: 0 | 1, by: number) =>
    setGoals((g) => {
      const next: [number, number] = [...g];
      next[side] = Math.max(0, Math.min(PREDICTION.MAX_GOALS, next[side] + by));
      return next;
    });

  return (
    <form
      className="score-picker"
      data-instant=""
      action={async (formData) => {
        store({ side1: goals[0], side2: goals[1] });
        await action(formData);
      }}
    >
      <StayField />
      <input type="hidden" name="matchId" value={matchId} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="side1" value={goals[0]} />
      <input type="hidden" name="side2" value={goals[1]} />
      {([0, 1] as const).map((side) => (
        <div key={side} className={`score-side kit-${side + 1}`}>
          <span className="score-team">{names[side]}</span>
          <span className="stepper" role="group" aria-label={`${names[side]} goals`}>
            <button type="button" className="small ghost" onClick={() => bump(side, -1)} aria-label={`One fewer for ${names[side]}`} disabled={goals[side] === 0}>
              <Minus aria-hidden="true" />
            </button>
            <output aria-live="polite">{goals[side]}</output>
            <button type="button" className="small ghost" onClick={() => bump(side, 1)} aria-label={`One more for ${names[side]}`}>
              <Plus aria-hidden="true" />
            </button>
          </span>
        </div>
      ))}
      <button type="submit" className={`small${isSaved ? " ghost" : ""}`} disabled={isSaved}>
        {isSaved ? <><Check aria-hidden="true" />Saved</> : "Save"}
      </button>
    </form>
  );
}
