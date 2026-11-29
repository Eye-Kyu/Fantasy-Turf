"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

/** The phone browser bar's colour in each theme (the masthead's). */
const BAR_COLOUR: Record<Theme, string> = { light: "#ffffff", dark: "#03160e" };
/** How long the fallback cross-fade runs (matches --dur-long). */
const FADE_MS = 450;

const current = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

function apply(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", BAR_COLOUR[theme]));
}

/**
 * Light or dark. The new theme sweeps over the page as a circle growing from the button
 * (a view transition), or cross-fades where the browser can't do that; with reduced
 * motion it simply switches. The choice is kept in a cookie for every page after.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => setTheme(current()), []);

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const next: Theme = current() === "light" ? "dark" : "light";
    const root = document.documentElement;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const switchOver = () => {
      apply(next);
      setTheme(next);
    };

    if (still) return switchOver();
    if ("startViewTransition" in document) {
      // The circle starts at the button and grows to cover the farthest corner.
      const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
      const x = left + width / 2;
      const y = top + height / 2;
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.style.setProperty("--theme-x", `${x}px`);
      root.style.setProperty("--theme-y", `${y}px`);
      root.style.setProperty("--theme-r", `${r}px`);
      document.startViewTransition(switchOver);
      return;
    }
    root.classList.add("theme-fade");
    switchOver();
    window.setTimeout(() => root.classList.remove("theme-fade"), FADE_MS);
  }

  const light = theme === "light";
  return (
    <button
      type="button"
      className="account-link theme-toggle"
      onClick={toggle}
      aria-label={light ? "Switch to dark theme" : "Switch to light theme"}
      title={light ? "Dark theme" : "Light theme"}
    >
      {light ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
    </button>
  );
}
