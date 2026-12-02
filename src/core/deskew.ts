/**
 * Estimation de l'inclinaison d'un ticket par profil de projection.
 * Fonctions pures, sur une image en niveaux de gris.
 *
 * Principe : on repère les pixels de texte (nettement plus sombres que leur
 * voisinage), on les projette sur l'axe vertical pour chaque angle candidat, et
 * on retient l'angle où les lignes de texte se détachent le mieux des
 * interlignes (somme des carrés des effectifs par ligne maximale).
 */
import { boxBlur } from "./paperBox.js";

export interface SkewOptions {
  /** Angles testés : de -max à +max. */
  maxAngleDeg: number;
  stepDeg: number;
  /** Écart de luminosité avec le voisinage pour qu'un pixel compte comme texte. */
  localContrast: number;
  /** Rayon du flou qui donne la luminosité du voisinage. */
  blurRadius: number;
  /** Rapport entre le meilleur score et le score médian ; en dessous, on ne se prononce pas. */
  minPeakRatio: number;
  minDarkPixels: number;
}

export const DEFAULT_SKEW_OPTIONS: SkewOptions = {
  maxAngleDeg: 5,
  stepDeg: 0.25,
  localContrast: 25,
  blurRadius: 6,
  minPeakRatio: 1.15,
  minDarkPixels: 200,
};

export interface SkewResult {
  /**
   * Rotation à appliquer, en degrés dans le sens des aiguilles d'une montre
   * (convention de sharp), pour redresser le texte. 0 si non fiable.
   */
  angleDeg: number;
  reliable: boolean;
  peakRatio: number;
  darkPixels: number;
}

export function estimateSkew(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  options: SkewOptions = DEFAULT_SKEW_OPTIONS,
): SkewResult {
  if (width <= 0 || height <= 0 || pixels.length !== width * height) {
    throw new Error("Dimensions incohérentes avec le nombre de pixels.");
  }

  const blurred = boxBlur(pixels, width, height, options.blurRadius);
  const cx = width / 2;
  const cy = height / 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (pixels[i]! < blurred[i]! - options.localContrast) {
        xs.push(x - cx);
        ys.push(y - cy);
      }
    }
  }
  const n = xs.length;
  const unreliable = (peakRatio: number): SkewResult => ({ angleDeg: 0, reliable: false, peakRatio, darkPixels: n });
  if (n < options.minDarkPixels) return unreliable(0);

  const diagonal = Math.ceil(Math.hypot(width, height)) + 2;
  const offset = Math.ceil(diagonal / 2) + 1;
  const counts = new Int32Array(diagonal + 4);

  const angles: number[] = [];
  for (let a = -options.maxAngleDeg; a <= options.maxAngleDeg + 1e-9; a += options.stepDeg) {
    angles.push(Math.round(a * 1000) / 1000);
  }

  const scores = angles.map((deg) => {
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    counts.fill(0);
    for (let k = 0; k < n; k++) counts[Math.round(xs[k]! * sin + ys[k]! * cos) + offset]!++;
    let s = 0;
    for (let b = 0; b < counts.length; b++) s += counts[b]! * counts[b]!;
    return s;
  });

  let bestIdx = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i]! > scores[bestIdx]!) bestIdx = i;
  const sorted = [...scores].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const peakRatio = median > 0 ? scores[bestIdx]! / median : 0;
  const angleDeg = angles[bestIdx]!;

  // Un pic collé à la limite de la plage suggère que le vrai angle est hors plage.
  const atEdge = bestIdx === 0 || bestIdx === angles.length - 1;
  if (peakRatio < options.minPeakRatio || atEdge) return unreliable(peakRatio);
  return { angleDeg, reliable: true, peakRatio, darkPixels: n };
}
