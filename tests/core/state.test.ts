import { describe, expect, it } from "vitest";
import { emptyState, isProcessed, markProcessed, parseState } from "../../src/core/state.js";

describe("state", () => {
  it("marque un ticket sans modifier l'état d'origine", () => {
    const s0 = emptyState();
    const s1 = markProcessed(s0, "abc", { file: "a.jpg", status: "done", at: "2026-03-12T10:00:00Z" });
    expect(isProcessed(s0, "abc")).toBe(false);
    expect(isProcessed(s1, "abc")).toBe(true);
    expect(isProcessed(s1, "autre")).toBe(false);
  });

  it("ne confond pas un hash avec une propriété d'objet", () => {
    expect(isProcessed(emptyState(), "constructor")).toBe(false);
    expect(isProcessed(emptyState(), "__proto__")).toBe(false);
  });

  it("garde les raisons d'un ticket à traiter à la main", () => {
    const s = markProcessed(emptyState(), "h", { file: "x.jpg", status: "manual", reasons: ["texte vide"], at: "t" });
    expect(s.tickets["h"]?.reasons).toEqual(["texte vide"]);
  });

  it("relit ce qu'il a écrit", () => {
    const s = markProcessed(emptyState(), "h", { file: "x.jpg", status: "done", at: "t" });
    expect(parseState(JSON.stringify(s))).toEqual(s);
  });

  it("refuse un fichier d'état invalide", () => {
    expect(() => parseState("{}")).toThrow();
    expect(() => parseState('{"version":2,"tickets":{}}')).toThrow();
    expect(() => parseState("null")).toThrow();
    expect(() => parseState("pas du json")).toThrow();
  });
});
