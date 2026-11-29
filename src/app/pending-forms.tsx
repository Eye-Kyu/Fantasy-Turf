"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/**
 * Every form in the app posts to a server action and then redirects. While that happens,
 * the button that was pressed shows a spinner and the form ignores further presses, so a
 * slow connection never turns one tap into two RSVPs or two bets. Cleared when the next
 * page arrives (or after a while, in case the request failed and nothing navigated).
 */
export function PendingForms() {
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement;
      // Instant forms (reactions) show their result before the server answers; a second tap
      // is a real second toggle, not a double submit.
      if (form.dataset.instant !== undefined) return;
      if (form.dataset.pending === "true") {
        event.preventDefault();
        return;
      }
      form.dataset.pending = "true";
      const button = event.submitter as HTMLButtonElement | null;
      if (button) button.dataset.pending = "true";
      form.setAttribute("aria-busy", "true");
      window.setTimeout(() => clear(form), 15_000);
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  // A new page (or the same page with a new notice) means the action finished.
  useEffect(() => {
    document.querySelectorAll<HTMLFormElement>("form[data-pending]").forEach(clear);
  }, [pathname, search]);

  return null;
}

function clear(form: HTMLFormElement) {
  delete form.dataset.pending;
  form.removeAttribute("aria-busy");
  form.querySelectorAll<HTMLElement>("[data-pending]").forEach((el) => delete el.dataset.pending);
}
