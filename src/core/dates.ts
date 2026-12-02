/**
 * Dates du .xhb : jours juliens GLib (1 = 0001-01-01).
 * Représentation interne : chaîne ISO "YYYY-MM-DD", sans heure ni fuseau.
 */

/** Jour GLib du 1970-01-01 (à valider sur une opération réelle du fichier). */
const GLIB_DAY_OF_UNIX_EPOCH = 719163;
const MS_PER_DAY = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isoToJulian(iso: string): number {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Date ISO invalide : "${iso}"`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Date.UTC() traite les années 0-99 comme 1900-1999 : on passe par setUTCFullYear.
  const back = new Date(0);
  back.setUTCFullYear(y, mo - 1, d);
  const ms = back.getTime();
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`Date inexistante : "${iso}"`);
  }
  return Math.round(ms / MS_PER_DAY) + GLIB_DAY_OF_UNIX_EPOCH;
}

export function julianToIso(julian: number): string {
  if (!Number.isInteger(julian) || julian < 1) {
    throw new Error(`Jour julien invalide : ${julian}`);
  }
  const date = new Date((julian - GLIB_DAY_OF_UNIX_EPOCH) * MS_PER_DAY);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Écart en jours (b - a), signé. */
export function diffDays(a: string, b: string): number {
  return isoToJulian(b) - isoToJulian(a);
}
