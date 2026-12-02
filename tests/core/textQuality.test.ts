import { describe, expect, it } from "vitest";
import { assessText } from "../../src/core/textQuality.js";

const GOOD = `SUPERMARCHE EXEMPLE
12/03/2026 18:42
CROQ CHAT SAUM 2KG      12,99
PAIN                     1,35
TOTAL TTC               14,34`;

describe("assessText", () => {
  it("accepte un ticket lisible", () => {
    const r = assessText(GOOD);
    expect(r.usable).toBe(true);
    expect(r.reasons).toEqual([]);
    expect(r.metrics.amountCount).toBe(3);
    expect(r.metrics.hasDate).toBe(true);
  });

  it("refuse un texte vide ou blanc", () => {
    expect(assessText("")).toMatchObject({ usable: false, reasons: ["texte vide"] });
    expect(assessText("  \n\t ").usable).toBe(false);
  });

  it("refuse un texte trop court", () => {
    const r = assessText("TOTAL 1,00");
    expect(r.usable).toBe(false);
    expect(r.reasons.join()).toContain("trop court");
  });

  it("refuse un texte plein de caractères parasites", () => {
    const noise = "§¤¦¬~^|\\{}©®™§¤¦¬~^|\\{}©®™ 12,00 §¤¦¬~^|\\{}©®™§¤¦¬~^|";
    const r = assessText(noise);
    expect(r.usable).toBe(false);
    expect(r.reasons.join()).toContain("illisibles");
  });

  it("refuse un texte sans aucun montant", () => {
    const r = assessText("Un long texte parfaitement lisible mais qui ne contient aucun prix du tout.");
    expect(r.usable).toBe(false);
    expect(r.reasons).toContain("aucun montant reconnu");
  });

  it("accepte les accents et le symbole euro", () => {
    expect(assessText("Café crème à emporter, règlement carte bancaire : 3,50 € merci de votre visite").usable).toBe(true);
  });

  it("cumule les raisons", () => {
    expect(assessText("§§§").reasons.length).toBeGreaterThan(1);
  });
});
