import { describe, expect, it } from "vitest";
import { fillGaps, findPaperBox, longestRun, outerSpan, otsuThreshold, padBox, scaleBox } from "../../src/core/paperBox.js";

/** Image fictive : fond `bg`, rectangle de papier `paper`, avec du « texte » sombre dans le papier. */
function makeImage(w: number, h: number, bg: number, paper: number, rect: [number, number, number, number], text = true) {
  const px = new Uint8Array(w * h).fill(bg);
  const [x0, y0, x1, y1] = rect;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const isText = text && y % 6 < 2 && x % 4 < 3 && x > x0 + 4 && x < x1 - 4;
      px[y * w + x] = isText ? 20 : paper;
    }
  }
  return px;
}

describe("otsuThreshold", () => {
  it("sépare deux groupes", () => {
    const px = [...Array(100).fill(50), ...Array(100).fill(200)];
    const t = otsuThreshold(px);
    expect(t).toBeGreaterThanOrEqual(50);
    expect(t).toBeLessThan(200);
  });
});

describe("longestRun", () => {
  it("trouve la plus longue suite", () => {
    expect(longestRun([true, false, true, true, true, false, true])).toEqual([2, 5]);
    expect(longestRun([false, false])).toBeNull();
    expect(longestRun([true, true])).toEqual([0, 2]);
  });
});

describe("fillGaps", () => {
  it("comble les petits trous seulement", () => {
    expect(fillGaps([true, false, true, false, false, false, true], 2)).toEqual([
      true, true, true, false, false, false, true,
    ]);
  });
});

describe("outerSpan", () => {
  it("renvoie le premier et le dernier true", () => {
    expect(outerSpan([false, true, false, true, false])).toEqual([1, 4]);
    expect(outerSpan([false, false])).toBeNull();
  });
});

describe("findPaperBox : mode edgeScan (rognage serré)", () => {
  const tight = {
    minBrightFraction: 0.5,
    minContrast: 40,
    minAreaFraction: 0.5,
    maxAreaFraction: 0.995,
    blurRadius: 1,
    edgeScan: true,
  };

  it("colle au papier malgré un bord flou (régression : 10-23 % de pixels clairs)", () => {
    const w = 300;
    const h = 400;
    const px = new Uint8Array(w * h).fill(100);
    for (let y = 0; y < h; y++) {
      for (let x = 22; x < 288; x++) px[y * w + x] = 245;
      for (let x = 8; x < 22; x++) if ((x + y) % 7 === 0) px[y * w + x] = 245; // bord flou, ~14 % de pixels clairs
    }
    const box = findPaperBox(px, w, h, tight)!;
    expect(box.left).toBeGreaterThanOrEqual(21);
    expect(box.left).toBeLessThanOrEqual(23);
    expect(box.left + box.width).toBeGreaterThanOrEqual(287);
    expect(box.left + box.width).toBeLessThanOrEqual(289);
  });

  it("une bande de texte dense au milieu ne coupe pas le papier", () => {
    const w = 400;
    const h = 300;
    const px = new Uint8Array(w * h).fill(90);
    for (let y = 0; y < h; y++) {
      for (let x = 100; x < 300; x++) px[y * w + x] = x >= 150 && x < 230 && y % 4 < 3 && x % 3 < 2 ? 15 : 240;
    }
    const box = findPaperBox(px, w, h, tight)!;
    expect(box.left).toBeLessThanOrEqual(101);
    expect(box.left + box.width).toBeGreaterThanOrEqual(299);
  });
});

describe("findPaperBox : texte dense", () => {
  it("ne coupe pas les colonnes de texte serré (régression)", () => {
    // Fond sombre ; papier 100..300 ; bande de texte très dense au milieu du papier.
    const w = 400;
    const h = 300;
    const px = new Uint8Array(w * h).fill(90);
    for (let y = 0; y < h; y++) {
      for (let x = 100; x < 300; x++) {
        const dense = x >= 150 && x < 230 && y % 4 < 3 && x % 5 < 2;
        px[y * w + x] = dense ? 15 : 240;
      }
    }
    const box = findPaperBox(px, w, h)!;
    expect(box).not.toBeNull();
    expect(box.left).toBeLessThanOrEqual(104);
    expect(box.left + box.width).toBeGreaterThanOrEqual(296);
  });
});

describe("findPaperBox", () => {
  it("trouve un ticket plus clair que le fond", () => {
    const px = makeImage(200, 300, 110, 235, [50, 0, 150, 300]);
    const box = findPaperBox(px, 200, 300);
    expect(box).not.toBeNull();
    expect(box!.left).toBeGreaterThanOrEqual(48);
    expect(box!.left).toBeLessThanOrEqual(52);
    expect(box!.left + box!.width).toBeGreaterThanOrEqual(148);
    expect(box!.left + box!.width).toBeLessThanOrEqual(152);
  });

  it("trouve aussi les bords haut et bas si le ticket ne remplit pas la hauteur", () => {
    const px = makeImage(200, 300, 110, 235, [40, 60, 160, 240], false);
    const box = findPaperBox(px, 200, 300)!;
    expect(box.top).toBe(60);
    expect(box.top + box.height).toBe(240);
  });

  it("ne rogne pas une image uniforme ou à faible contraste", () => {
    expect(findPaperBox(new Uint8Array(100 * 100).fill(200), 100, 100)).toBeNull();
    const lowContrast = makeImage(100, 100, 190, 215, [20, 0, 80, 100], false);
    expect(findPaperBox(lowContrast, 100, 100)).toBeNull();
  });

  it("ne rogne pas si le papier occupe déjà presque tout", () => {
    const px = makeImage(200, 300, 110, 235, [2, 2, 198, 298], false);
    expect(findPaperBox(px, 200, 300)).toBeNull();
  });

  it("ne rogne pas si la zone trouvée est minuscule", () => {
    const px = makeImage(200, 300, 110, 235, [90, 140, 110, 160], false);
    expect(findPaperBox(px, 200, 300)).toBeNull();
  });

  it("refuse des dimensions incohérentes", () => {
    expect(() => findPaperBox(new Uint8Array(10), 5, 5)).toThrow();
  });
});

describe("padBox / scaleBox", () => {
  it("ajoute une marge sans sortir de l'image", () => {
    const b = padBox({ left: 5, top: 0, width: 90, height: 100 }, 100, 100, 0.1);
    expect(b).toEqual({ left: 0, top: 0, width: 100, height: 100 });
  });

  it("remet à l'échelle sans sortir de l'image", () => {
    const b = scaleBox({ left: 10, top: 20, width: 30, height: 40 }, 4, 4, 100, 200);
    expect(b).toEqual({ left: 40, top: 80, width: 60, height: 120 });
  });
});
