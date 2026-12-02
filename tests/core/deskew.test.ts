import { describe, expect, it } from "vitest";
import { estimateSkew } from "../../src/core/deskew.js";

/**
 * Image fictive de lignes de texte (tirets sombres) inclinées de `tiltDeg`
 * (positif : la ligne descend vers la droite).
 */
function makeLines(w: number, h: number, tiltDeg: number): Uint8Array {
  const px = new Uint8Array(w * h).fill(240);
  const t = Math.tan((tiltDeg * Math.PI) / 180);
  for (let line = 0; line < 14; line++) {
    const y0 = 30 + line * 18;
    for (let x = 30; x < w - 30; x++) {
      if (x % 7 >= 5) continue; // espaces entre « mots »
      const yc = Math.round(y0 + (x - w / 2) * t);
      for (let dy = 0; dy < 4; dy++) {
        const y = yc + dy;
        if (y >= 0 && y < h) px[y * w + x] = 20;
      }
    }
  }
  return px;
}

describe("estimateSkew", () => {
  it.each([2, -3, 4.5])("retrouve une inclinaison de %f° (rotation inverse)", (tilt) => {
    const r = estimateSkew(makeLines(400, 300, tilt), 400, 300);
    expect(r.reliable).toBe(true);
    expect(r.angleDeg).toBeCloseTo(-tilt, 0); // à 0,5° près
    expect(Math.abs(r.angleDeg + tilt)).toBeLessThanOrEqual(0.5);
  });

  it("renvoie ~0 pour un texte droit", () => {
    const r = estimateSkew(makeLines(400, 300, 0), 400, 300);
    expect(Math.abs(r.angleDeg)).toBeLessThanOrEqual(0.25);
  });

  it("ne se prononce pas sur une image sans texte", () => {
    const r = estimateSkew(new Uint8Array(400 * 300).fill(240), 400, 300);
    expect(r).toMatchObject({ reliable: false, angleDeg: 0 });
  });

  it("ne se prononce pas au-delà de la plage testée", () => {
    const r = estimateSkew(makeLines(400, 300, 12), 400, 300);
    expect(r.reliable && Math.abs(r.angleDeg + 12) < 1).toBe(false);
  });

  it("refuse des dimensions incohérentes", () => {
    expect(() => estimateSkew(new Uint8Array(10), 5, 5)).toThrow();
  });
});
