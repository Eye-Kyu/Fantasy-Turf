"use client";

import { useState } from "react";
import { Check, Palette } from "lucide-react";
import { KIT_COLOURS, SQUAD_NAME } from "@/lib/constants";
import { KIT_PATTERNS, type Kit, type KitPattern } from "@/lib/domain";
import { Shirt } from "../components";

const PATTERN_LABEL: Record<KitPattern, string> = { PLAIN: "Plain", STRIPES: "Stripes", HOOPS: "Hoops", HALVES: "Halves", SASH: "Sash" };

/** Colour names for screen readers (the palette is fixed in KIT_COLOURS). */
const COLOUR_NAME: Record<(typeof KIT_COLOURS)[number], string> = {
  "#f7f7f2": "White", "#111111": "Black", "#c8102e": "Red", "#ff6b00": "Orange", "#ffd200": "Yellow", "#1e5bc6": "Royal blue",
  "#6cabdd": "Sky blue", "#5b2a86": "Purple", "#a7194b": "Maroon", "#00a3a3": "Teal", "#123b2c": "Dark green", "#8a8d91": "Grey",
};

/**
 * The squad's name and kit, folded away under the squad heading. The shirt previews the
 * choice as it is made; nothing is saved until "Save".
 */
export function KitEditor({ action, seasonId, name, kit: initial }: {
  action: (formData: FormData) => Promise<void>;
  seasonId: string;
  name: string;
  kit: Kit;
}) {
  const [kit, setKit] = useState(initial);
  const colours = (field: "primary" | "secondary", legend: string) => (
    <fieldset>
      <legend>{legend}</legend>
      <div className="kit-options">
        {KIT_COLOURS.map((c) => (
          <label key={c} title={COLOUR_NAME[c]}>
            <input type="radio" name={field} value={c} checked={kit[field] === c} onChange={() => setKit({ ...kit, [field]: c })} aria-label={COLOUR_NAME[c]} />
            <span className="kit-dot" style={{ background: c }} />
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <details className="card">
      <summary className="squad-name">
        <Shirt kit={kit} />
        <span className="row-main">
          <span className="row-title">{name}</span>
          <span className="meta"><Palette aria-hidden="true" /> Change name and kit</span>
        </span>
      </summary>
      <form action={action} className="kit-form">
        <input type="hidden" name="seasonId" value={seasonId} />
        <label>Squad name
          <input name="name" defaultValue={name} required minLength={SQUAD_NAME.MIN} maxLength={SQUAD_NAME.MAX} />
        </label>
        <fieldset>
          <legend>Pattern</legend>
          <div className="kit-options">
            {KIT_PATTERNS.map((p) => (
              <label key={p}>
                <input type="radio" name="pattern" value={p} checked={kit.pattern === p} onChange={() => setKit({ ...kit, pattern: p })} />
                <span className="kit-pattern-opt"><Shirt kit={{ ...kit, pattern: p }} />{PATTERN_LABEL[p]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {colours("primary", "Main colour")}
        {colours("secondary", "Second colour")}
        <button type="submit"><Check aria-hidden="true" />Save name and kit</button>
      </form>
    </details>
  );
}
