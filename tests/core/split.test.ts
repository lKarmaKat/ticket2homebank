import { describe, expect, it } from "vitest";
import { lineAmount, splitOperation, type TicketLine } from "../../src/core/split.js";

const lines: TicketLine[] = [
  { label: "CROQ CHAT SAUM 2KG", category: "Alimentation chat", amountCents: 1299 },
  { label: "LITIERE 10L", category: "Litière", amountCents: 799 },
  { label: "PAIN", category: "Alimentation", amountCents: 135 },
  { label: "POULET", category: "Alimentation", amountCents: 567 },
  { label: "VIN ROUGE", category: "Alcool", amountCents: 650 },
];
const total = 1299 + 799 + 135 + 567 + 650; // 3450

describe("splitOperation", () => {
  it("regroupe par catégorie, signe négatif, somme exacte", () => {
    const r = splitOperation(-total, total, lines);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.parts).toEqual([
      { category: "Alimentation chat", amountCents: -1299 },
      { category: "Litière", amountCents: -799 },
      { category: "Alimentation", amountCents: -702 },
      { category: "Alcool", amountCents: -650 },
    ]);
    expect(r.parts.reduce((s, p) => s + p.amountCents, 0)).toBe(-total);
  });

  it("refuse si le ticket diffère de l'opération (remise fidélité)", () => {
    const r = splitOperation(-(total - 100), total, lines);
    expect(r).toMatchObject({ ok: false, reason: "ticket-total-mismatch" });
  });

  it("refuse si les lignes ne totalisent pas le ticket (ligne mal lue)", () => {
    const r = splitOperation(-total, total + 1, lines);
    expect(r).toMatchObject({ ok: false, reason: "lines-total-mismatch" });
  });

  it("refuse sans lignes", () => {
    expect(splitOperation(-100, 100, [])).toMatchObject({ ok: false, reason: "no-lines" });
  });

  it("gère un remboursement (opération positive)", () => {
    const r = splitOperation(total, total, lines);
    expect(r.ok && r.parts.every((p) => p.amountCents > 0)).toBe(true);
  });
});

describe("lineAmount", () => {
  it("arrondit au centime, demi vers le haut", () => {
    expect(lineAmount(1000, 1250)).toBe(1250); // 10,00 €/kg × 1,250 kg
    expect(lineAmount(199, 500)).toBe(100); // 99,5 -> 100
    expect(lineAmount(333, 3000)).toBe(999);
    expect(lineAmount(101, 500)).toBe(51); // 50,5 -> 51
  });

  it("quantité entière", () => {
    expect(lineAmount(250, 2000)).toBe(500);
  });
});
