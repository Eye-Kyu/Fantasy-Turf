"use client";

import { useEffect, useState } from "react";

/**
 * A points total that counts up to its value when it first appears, the scoreboard way.
 * The server-rendered number is the real one (no JavaScript, no flash of zero), and anyone
 * who asks for reduced motion just sees the number.
 */
export function CountUp({ value, ms = 700 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (value <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(value * eased));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, ms]);

  return <span className="figure" aria-label={String(value)}>{shown}</span>;
}
