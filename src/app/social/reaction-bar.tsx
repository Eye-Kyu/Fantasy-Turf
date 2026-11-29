"use client";

import { useOptimistic } from "react";
import type { Reaction, SocialTargetType } from "@/lib/domain";
import { REACTION_EMOJI } from "@/lib/social";
import { StayField } from "../instant";

interface ReactionCount {
  reaction: Reaction;
  count: number;
  mine: boolean;
}

/**
 * A row of reactions for one social target: tap to add yours, tap again to take it away.
 * The tap shows at once (optimistic); the server's answer replaces it when the page comes
 * back. Without script the buttons are plain forms and work the same, a little slower.
 */
export function ReactionBar({ targetType, targetId, back, reactions, action, compact = false }: {
  targetType: SocialTargetType;
  targetId: string;
  back: string;
  reactions: ReactionCount[];
  action: (formData: FormData) => Promise<void>;
  /** Smaller buttons, for feed cards. */
  compact?: boolean;
}) {
  const [shown, toggle] = useOptimistic(reactions, (state, reaction: Reaction) =>
    state.map((r) => (r.reaction === reaction ? { ...r, mine: !r.mine, count: r.count + (r.mine ? -1 : 1) } : r)),
  );

  return (
    <div className={`reactions${compact ? " compact" : ""}`} role="group" aria-label="Reactions">
      {shown.map(({ reaction, count, mine }) => (
        <form
          key={reaction}
          data-instant=""
          action={async (formData) => {
            toggle(reaction);
            await action(formData);
          }}
        >
          <input type="hidden" name="targetType" value={targetType} />
          <input type="hidden" name="targetId" value={targetId} />
          <input type="hidden" name="reaction" value={reaction} />
          <input type="hidden" name="back" value={back} />
          <StayField />
          <button type="submit" className={`reaction${mine ? " mine" : ""}`} aria-pressed={mine} aria-label={`${REACTION_EMOJI[reaction].label}, ${count}`}>
            <span aria-hidden="true">{REACTION_EMOJI[reaction].emoji}</span>
            {count > 0 && <span className="reaction-count">{count}</span>}
          </button>
        </form>
      ))}
    </div>
  );
}
