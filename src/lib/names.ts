/** Longest name that fits on a shirt plate without being cut off. */
export const SHIRT_NAME_MAX = 11;

/**
 * The name printed on a shirt on the pitch: the player's chosen short name, else the display
 * name when it fits, else its last word ("Machine Gun Kariuki" becomes "Kariuki"), as shirts do.
 */
export function shirtName(displayName: string, shortName?: string | null): string {
  const chosen = shortName?.trim();
  if (chosen) return chosen;
  const name = displayName.trim();
  if (name.length <= SHIRT_NAME_MAX) return name;
  return name.split(/\s+/).at(-1) ?? name;
}
