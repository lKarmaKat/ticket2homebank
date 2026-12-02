import { assertCents, sumCents, type Cents } from "./money.js";

export interface TicketLine {
  label: string;
  /** Catégorie déjà décidée (jamais devinée ici). */
  category: string;
  /** Montant de la ligne, en centimes, positif pour un achat. */
  amountCents: Cents;
}

export interface SplitPart {
  category: string;
  /** Même signe que l'opération (négatif pour une dépense). */
  amountCents: Cents;
}

export type SplitResult =
  | { ok: true; parts: SplitPart[] }
  | { ok: false; reason: SplitRefusal; detail: string };

export type SplitRefusal =
  | "no-lines"
  | "lines-total-mismatch"
  | "ticket-total-mismatch";

/**
 * Calcule la ventilation d'une opération à partir des lignes d'un ticket.
 *
 * Règle : la somme des parts doit être exactement égale au montant de
 * l'opération. Au moindre écart (remise fidélité, paiement mixte, arrondi,
 * ligne mal lue), on refuse et l'appelant doit demander à l'utilisateur.
 *
 * @param operationCents montant de l'opération, signé (négatif = dépense)
 * @param ticketTotalCents total TTC lu sur le ticket, positif
 */
export function splitOperation(
  operationCents: Cents,
  ticketTotalCents: Cents,
  lines: readonly TicketLine[],
): SplitResult {
  assertCents(operationCents);
  assertCents(ticketTotalCents);
  if (lines.length === 0) {
    return { ok: false, reason: "no-lines", detail: "Aucune ligne d'article." };
  }

  const linesTotal = sumCents(lines.map((l) => l.amountCents));
  if (linesTotal !== ticketTotalCents) {
    return {
      ok: false,
      reason: "lines-total-mismatch",
      detail: `Somme des lignes (${linesTotal}) différente du total du ticket (${ticketTotalCents}).`,
    };
  }
  if (Math.abs(operationCents) !== ticketTotalCents) {
    return {
      ok: false,
      reason: "ticket-total-mismatch",
      detail: `Total du ticket (${ticketTotalCents}) différent du montant de l'opération (${Math.abs(operationCents)}).`,
    };
  }

  const sign = operationCents < 0 ? -1 : 1;
  const byCategory = new Map<string, Cents>();
  for (const line of lines) {
    byCategory.set(line.category, (byCategory.get(line.category) ?? 0) + line.amountCents);
  }
  const parts: SplitPart[] = [...byCategory].map(([category, cents]) => ({
    category,
    amountCents: sign * cents || 0,
  }));

  if (sumCents(parts.map((p) => p.amountCents)) !== operationCents) {
    // Ne devrait jamais arriver ; garde-fou contre une régression.
    throw new Error("Invariant violé : somme des parts ≠ montant de l'opération.");
  }
  return { ok: true, parts };
}

/**
 * Montant d'une ligne = prix unitaire × quantité, arrondi au centime
 * (demi vers le haut). La quantité est exprimée en milli-unités pour éviter
 * les flottants (1,250 kg = 1250).
 */
export function lineAmount(unitPriceCents: Cents, quantityMilli: number): Cents {
  assertCents(unitPriceCents);
  assertCents(quantityMilli);
  const product = unitPriceCents * quantityMilli;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(product) + 500) / 1000) || 0;
}
