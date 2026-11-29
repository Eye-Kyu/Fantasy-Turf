import { describe, expect, it } from "vitest";
import { initials, initialsAvatarSvg, shirtName } from "./names";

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

describe("initials", () => {
  it("takes the first and last word", () => {
    expect(initials("Tony Blair")).toBe("TB");
    expect(initials("Machine Gun Kariuki")).toBe("MK");
    expect(initials("gaucho")).toBe("G");
  });

  it("drops anything that is not a letter or digit, and copes with nothing", () => {
    expect(initials("<script> Ann")).toBe("SA");
    expect(initials("   ")).toBe("?");
    expect(initials("!!")).toBe("?");
  });
});

describe("initialsAvatarSvg", () => {
  it("is plain SVG with the initials and the same colour for the same name", () => {
    const svg = initialsAvatarSvg("Tony Blair");
    expect(svg).toContain(">TB</text>");
    expect(svg).not.toContain("<script");
    expect(initialsAvatarSvg("Tony Blair")).toBe(svg);
  });
});
