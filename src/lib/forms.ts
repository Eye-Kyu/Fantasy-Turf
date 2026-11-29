/**
 * The hidden field an instant form sends (see src/app/instant.tsx): on success the action
 * refreshes the page in place instead of redirecting, because the form already shows its
 * result. Errors still redirect, so the message appears. Shared by client and server.
 */
export const STAY_FIELD = "_stay";

/** Whether the form asked to stay on the page (an instant form). */
export function wantsStay(formData: FormData): boolean {
  return formData.get(STAY_FIELD) === "1";
}
