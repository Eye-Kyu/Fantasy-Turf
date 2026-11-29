import type { PropTag } from "@/lib/domain";
import { PROP_LABEL } from "@/lib/social";

/** The props a player has collected from teammates, as badges with counts. */
export function PropBadges({ props }: { props: readonly { tag: PropTag; count: number }[] }) {
  if (props.length === 0) return null;
  return (
    <ul className="prop-badges" aria-label="Props from teammates">
      {props.map((p) => (
        <li key={p.tag}>
          <span className="prop-badge"><span aria-hidden="true">{PROP_LABEL[p.tag].emoji}</span>{PROP_LABEL[p.tag].label} ×{p.count}</span>
        </li>
      ))}
    </ul>
  );
}
