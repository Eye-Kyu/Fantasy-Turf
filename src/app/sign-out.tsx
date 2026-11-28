"use client";

import { LogOut } from "lucide-react";

/**
 * Sign out, clearing what the scoring screen keeps on this phone first: the cached page and
 * the last roster snapshot for each match. A queue that still holds unsynced events is kept,
 * so signing out on a flaky connection never loses a goal; it syncs when someone scores again.
 */
function clearScoringCache() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("scoring-events:")) localStorage.removeItem(key);
      if (key.startsWith("scoring-queue:") && (localStorage.getItem(key) ?? "[]") === "[]") localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: nothing was stored either.
  }
  if ("caches" in window) void caches.delete("scoring-v1").catch(() => undefined);
}

export function SignOutButton({ action }: { action: (formData: FormData) => Promise<void> }) {
  return (
    <form action={action} onSubmit={clearScoringCache}>
      <button type="submit" className="link on-field" aria-label="Sign out">
        <LogOut aria-hidden="true" /><span>Sign out</span>
      </button>
    </form>
  );
}
