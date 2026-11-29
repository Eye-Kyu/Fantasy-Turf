"use client";

import { Check } from "lucide-react";
import { useOptimistic, useState } from "react";
import { PROP_TAGS, type PropTag } from "@/lib/domain";
import { PROP_LABEL } from "@/lib/social";
import { Avatar } from "../../components";
import { StayField } from "../../instant";

/**
 * Give props: pick a teammate, pick what they were, Give. Changeable until the window
 * closes; the button says "Given" while the screen matches what was saved.
 */
export function PropsPicker({ matchId, teammates, mine, action }: {
  matchId: string;
  teammates: readonly { playerId: string; name: string }[];
  mine: { playerId: string; tag: PropTag } | null;
  action: (formData: FormData) => Promise<void>;
}) {
  const [playerId, setPlayerId] = useState(mine?.playerId ?? teammates[0]?.playerId ?? "");
  const [tag, setTag] = useState<PropTag>(mine?.tag ?? "WALL");
  const [saved, save] = useOptimistic(mine, (_, next: { playerId: string; tag: PropTag }) => next);
  const isSaved = saved?.playerId === playerId && saved.tag === tag;

  return (
    <form
      className="props-picker"
      data-instant=""
      action={async (formData) => {
        save({ playerId, tag });
        await action(formData);
      }}
    >
      <StayField />
      <input type="hidden" name="matchId" value={matchId} />
      <input type="hidden" name="playerId" value={playerId} />
      <input type="hidden" name="tag" value={tag} />
      <div className="face-picker" role="radiogroup" aria-label="Teammate">
        {teammates.map((t) => (
          <button key={t.playerId} type="button" role="radio" aria-checked={playerId === t.playerId} className={`face-pick${playerId === t.playerId ? " mine" : ""}`} onClick={() => setPlayerId(t.playerId)}>
            <Avatar playerId={t.playerId} name={t.name} size="m" />
            <span className="face-pick-name">{t.name}</span>
          </button>
        ))}
      </div>
      <div className="prop-tags" role="radiogroup" aria-label="Props">
        {PROP_TAGS.map((t) => (
          <button key={t} type="button" role="radio" aria-checked={tag === t} className={`prop-tag${tag === t ? " mine" : ""}`} onClick={() => setTag(t)}>
            <span aria-hidden="true">{PROP_LABEL[t].emoji}</span>{PROP_LABEL[t].label}
          </button>
        ))}
      </div>
      <button type="submit" className={isSaved ? "ghost" : ""} disabled={isSaved || !playerId}>
        {isSaved ? <><Check aria-hidden="true" />Given</> : saved ? "Change props" : "Give props"}
      </button>
    </form>
  );
}
