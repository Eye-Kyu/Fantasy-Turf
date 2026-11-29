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

/**
 * One or two initials for a stand-in avatar: the first letter of the first and last word
 * ("Tony Blair" becomes "TB", "Gaucho" becomes "G"). Only letters and digits are kept, so the
 * result is always safe to drop into an SVG.
 */
export function initials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]!.slice(0, 1);
  const last = words.length > 1 ? words.at(-1)!.slice(0, 1) : "";
  return (first + last).toUpperCase();
}

/** Hues for stand-in avatars, picked by name so a player keeps the same colour everywhere. */
const AVATAR_HUES = [56, 92, 128, 162, 232, 305, 25] as const;

/**
 * A stand-in avatar for someone without a picture: their initials on a colour picked from
 * their name. Plain SVG markup with no script; the text is from `initials`, letters only.
 */
export function initialsAvatarSvg(displayName: string): string {
  let hash = 0;
  for (const char of displayName) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  const hue = AVATAR_HUES[hash % AVATAR_HUES.length];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" fill="oklch(40% 0.08 ${hue})"/>` +
    `<text x="32" y="33" dominant-baseline="middle" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="26" fill="oklch(97% 0.01 90)">${initials(displayName)}</text>` +
    `</svg>`
  );
}
