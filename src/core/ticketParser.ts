/**
 * Parsing du texte d'un ticket de caisse (issu de l'OCR ou d'un PDF).
 * Fonctions pures. Montants en centimes entiers.
 *
 * Le parseur est tolérant au bruit de l'OCR, mais il ne devine pas : ce qu'il
 * ne comprend pas va dans `unparsedLines`, et `check` compare la somme des
 * lignes au total du ticket pour que l'appelant puisse refuser de ventiler.
 */
import { isoToJulian } from "./dates.js";
import { parseCents, sumCents, type Cents } from "./money.js";

export type ItemKind = "article" | "discount";

export interface TicketItem {
  kind: ItemKind;
  label: string;
  /** Positif pour un achat, négatif pour une remise. */
  amountCents: Cents;
  quantity: number | null;
  unitCents: Cents | null;
  /** Code de rayon ou de TVA imprimé devant la ligne, s'il y en a un. */
  code: string | null;
  raw: string;
}

export interface ParsedTicket {
  storeName: string | null;
  /** Date ISO "YYYY-MM-DD". */
  date: string | null;
  /** Total TTC, positif. */
  totalCents: Cents | null;
  items: TicketItem[];
  /** Lignes de la zone d'articles que le parseur n'a pas comprises. */
  unparsedLines: string[];
  warnings: string[];
  check: {
    itemsSumCents: Cents;
    /** true si la somme des lignes égale le total ; null si le total est inconnu. */
    consistent: boolean | null;
  };
}

// Montant "13,19", "13, 19", "0.75" ; jamais suivi d'un % (taux de remise) ni d'un chiffre.
// Un tiret final (ou ">—" produit par l'OCR) marque un montant négatif.
const AMOUNT_RE = /(\d{1,6})\s?[.,]\s?(\d{2})(?!\d)(?!\s?%)(?<neg>\s?>?\s?[-–—‐‑]+)?/g;
// Jusqu'à deux petits mots parasites (OCR) avant le code de rayon.
const ARTICLE_RE =
  /^\W*(?:\S{1,3}\s+){0,2}?(?<code>[0O][1-9]|\d{2})\s?[*+]?\s*(?<label>\p{L}.*)$/u;
// Ligne avec un montant mais sans code de rayon lisible (code abîmé par l'OCR).
const LOOSE_ARTICLE_RE = /^\W*(?:\S{1,3}\s+){0,2}?(?<label>\p{L}{3}.*)$/u;
const QUANTITY_LINE_RE =
  /^\W*(?<qty>\d{1,3})\s+(?<unit>\d{1,5}\s?[.,]\s?\d{2})\s+(?<total>\d{1,6}\s?[.,]\s?\d{2})\W*$/;
const DISCOUNT_RE = /^\W*(?:\S{1,3}\s+){0,2}?(?<label>remise\b.*)$/iu;
// Tolère les confusions d'OCR (« lotal », « T0tal »).
const TOTAL_RE = /\b[tlI1][o0][tlI1][a4]l\b(?!\s*(?:tva|ht))/i;
/** Dernières lignes de l'en-tête d'un ticket (après elles commencent les articles). */
const HEADER_END_RE = /h[oô0]te\s*\(?sse\)?|\bcaisse\b|\bticket\b|accueilli/i;
/** Ligne qui ne contient qu'un montant (libellé non lu). */
const PRICE_ONLY_RE = /^\W*\d{1,6}\s?[.,]\s?\d{2}\W*$/;
const DATE_RE = /\b(?<d>\d{1,2})[/.\-](?<m>\d{1,2})[/.\-](?<y>\d{4}|\d{2})\b/g;

interface AmountMatch {
  cents: Cents;
  negative: boolean;
  index: number;
}

function findAmounts(text: string): AmountMatch[] {
  const out: AmountMatch[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    out.push({
      cents: parseCents(`${m[1]},${m[2]}`),
      negative: m.groups?.["neg"] !== undefined,
      index: m.index ?? 0,
    });
  }
  return out;
}

/** Retire le bruit autour d'un libellé : espaces multiples, ponctuation de début/fin. */
function cleanLabel(label: string): string {
  return label
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}%.)]+$/u, "")
    .trim();
}

function isHeaderLine(line: string): boolean {
  return (
    HEADER_END_RE.test(line) ||
    new RegExp(DATE_RE.source).test(line) ||
    new RegExp(TEXT_DATE_RE.source, "iu").test(line)
  );
}

export function parseTicket(text: string): ParsedTicket {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  const warnings: string[] = [];

  const date = findDate(lines, warnings);
  // « TOTAL A PAYER » prime sur les sous-totaux (« Total Alimentaire »...).
  const payIdx = lines.findIndex((l) => /total\s+[aà]\s+payer/i.test(l) && findAmounts(l).length > 0);
  const totalIdx = payIdx >= 0 ? payIdx : lines.findIndex((l) => TOTAL_RE.test(l) && findAmounts(l).length > 0);
  const totalLines = lines.filter((l) => TOTAL_RE.test(l) && findAmounts(l).length > 0);
  let totalCents: Cents | null = null;
  if (totalIdx >= 0) {
    const amounts = findAmounts(lines[totalIdx]!);
    totalCents = amounts[amounts.length - 1]!.cents;
    if (totalLines.length > 1) {
      warnings.push(`Plusieurs lignes TOTAL (${totalLines.length}) : la première est retenue (paiement mixte ?).`);
    }
  } else {
    warnings.push("Aucun total reconnu sur le ticket.");
  }

  // Zone d'articles : de la première ligne à code + montant jusqu'au total.
  const end = totalIdx >= 0 ? totalIdx : lines.length;
  // Un article sans prix sur sa ligne compte aussi si la ligne suivante est « quantité / unitaire / total ».
  let start = lines.findIndex(
    (l, i) =>
      i < end &&
      ARTICLE_RE.test(l) &&
      (findAmounts(l).length > 0 || (i + 1 < end && QUANTITY_LINE_RE.test(lines[i + 1]!))),
  );
  if (start < 0) start = end;
  // Aucun code de rayon lu : on remonte depuis le total jusqu'à l'en-tête (caisse, ticket, date...).
  if (start === end) {
    while (start > 0 && !isHeaderLine(lines[start - 1]!)) start--;
  }
  // Remonte sur les lignes à montant collées au début de la zone (code de rayon abîmé sur la première).
  while (start > 0 && findAmounts(lines[start - 1]!).length > 0 && LOOSE_ARTICLE_RE.test(lines[start - 1]!)) start--;
  // Le nom du magasin se cherche dans l'en-tête seulement, jamais parmi les articles.
  const storeName = findStoreName(lines.slice(0, start));

  const items: TicketItem[] = [];
  const unparsedLines: string[] = [];
  /** Article lu sans montant (prix sur la ligne suivante, « quantité / unitaire / total »). */
  let pending: TicketItem | null = null;

  for (let i = start; i < end; i++) {
    const line = lines[i]!;

    const q = QUANTITY_LINE_RE.exec(line);
    if (q?.groups) {
      const qty = Number(q.groups["qty"]);
      const unit = parseCents(q.groups["unit"]!);
      const total = parseCents(q.groups["total"]!);
      const target = pending ?? items[items.length - 1] ?? null;
      if (target && target.kind === "article") {
        target.quantity = qty;
        target.unitCents = unit;
        target.amountCents = total;
        if (unit * qty !== total) {
          warnings.push(`Quantité × prix unitaire ≠ total pour « ${target.label} » (${qty} × ${unit} ≠ ${total}).`);
        }
        if (pending && !items.includes(pending)) items.push(pending);
        pending = null;
      } else {
        unparsedLines.push(line);
      }
      continue;
    }

    const amounts = findAmounts(line);
    const d = DISCOUNT_RE.exec(line);
    if (d?.groups && amounts.length > 0) {
      const last = amounts[amounts.length - 1]!;
      items.push({
        kind: "discount",
        label: cleanLabel(d.groups["label"]!.slice(0, Math.max(0, last.index - (line.length - d.groups["label"]!.length)))),
        amountCents: -Math.abs(last.cents), // une remise est toujours négative, même si l'OCR perd le tiret
        quantity: null,
        unitCents: null,
        code: null,
        raw: line,
      });
      continue;
    }

    const a = ARTICLE_RE.exec(line);
    if (a?.groups) {
      const labelPart = a.groups["label"]!;
      const last = amounts[amounts.length - 1];
      if (last) {
        const cut = Math.max(0, last.index - (line.length - labelPart.length));
        const item: TicketItem = {
          kind: "article",
          label: cleanLabel(labelPart.slice(0, cut)),
          amountCents: last.negative ? -last.cents : last.cents,
          quantity: null,
          unitCents: null,
          code: a.groups["code"]!.replace(/^O/, "0"),
          raw: line,
        };
        if (item.label.length >= 2) {
          if (pending) unparsedLines.push(pending.raw);
          pending = null;
          items.push(item);
          continue;
        }
      } else if (cleanLabel(labelPart).length >= 3) {
        // Article sans prix : le prix arrive peut-être sur la ligne suivante.
        if (pending) unparsedLines.push(pending.raw);
        pending = {
          kind: "article",
          label: cleanLabel(labelPart),
          amountCents: 0,
          quantity: null,
          unitCents: null,
          code: a.groups["code"]!.replace(/^O/, "0"),
          raw: line,
        };
        continue;
      }
    }
    // Code de rayon illisible : on garde la ligne si elle a un libellé et un montant.
    const loose = LOOSE_ARTICLE_RE.exec(line);
    const lastAmount = amounts[amounts.length - 1];
    if (loose?.groups && lastAmount) {
      const labelPart = loose.groups["label"]!;
      const cut = Math.max(0, lastAmount.index - (line.length - labelPart.length));
      const label = cleanLabel(labelPart.slice(0, cut));
      if ((label.match(/\p{L}/gu) ?? []).length >= 3) {
        if (pending) unparsedLines.push(pending.raw);
        pending = null;
        items.push({
          kind: "article",
          label,
          amountCents: lastAmount.negative ? -lastAmount.cents : lastAmount.cents,
          quantity: null,
          unitCents: null,
          code: null,
          raw: line,
        });
        continue;
      }
    }
    unparsedLines.push(line);
  }
  if (pending) unparsedLines.push(pending.raw);

  // Prix lus sans leur libellé : on ne les retient que s'ils font exactement le compte.
  if (totalCents !== null) {
    const orphans = unparsedLines.filter((l) => PRICE_ONLY_RE.test(l));
    if (orphans.length > 0 && sumCents(items.map((it) => it.amountCents)) !== totalCents) {
      const orphanCents = orphans.map((l) => findAmounts(l)[0]!.cents);
      if (sumCents(items.map((it) => it.amountCents)) + sumCents(orphanCents) === totalCents) {
        orphans.forEach((raw, k) => {
          items.push({ kind: "article", label: "(libellé illisible)", amountCents: orphanCents[k]!, quantity: null, unitCents: null, code: null, raw });
          unparsedLines.splice(unparsedLines.indexOf(raw), 1);
        });
        warnings.push(`${orphans.length} prix lu(s) sans libellé, retenus car la somme tombe juste.`);
      }
    }
  }

  const itemsSumCents = sumCents(items.map((it) => it.amountCents));
  const consistent = totalCents === null ? null : itemsSumCents === totalCents;
  if (consistent === false) {
    warnings.push(`Somme des lignes (${itemsSumCents}) ≠ total du ticket (${totalCents}).`);
  }
  if (unparsedLines.length > 0) warnings.push(`${unparsedLines.length} ligne(s) non comprise(s) dans la zone d'articles.`);

  return { storeName, date, totalCents, items, unparsedLines, warnings, check: { itemsSumCents, consistent } };
}

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6,
  juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12,
};
// « 28 novembre 2026 » (accents facultatifs, majuscules acceptées).
// Le « o » est parfois lu « 0 » par l'OCR (« n0vembre »).
const TEXT_DATE_RE = /\b(?<d>\d{1,2})(?:er)?\s+(?<mon>[\p{L}0]{3,9})\.?\s*(?<y>\d{4})(?!\d)/giu;

function monthNumber(word: string): number | null {
  const w = word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/0/g, "o");
  return MONTHS[w] ?? null;
}

function findDate(lines: readonly string[], warnings: string[]): string | null {
  const found: string[] = [];
  for (const line of lines) {
    for (const m of line.matchAll(TEXT_DATE_RE)) {
      const month = monthNumber(m.groups!["mon"]!);
      if (month === null) continue;
      const year = Number(m.groups!["y"]);
      const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${m.groups!["d"]!.padStart(2, "0")}`;
      try {
        isoToJulian(iso);
        if (year >= 2000 && year <= 2100) found.push(iso);
      } catch {
        // jour inexistant : on ignore
      }
    }
    for (const m of line.matchAll(DATE_RE)) {
      const g = m.groups!;
      const year = g["y"]!.length === 2 ? 2000 + Number(g["y"]) : Number(g["y"]);
      const iso = `${String(year).padStart(4, "0")}-${g["m"]!.padStart(2, "0")}-${g["d"]!.padStart(2, "0")}`;
      try {
        isoToJulian(iso); // refuse les dates inexistantes (31/02...)
        if (year >= 2000 && year <= 2100) found.push(iso);
      } catch {
        // pas une vraie date : on ignore
      }
    }
  }
  const distinct = [...new Set(found)];
  if (distinct.length > 1) warnings.push(`Plusieurs dates trouvées (${distinct.join(", ")}) : la première est retenue.`);
  return distinct[0] ?? null;
}

/** Première ligne de l'en-tête qui ressemble à un nom (au moins 3 lettres), sans le bruit aux extrémités. */
function findStoreName(lines: readonly string[]): string | null {
  for (const line of lines.slice(0, 6)) {
    const tokens = line.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
    while (tokens.length > 0 && tokens[0]!.length <= 2) tokens.shift();
    while (tokens.length > 0 && tokens[tokens.length - 1]!.length <= 2) tokens.pop();
    const name = tokens.join(" ");
    if ((name.match(/\p{L}/gu) ?? []).length >= 3 && !/\d{3}/.test(name)) return name;
  }
  return null;
}

/**
 * Rattache chaque remise à l'article qui la précède (même catégorie, montant net).
 * Une remise sans article avant elle est conservée telle quelle et signalée.
 */
export function foldDiscounts(items: readonly TicketItem[]): { articles: TicketItem[]; warnings: string[] } {
  const articles: TicketItem[] = [];
  const warnings: string[] = [];
  for (const it of items) {
    if (it.kind === "article") {
      articles.push({ ...it });
    } else if (articles.length > 0) {
      const prev = articles[articles.length - 1]!;
      prev.amountCents += it.amountCents;
    } else {
      articles.push({ ...it });
      warnings.push(`Remise « ${it.label} » sans article avant elle.`);
    }
  }
  return { articles, warnings };
}
