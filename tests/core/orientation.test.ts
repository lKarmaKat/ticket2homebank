import { describe, expect, it } from "vitest";
import { isLandscape, pickBestOrientation, readabilityScore } from "../../src/core/orientation.js";
import { assessText } from "../../src/core/textQuality.js";

describe("isLandscape", () => {
  it("détecte un ticket couché", () => {
    expect(isLandscape(3597, 1061)).toBe(true);
    expect(isLandscape(1087, 3927)).toBe(false);
    expect(isLandscape(1000, 1000)).toBe(false);
    expect(isLandscape(10, 0)).toBe(false);
  });
});

describe("pickBestOrientation", () => {
  const good = "Auchan\nLe 28/11/2026 à 16:23\nCAFE 3,95\nPAIN 1,20\nTOTAL 5,15\n";
  const noise = "A re er A a re a a EEE\n— ~~ ## |||| \\\\ ^^^ ¤¤¤ ¦¦¦\n";

  it("choisit le texte avec montants et date", () => {
    const list = [assessText(noise), assessText(good), assessText(noise)];
    expect(pickBestOrientation(list)).toBe(1);
    expect(readabilityScore(list[1]!)).toBeGreaterThan(readabilityScore(list[0]!));
  });

  it("garde la première orientation en cas d'égalité", () => {
    expect(pickBestOrientation([assessText(noise), assessText(noise)])).toBe(0);
  });

  it("renvoie -1 sans candidat", () => {
    expect(pickBestOrientation([])).toBe(-1);
  });
});
