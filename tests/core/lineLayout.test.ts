import { describe, expect, it } from "vitest";
import { groupIntoLines, type TextBlock } from "../../src/core/lineLayout.js";

const block = (text: string, left: number, top: number, w = 100, h = 20): TextBlock => ({
  text,
  box: [
    [left, top],
    [left + w, top],
    [left + w, top + h],
    [left, top + h],
  ],
});

describe("groupIntoLines", () => {
  it("rejoint un libellé et son prix, même rendus dans le désordre", () => {
    const blocks = [
      block("1,49", 300, 100),
      block("SAC NOIR BRETELLES", 10, 52),
      block("0,10", 300, 50),
      block("BUD BIERE", 10, 102),
    ];
    expect(groupIntoLines(blocks)).toEqual(["SAC NOIR BRETELLES 0,10", "BUD BIERE 1,49"]);
  });

  it("met « Total » avant son montant (même ligne, trié de gauche à droite)", () => {
    expect(groupIntoLines([block("11,59", 300, 400), block("Total", 10, 402)])).toEqual(["Total 11,59"]);
  });

  it("tolère un léger décalage vertical, sépare deux lignes distinctes", () => {
    const lines = groupIntoLines([block("A", 0, 100), block("B", 200, 108), block("C", 0, 160)]);
    expect(lines).toEqual(["A B", "C"]);
  });

  it("compense une photo inclinée : le prix à droite est plus haut que son libellé", () => {
    // texte penché (dy/dx = -0,1) : le bord supérieur de chaque boîte monte vers la droite
    const tilted = (text: string, left: number, top: number, w = 100): TextBlock => ({
      text,
      box: [
        [left, top],
        [left + w, top - 0.1 * w],
        [left + w, top - 0.1 * w + 20],
        [left, top + 20],
      ],
    });
    const lines = groupIntoLines([
      tilted("ARTICLE A", 0, 100),
      tilted("1,00", 400, 100 - 0.1 * 400),
      tilted("ARTICLE B", 0, 140),
      tilted("2,00", 400, 140 - 0.1 * 400),
      tilted("ARTICLE C", 0, 180),
      tilted("3,00", 400, 180 - 0.1 * 400),
    ]);
    expect(lines).toEqual(["ARTICLE A 1,00", "ARTICLE B 2,00", "ARTICLE C 3,00"]);
  });

  it("sans position, garde les blocs tels quels à la suite", () => {
    expect(groupIntoLines([{ text: "x" }, block("y", 0, 0)])).toEqual(["y", "x"]);
    expect(groupIntoLines([])).toEqual([]);
  });
});
