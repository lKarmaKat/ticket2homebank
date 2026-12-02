import { describe, expect, it } from "vitest";
import { formatCents, parseCents, sumCents } from "../../src/core/money.js";

describe("parseCents", () => {
  it.each([
    ["12,34", 1234],
    ["12.34", 1234],
    ["-5", -500],
    ["0,5", 50],
    ["1 234,50 €", 123450],
    [",99", 99],
    ["-0,00", 0],
  ])("%s -> %i", (input, expected) => {
    expect(parseCents(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234", "12,3,4", "-"])("refuse %j", (input) => {
    expect(() => parseCents(input)).toThrow();
  });

  it("n'a pas d'erreur de flottant", () => {
    expect(parseCents("0.29")).toBe(29);
    expect(parseCents("1.15")).toBe(115);
  });
});

describe("formatCents", () => {
  it.each([
    [1234, "12.34"],
    [-1230, "-12.30"],
    [5, "0.05"],
    [0, "0.00"],
    [-5, "-0.05"],
  ])("%i -> %s", (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });

  it("refuse un non-entier", () => {
    expect(() => formatCents(1.5)).toThrow();
  });

  it("fait l'aller-retour", () => {
    for (const c of [0, 1, 99, 100, 123456, -987]) {
      expect(parseCents(formatCents(c))).toBe(c);
    }
  });
});

describe("sumCents", () => {
  it("somme exacte", () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(sumCents(Array(10).fill(10))).toBe(100);
  });
});
