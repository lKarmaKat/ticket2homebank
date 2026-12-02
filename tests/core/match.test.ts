import { describe, expect, it } from "vitest";
import { matchOperation, type Operation, type TicketHeader } from "../../src/core/match.js";

const op = (key: number, date: string, amountCents: number, payeeKey: number | null = 1): Operation => ({
  key,
  date,
  amountCents,
  accountKey: 1,
  payeeKey,
  locked: false,
});

const ticket: TicketHeader = { date: "2026-03-10", totalCents: 3450, payeeKey: 1 };
const opts = { toleranceDays: 3 };

describe("matchOperation", () => {
  it("une candidate", () => {
    const r = matchOperation(ticket, [op(1, "2026-03-11", -3450), op(2, "2026-03-10", -999)], opts);
    expect(r).toMatchObject({ status: "one", candidate: { key: 1 } });
  });

  it("zéro candidate : mauvais montant", () => {
    expect(matchOperation(ticket, [op(1, "2026-03-10", -3451)], opts)).toEqual({ status: "none" });
  });

  it("zéro candidate : hors tolérance de date", () => {
    expect(matchOperation(ticket, [op(1, "2026-03-14", -3450)], opts)).toEqual({ status: "none" });
  });

  it("fenêtre asymétrique : l'opération n'est jamais antérieure au ticket", () => {
    const asym = { toleranceDays: 3, daysBefore: 0 };
    expect(matchOperation(ticket, [op(1, "2026-03-09", -3450)], asym)).toEqual({ status: "none" });
    expect(matchOperation(ticket, [op(1, "2026-03-10", -3450)], asym)).toMatchObject({ status: "one" });
    expect(matchOperation(ticket, [op(1, "2026-03-13", -3450)], asym)).toMatchObject({ status: "one" });
    expect(matchOperation(ticket, [op(1, "2026-03-14", -3450)], asym)).toEqual({ status: "none" });
  });

  it("sans daysBefore, la fenêtre reste symétrique", () => {
    expect(matchOperation(ticket, [op(1, "2026-03-07", -3450)], opts)).toMatchObject({ status: "one" });
    expect(matchOperation(ticket, [op(1, "2026-03-06", -3450)], opts)).toEqual({ status: "none" });
  });

  it("zéro candidate : autre tiers", () => {
    expect(matchOperation(ticket, [op(1, "2026-03-10", -3450, 2)], opts)).toEqual({ status: "none" });
  });

  it("une dépense ne correspond pas à un montant positif", () => {
    expect(matchOperation(ticket, [op(1, "2026-03-10", 3450)], opts)).toEqual({ status: "none" });
  });

  it("plusieurs candidates, triées par proximité de date", () => {
    const r = matchOperation(
      ticket,
      [op(1, "2026-03-13", -3450), op(2, "2026-03-10", -3450), op(3, "2026-03-08", -3450)],
      opts,
    );
    expect(r.status).toBe("many");
    if (r.status === "many") expect(r.candidates.map((c) => c.key)).toEqual([2, 3, 1]);
  });

  it("tiers inconnu du ticket : ne filtre pas sur le tiers", () => {
    const r = matchOperation({ ...ticket, payeeKey: null }, [op(1, "2026-03-10", -3450, 7)], opts);
    expect(r.status).toBe("one");
  });

  it("tolérance aux bornes, y compris à cheval sur deux mois", () => {
    const t = { ...ticket, date: "2026-02-27" };
    expect(matchOperation(t, [op(1, "2026-03-02", -3450)], opts).status).toBe("one"); // +3 j
    expect(matchOperation(t, [op(1, "2026-03-03", -3450)], opts).status).toBe("none"); // +4 j
  });
});
