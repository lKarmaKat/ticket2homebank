import type { TextAssessment } from "./textQuality.js";

/** Un ticket est un rectangle haut et étroit : au-delà de ce rapport largeur/hauteur, il est couché. */
export const LANDSCAPE_RATIO = 1.3;

/** Vrai si l'image est nettement plus large que haute (ticket couché sur le côté). */
export function isLandscape(width: number, height: number): boolean {
  return height > 0 && width / height >= LANDSCAPE_RATIO;
}

/**
 * Note de lisibilité d'un texte OCR, pour départager deux orientations
 * (90° ou 270°) : un texte à l'endroit contient des montants, une date, peu
 * de caractères parasites. Fonction pure.
 */
export function readabilityScore(a: TextAssessment): number {
  const { amountCount, hasDate, validRatio } = a.metrics;
  return amountCount * 2 + (hasDate ? 5 : 0) + validRatio * 10;
}

/** Index du meilleur texte (le premier en cas d'égalité), ou -1 si la liste est vide. */
export function pickBestOrientation(assessments: TextAssessment[]): number {
  let best = -1;
  let bestScore = -Infinity;
  assessments.forEach((a, i) => {
    const s = readabilityScore(a);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}
