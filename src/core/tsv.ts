/**
 * Lecture de la sortie TSV de Tesseract (un mot par ligne, avec cadre et confiance).
 * Fonctions pures.
 */

export interface OcrWord {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Confiance 0-100 donnée par Tesseract. */
  conf: number;
  text: string;
  block: number;
  line: number;
}

const WORD_LEVEL = 5;

/** Colonnes : level page block par line word left top width height conf text. */
export function parseTsv(tsv: string): OcrWord[] {
  const words: OcrWord[] = [];
  const lines = tsv.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split("\t");
    if (cols.length < 12) continue;
    if (Number(cols[0]) !== WORD_LEVEL) continue;
    const text = cols.slice(11).join("\t").trim();
    const conf = Number(cols[10]);
    if (text === "" || !Number.isFinite(conf) || conf < 0) continue;
    words.push({
      block: Number(cols[2]),
      line: Number(cols[4]),
      left: Number(cols[6]),
      top: Number(cols[7]),
      width: Number(cols[8]),
      height: Number(cols[9]),
      conf,
      text,
    });
  }
  return words;
}

export interface PlausibleOptions {
  /** Confiance minimale (0-100) pour qu'un mot serve de référence. */
  minConf: number;
  /** Nombre minimal de lettres ou chiffres pour qu'un mot serve de référence. */
  minAlnum: number;
  /** Fourchette de hauteur acceptée pour les mots peu sûrs, relative à la hauteur médiane de référence. */
  minHeightRatio: number;
  maxHeightRatio: number;
  /** En dessous, la référence est jugée trop faible : on ne filtre rien. */
  minTrusted: number;
  /** Marge autour de l'étendue du texte de référence, en hauteurs médianes. */
  boundsMargin: number;
}

export const DEFAULT_PLAUSIBLE: PlausibleOptions = {
  minConf: 85,
  minAlnum: 3,
  minHeightRatio: 0.6,
  maxHeightRatio: 1.2,
  minTrusted: 5,
  boundsMargin: 1,
};

export interface TextBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface TextReference {
  /** Hauteur médiane des mots de référence : la taille normale du texte. */
  medianHeight: number;
  /** Étendue des mots de référence, élargie de la marge. */
  bounds: TextBounds;
  trustedCount: number;
}

export interface PlausibleResult {
  kept: OcrWord[];
  dropped: OcrWord[];
  /** null si la référence est trop faible (aucun filtrage). */
  reference: TextReference | null;
}

const ALNUM_RE = /[\p{L}\p{N}]/gu;

export function alnumCount(text: string): number {
  return (text.match(ALNUM_RE) ?? []).length;
}

/** Mot assez sûr et assez long pour qu'on le tienne pour du vrai texte. */
export function isTrusted(word: OcrWord, options: PlausibleOptions = DEFAULT_PLAUSIBLE): boolean {
  return word.conf >= options.minConf && alnumCount(word.text) >= options.minAlnum;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("Médiane d'une liste vide.");
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/**
 * Écarte le faux texte (grain du fond, taches) en s'appuyant sur les mots dont
 * on est sûr : leur hauteur médiane donne la taille normale du texte, leur
 * étendue donne les limites du ticket.
 *
 * - Les mots de référence sont toujours conservés (l'en-tête en gros caractères
 *   porte le nom du magasin).
 * - Un autre mot est écarté s'il n'a aucune lettre ni chiffre, si sa hauteur sort
 *   de la fourchette, ou s'il est hors des limites du texte.
 * - Si les mots de référence sont trop peu nombreux, rien n'est filtré.
 */
export function filterPlausibleWords(
  words: readonly OcrWord[],
  options: PlausibleOptions = DEFAULT_PLAUSIBLE,
): PlausibleResult {
  const trusted = words.filter((w) => isTrusted(w, options));
  if (trusted.length < options.minTrusted) {
    return { kept: [...words], dropped: [], reference: null };
  }

  const medianHeight = median(trusted.map((w) => w.height));
  const margin = options.boundsMargin * medianHeight;
  const bounds: TextBounds = {
    left: Math.min(...trusted.map((w) => w.left)) - margin,
    top: Math.min(...trusted.map((w) => w.top)) - margin,
    right: Math.max(...trusted.map((w) => w.left + w.width)) + margin,
    bottom: Math.max(...trusted.map((w) => w.top + w.height)) + margin,
  };

  const kept: OcrWord[] = [];
  const dropped: OcrWord[] = [];
  for (const w of words) {
    if (isTrusted(w, options)) {
      kept.push(w);
      continue;
    }
    const ratio = w.height / medianHeight;
    const inside =
      w.left >= bounds.left && w.top >= bounds.top && w.left + w.width <= bounds.right && w.top + w.height <= bounds.bottom;
    const plausible =
      alnumCount(w.text) > 0 && ratio >= options.minHeightRatio && ratio <= options.maxHeightRatio && inside;
    (plausible ? kept : dropped).push(w);
  }
  return { kept, dropped, reference: { medianHeight, bounds, trustedCount: trusted.length } };
}

/** Mots dont la confiance est sous le seuil, du moins sûr au plus sûr. */
export function lowConfidenceWords(words: readonly OcrWord[], threshold: number): OcrWord[] {
  return words.filter((w) => w.conf < threshold).sort((a, b) => a.conf - b.conf);
}
