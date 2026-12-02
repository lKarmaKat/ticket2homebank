/**
 * Évalue si un texte extrait (OCR ou PDF) est exploitable. Fonction pure.
 * Un texte jugé inexploitable ne doit jamais être ignoré en silence :
 * le ticket est marqué « à traiter à la main ».
 */

export interface TextAssessment {
  usable: boolean;
  /** Raisons de l'échec (vide si le texte est exploitable). */
  reasons: string[];
  metrics: {
    length: number;
    /** Part de caractères « normaux » (lettres, chiffres, espaces, ponctuation courante). */
    validRatio: number;
    amountCount: number;
    hasDate: boolean;
  };
}

export interface QualityThresholds {
  minLength: number;
  minValidRatio: number;
  minAmounts: number;
}

export const DEFAULT_QUALITY_THRESHOLDS: QualityThresholds = {
  minLength: 40,
  minValidRatio: 0.85,
  minAmounts: 1,
};

const AMOUNT_RE = /\d{1,6}\s?[.,]\s?\d{2}(?!\d)/g;
const DATE_RE = /\b\d{1,2}[/.\-]\d{1,2}[/.\-](?:\d{4}|\d{2})\b/;
const VALID_CHAR_RE = /[\p{L}\p{N}\s.,;:!?'"()\-+*/%€$&@#_=<>[\]]/u;

export function assessText(
  text: string,
  thresholds: QualityThresholds = DEFAULT_QUALITY_THRESHOLDS,
): TextAssessment {
  const trimmed = text.trim();
  const chars = [...trimmed];
  const valid = chars.filter((c) => VALID_CHAR_RE.test(c)).length;
  const validRatio = chars.length === 0 ? 0 : valid / chars.length;
  const amountCount = (trimmed.match(AMOUNT_RE) ?? []).length;
  const hasDate = DATE_RE.test(trimmed);

  const reasons: string[] = [];
  if (chars.length === 0) {
    reasons.push("texte vide");
  } else {
    if (chars.length < thresholds.minLength) reasons.push(`texte trop court (${chars.length} caractères)`);
    if (validRatio < thresholds.minValidRatio) {
      reasons.push(`trop de caractères illisibles (${Math.round((1 - validRatio) * 100)} %)`);
    }
    if (amountCount < thresholds.minAmounts) reasons.push("aucun montant reconnu");
  }

  return {
    usable: reasons.length === 0,
    reasons,
    metrics: { length: chars.length, validRatio, amountCount, hasDate },
  };
}
