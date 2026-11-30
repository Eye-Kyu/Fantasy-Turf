import { describe, expect, it } from "vitest";
import { areRsvpsOpen, areTeamsLocked, homePhase, pickHomeGameweek, rsvpGateGameweek, teamsLockAt } from "./gameweek";

const kickoff = new Date("2026-11-21T16:00:00+03:00");

describe("teamsLockAt", () => {
  it("is 3 hours before kick-off", () => {
    expect(teamsLockAt(kickoff).toISOString()).toBe(
      new Date("2026-11-21T13:00:00+03:00").toISOString(),
    );
  });
});

describe("areTeamsLocked", () => {
  it("is open one second before the lock", () => {
    expect(areTeamsLocked(kickoff, new Date("2026-11-21T12:59:59+03:00"))).toBe(false);
  });

  it("is locked exactly at the lock moment", () => {
    expect(areTeamsLocked(kickoff, new Date("2026-11-21T13:00:00+03:00"))).toBe(true);
  });

  it("stays locked through and after kick-off", () => {
    expect(areTeamsLocked(kickoff, kickoff)).toBe(true);
    expect(areTeamsLocked(kickoff, new Date("2026-11-22T00:00:00+03:00"))).toBe(true);
  });
});

describe("areRsvpsOpen", () => {
  const kickoff = new Date("2026-11-28T13:00:00Z");

  it("is open until three hours before kick-off, then closed", () => {
    expect(areRsvpsOpen(kickoff, new Date("2026-11-28T09:59:59Z"))).toBe(true);
    expect(areRsvpsOpen(kickoff, new Date("2026-11-28T10:00:00Z"))).toBe(false);
  });
});

describe("homePhase", () => {
  const kickoffAt = new Date("2026-11-28T13:00:00Z"); // lock 10:00Z
  const at = (iso: string) => new Date(iso);
  it("runs rsvp, locked, live, after", () => {
    expect(homePhase({ kickoffAt, lockedAt: null }, at("2026-11-28T09:59:00Z"))).toBe("rsvp");
    expect(homePhase({ kickoffAt, lockedAt: null }, at("2026-11-28T10:00:00Z"))).toBe("locked");
    expect(homePhase({ kickoffAt, lockedAt: null }, at("2026-11-28T13:00:00Z"))).toBe("live");
    expect(homePhase({ kickoffAt, lockedAt: null }, at("2026-11-28T16:00:00Z"))).toBe("after");
  });
  it("ends live early once the gameweek is locked", () => {
    expect(homePhase({ kickoffAt, lockedAt: at("2026-11-28T14:30:00Z") }, at("2026-11-28T14:31:00Z"))).toBe("after");
  });
});

describe("pickHomeGameweek", () => {
  const gw = (n: number, iso: string) => ({ n, kickoffAt: new Date(iso) });
  const weeks = [gw(2, "2026-11-28T13:00:00Z"), gw(1, "2026-11-21T13:00:00Z"), gw(3, "2026-12-05T13:00:00Z")];
  it("keeps a gameweek that just kicked off, then moves to the next", () => {
    expect(pickHomeGameweek(weeks, new Date("2026-11-29T13:00:00Z"), 48)?.n).toBe(2);
    expect(pickHomeGameweek(weeks, new Date("2026-11-30T13:00:00Z"), 48)?.n).toBe(3);
    expect(pickHomeGameweek(weeks, new Date("2026-11-20T13:00:00Z"), 48)?.n).toBe(1);
  });
  it("is null with no gameweeks or none left", () => {
    expect(pickHomeGameweek([], new Date(), 48)).toBeNull();
    expect(pickHomeGameweek(weeks, new Date("2027-01-01T00:00:00Z"), 48)).toBeNull();
  });
});

describe("rsvpGateGameweek", () => {
  // Kick-off 16:00 Nairobi (13:00 UTC); RSVPs close at 13:00 Nairobi.
  const week = { id: "gw", kickoffAt: new Date("2026-11-28T13:00:00Z") };
  const at = (iso: string) => new Date(iso);

  it("blocks an unanswered player on match day before RSVPs close", () => {
    expect(rsvpGateGameweek([week], () => false, at("2026-11-28T05:00:00Z"))).toBe(week);
  });

  it("starts at midnight Nairobi, not UTC", () => {
    expect(rsvpGateGameweek([week], () => false, at("2026-11-27T20:59:00Z"))).toBeNull();
    expect(rsvpGateGameweek([week], () => false, at("2026-11-27T21:00:00Z"))).toBe(week);
  });

  it("lifts once answered, and once RSVPs close", () => {
    expect(rsvpGateGameweek([week], () => true, at("2026-11-28T05:00:00Z"))).toBeNull();
    expect(rsvpGateGameweek([week], () => false, at("2026-11-28T10:00:00Z"))).toBeNull();
  });
});
