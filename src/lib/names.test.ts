import { describe, expect, it } from "vitest";
import { shirtName } from "./names";

describe("shirtName", () => {
  it("prefers the player's own short name", () => {
    expect(shirtName("Machine Gun Kariuki", "MGK")).toBe("MGK");
  });

  it("keeps a name that fits and takes the last word of one that does not", () => {
    expect(shirtName("Gaucho")).toBe("Gaucho");
    expect(shirtName("Tony Blair")).toBe("Tony Blair");
    expect(shirtName("Machine Gun Kariuki")).toBe("Kariuki");
    expect(shirtName("Dennis Patrick Munene", "  ")).toBe("Munene");
  });
});
