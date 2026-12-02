import { describe, expect, it } from "vitest";
import { diffDays, isoToJulian, julianToIso } from "../../src/core/dates.js";

describe("jours juliens GLib", () => {
  it("1 = 0001-01-01", () => {
    expect(isoToJulian("0001-01-01")).toBe(1);
    expect(julianToIso(1)).toBe("0001-01-01");
  });

  it("2000-01-01 = 730120", () => {
    expect(isoToJulian("2000-01-01")).toBe(730120);
  });

  it("aller-retour, y compris années bissextiles", () => {
    for (const iso of ["2024-02-29", "2023-12-31", "2026-12-02", "1999-01-01"]) {
      expect(julianToIso(isoToJulian(iso))).toBe(iso);
    }
  });

  it("refuse les dates invalides", () => {
    expect(() => isoToJulian("2023-02-29")).toThrow();
    expect(() => isoToJulian("02/12/2026")).toThrow();
    expect(() => julianToIso(0)).toThrow();
  });
});

describe("diffDays", () => {
  it("est signé", () => {
    expect(diffDays("2026-01-01", "2026-01-04")).toBe(3);
    expect(diffDays("2026-01-04", "2026-01-01")).toBe(-3);
    expect(diffDays("2025-12-31", "2026-01-01")).toBe(1);
  });
});
