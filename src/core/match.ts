import { diffDays } from "./dates.js";
import type { Cents } from "./money.js";

export interface Operation {
  key: number;
  /** Date ISO "YYYY-MM-DD". */
  date: string;
  /** Signé : négatif = dépense. */
  amountCents: Cents;
  accountKey: number;
  payeeKey: number | null;
  /** Déjà ventilée ou rapprochée : ne pas toucher sans confirmation. */
  locked: boolean;
}

export interface TicketHeader {
  date: string;
  /** Total TTC, positif. */
  totalCents: Cents;
  /** Tiers identifié, ou null s'il ne l'est pas encore. */
  payeeKey: number | null;
}

export interface MatchOptions {
  /** Jours acceptés entre la date du ticket et une opération plus TARDIVE (la banque débite après). */
  toleranceDays: number;
  /**
   * Jours acceptés pour une opération datée AVANT le ticket. Par défaut égal à
   * `toleranceDays` (fenêtre symétrique) ; 0 = l'opération n'est jamais antérieure au ticket.
   */
  daysBefore?: number;
}

export type MatchResult =
  | { status: "one"; candidate: Operation }
  | { status: "none" }
  | { status: "many"; candidates: Operation[] };

/**
 * Cherche l'opération correspondant à un ticket : même montant (dépense),
 * date à moins de `toleranceDays` jours, même tiers si celui-ci est connu.
 * Zéro ou plusieurs candidates : l'appelant doit demander à l'utilisateur.
 * Les candidates sont triées de la plus proche en date à la plus éloignée.
 */
export function matchOperation(
  ticket: TicketHeader,
  operations: readonly Operation[],
  options: MatchOptions,
): MatchResult {
  const before = options.daysBefore ?? options.toleranceDays;
  const candidates = operations
    .filter((op) => op.amountCents === -ticket.totalCents)
    .filter((op) => {
      const delta = diffDays(ticket.date, op.date); // > 0 : opération après le ticket
      return delta >= -before && delta <= options.toleranceDays;
    })
    .filter((op) => ticket.payeeKey === null || op.payeeKey === ticket.payeeKey)
    .sort(
      (a, b) =>
        Math.abs(diffDays(ticket.date, a.date)) - Math.abs(diffDays(ticket.date, b.date)) ||
        a.key - b.key,
    );

  if (candidates.length === 0) return { status: "none" };
  if (candidates.length === 1) return { status: "one", candidate: candidates[0]! };
  return { status: "many", candidates };
}
