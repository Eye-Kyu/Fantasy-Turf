import { describe, expect, it } from "vitest";
import { BONUS_POINTS } from "@/lib/constants";
import { noRsvpDeductions } from "./no-rsvp";

const lock = new Date("2026-11-28T09:00:00Z");
const before = new Date("2026-11-01T00:00:00Z");
const player = (playerId: string, hasAccount = true, joinedAt = before) => ({ playerId, hasAccount, joinedAt });

describe("noRsvpDeductions", () => {
  it("charges everyone with an account who never answered, once RSVPs close", () => {
    const rsvps = new Map([["a", "GOING" as const], ["b", "NOT_GOING" as const], ["c", "GOING_LATE" as const], ["d", "NO_RESPONSE" as const]]);
    const charged = noRsvpDeductions([player("a"), player("b"), player("c"), player("d"), player("e")], rsvps, lock, true);
    expect([...charged.keys()].sort()).toEqual(["d", "e"]);
    expect(charged.get("d")).toBe(-BONUS_POINTS.NO_RSVP);
  });

  it("charges nobody while RSVPs are still open", () => {
    expect(noRsvpDeductions([player("a")], new Map(), lock, false).size).toBe(0);
  });

  it("skips players without an account and people who joined after the lock", () => {
    const late = new Date(lock.getTime() + 1);
    expect(noRsvpDeductions([player("x", false), player("y", true, late)], new Map(), lock, true).size).toBe(0);
  });
});
