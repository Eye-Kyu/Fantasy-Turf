/** Light or dark: set on <html> as data-theme (see src/app/tokens.css). Shared by client and server. */
export type Theme = "light" | "dark";

/** The cookie that remembers someone's choice, read by the layout so pages arrive in it. */
export const THEME_COOKIE = "theme";

/** A cookie value as a theme, or undefined for none (follow the device). */
export function parseTheme(value: string | undefined): Theme | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}
