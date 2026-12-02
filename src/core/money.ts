/**
 * Montants en centimes entiers. Aucun flottant ne circule dans le code métier :
 * la conversion texte <-> centimes se fait ici, par manipulation de chaînes.
 */

export type Cents = number;

/** Convertit un texte ("12,34", "12.34", "-5", "1 234,50 €") en centimes. */
export function parseCents(input: string): Cents {
  const cleaned = input.replace(/[\s €]/g, "");
  const m = /^([+-]?)(\d*)(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!m || (m[2] === "" && m[3] === undefined)) {
    throw new Error(`Montant illisible : "${input}"`);
  }
  const sign = m[1] === "-" ? -1 : 1;
  const euros = Number(m[2] || "0");
  const cents = Number((m[3] ?? "").padEnd(2, "0") || "0");
  const total = euros * 100 + cents;
  if (!Number.isSafeInteger(total)) {
    throw new Error(`Montant hors limites : "${input}"`);
  }
  return sign * total || 0; // évite -0
}

/** Convertit des centimes en texte décimal avec point ("-12.30"), format du .xhb. */
export function formatCents(cents: Cents): string {
  assertCents(cents);
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const euros = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}${euros}.${rest}`;
}

export function assertCents(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Montant invalide (entier attendu) : ${value}`);
  }
}

export function sumCents(values: readonly Cents[]): Cents {
  return values.reduce((acc, v) => {
    assertCents(v);
    return acc + v;
  }, 0);
}
