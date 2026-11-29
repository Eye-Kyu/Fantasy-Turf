import { describe, expect, it } from "vitest";
import { formatAgo, formatCountdown, formatKickoff, parseNairobiDateTime, toNairobiInput } from "./time";

describe("Nairobi time", () => {
  it("reads a form time as UTC+3", () => {
    expect(parseNairobiDateTime("2026-11-28T16:00")?.toISOString()).toBe("2026-11-28T13:00:00.000Z");
  });

  it("rejects malformed or impossible times", () => {
    for (const bad of ["", "2026-11-28", "2026-11-28 16:00", "2026-13-40T99:00"]) {
      expect(parseNairobiDateTime(bad)).toBeNull();
    }
  });

  it("shows a stored moment in Nairobi time", () => {
    expect(formatKickoff(new Date("2026-11-28T13:00:00Z"))).toBe("Sat 28 Nov, 16:00");
  });
});

describe("toNairobiInput and formatCountdown", () => {
  it("writes a moment as Nairobi wall-clock time for a datetime-local field", () => {
    expect(toNairobiInput(new Date("2026-11-28T15:00:00Z"))).toBe("2026-11-28T18:00");
    expect(toNairobiInput(new Date("2026-11-28T22:30:00Z"))).toBe("2026-11-29T01:30");
  });

  it("counts down in days, hours or minutes, and stops at zero", () => {
    const now = new Date("2026-11-28T10:00:00Z");
    expect(formatCountdown(new Date("2026-11-28T12:14:30Z"), now)).toBe("2h 14m");
    expect(formatCountdown(new Date("2026-11-28T10:35:00Z"), now)).toBe("35m");
    expect(formatCountdown(new Date("2026-12-01T14:00:00Z"), now)).toBe("3d 4h");
    expect(formatCountdown(new Date("2026-11-28T09:59:00Z"), now)).toBeNull();
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-11-28T13:00:00Z");
  const before = (ms: number) => new Date(now.getTime() - ms);
  it("counts minutes, hours and days, then gives the date", () => {
    expect(formatAgo(before(30_000), now)).toBe("just now");
    expect(formatAgo(before(5 * 60_000), now)).toBe("5m ago");
    expect(formatAgo(before(3 * 3600_000), now)).toBe("3h ago");
    expect(formatAgo(before(2 * 86_400_000), now)).toBe("2d ago");
    expect(formatAgo(before(10 * 86_400_000), now)).toBe("18 Nov");
  });
  it("reads a moment in the future as just now", () => {
    expect(formatAgo(new Date(now.getTime() + 60_000), now)).toBe("just now");
  });
});
