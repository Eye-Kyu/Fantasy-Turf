import { describe, expect, it } from "vitest";
import { predictionPoints, predictionsOpen } from "./predictions";

describe("predictionPoints", () => {
  it("gives 3 for the exact score, 1 for the right result, 0 otherwise", () => {
    expect(predictionPoints({ side1: 3, side2: 2 }, { side1: 3, side2: 2 })).toBe(3);
    expect(predictionPoints({ side1: 4, side2: 1 }, { side1: 3, side2: 2 })).toBe(1);
    expect(predictionPoints({ side1: 1, side2: 1 }, { side1: 2, side2: 2 })).toBe(1);
    expect(predictionPoints({ side1: 0, side2: 0 }, { side1: 0, side2: 0 })).toBe(3);
    expect(predictionPoints({ side1: 1, side2: 2 }, { side1: 3, side2: 2 })).toBe(0);
    expect(predictionPoints({ side1: 2, side2: 2 }, { side1: 3, side2: 2 })).toBe(0);
  });
});

describe("predictionsOpen", () => {
  const kickoff = new Date("2026-11-28T13:00:00Z");
  it("closes at kick-off", () => {
    expect(predictionsOpen(kickoff, new Date("2026-11-28T12:59:59Z"))).toBe(true);
    expect(predictionsOpen(kickoff, kickoff)).toBe(false);
  });
});
