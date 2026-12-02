/**
 * Détection du rectangle de papier (le ticket) dans une photo, à partir de
 * l'image en niveaux de gris réduite. Fonctions pures, sans dépendance.
 *
 * Principe : le papier est plus clair que le fond. On sépare les deux par un
 * seuil d'Otsu, puis on garde la plus grande zone continue de colonnes puis de
 * lignes majoritairement claires.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PaperBoxOptions {
  /** Part minimale de pixels clairs pour qu'une colonne/ligne compte comme papier. */
  minBrightFraction: number;
  /** Écart minimal entre le plus sombre et le plus clair des deux groupes (sinon pas de fond distinct). */
  minContrast: number;
  /** En dessous de cette part de l'image, la détection est jugée peu fiable. */
  minAreaFraction: number;
  /** Au-dessus, le rognage apporte trop peu. */
  maxAreaFraction: number;
  /** Rayon du lissage appliqué avant le seuillage (en pixels de l'image réduite). */
  blurRadius: number;
  /**
   * Cherche le bord en partant de l'extérieur (première et dernière colonne/ligne
   * assez claire) au lieu de la plus grande zone continue. Plus serré, et le
   * texte dense à l'intérieur ne peut pas couper le papier.
   */
  edgeScan: boolean;
}

export const DEFAULT_PAPER_BOX_OPTIONS: PaperBoxOptions = {
  minBrightFraction: 0.15,
  minContrast: 40,
  minAreaFraction: 0.3,
  maxAreaFraction: 0.9,
  blurRadius: 3,
  edgeScan: false,
};

/** Seuil d'Otsu sur des niveaux de gris 0-255 : maximise la variance entre les deux groupes. */
export function otsuThreshold(pixels: ArrayLike<number>): number {
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < pixels.length; i++) {
    const bin = Math.min(255, Math.max(0, Math.round(pixels[i]!)));
    hist[bin]!++;
  }
  const total = pixels.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t]!;

  let sumBg = 0;
  let wBg = 0;
  let best = 0;
  let bestVar = -1;
  for (let t = 0; t < 256; t++) {
    wBg += hist[t]!;
    if (wBg === 0) continue;
    const wFg = total - wBg;
    if (wFg === 0) break;
    sumBg += t * hist[t]!;
    const mBg = sumBg / wBg;
    const mFg = (sumAll - sumBg) / wFg;
    const between = wBg * wFg * (mBg - mFg) ** 2;
    if (between > bestVar) {
      bestVar = between;
      best = t;
    }
  }
  return best;
}

/** Flou moyenneur séparable de rayon r (bords : fenêtre tronquée). */
export function boxBlur(pixels: ArrayLike<number>, width: number, height: number, r: number): Float32Array {
  const tmp = new Float32Array(pixels.length);
  const out = new Float32Array(pixels.length);
  if (r <= 0) {
    for (let i = 0; i < pixels.length; i++) out[i] = pixels[i]!;
    return out;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r); k++, n++) s += pixels[y * width + k]!;
      tmp[y * width + x] = s / n;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0;
      let n = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r); k++, n++) s += tmp[k * width + x]!;
      out[y * width + x] = s / n;
    }
  }
  return out;
}

/** Comble les trous de `false` d'au plus `maxGap` éléments entre deux zones `true`. */
export function fillGaps(flags: readonly boolean[], maxGap: number): boolean[] {
  const out = [...flags];
  let lastTrue = -1;
  for (let i = 0; i < out.length; i++) {
    if (!flags[i]) continue;
    if (lastTrue >= 0 && i - lastTrue - 1 > 0 && i - lastTrue - 1 <= maxGap) {
      for (let k = lastTrue + 1; k < i; k++) out[k] = true;
    }
    lastTrue = i;
  }
  return out;
}

/** Première et dernière position `true` : [début, fin) ou null. */
export function outerSpan(flags: readonly boolean[]): [number, number] | null {
  const first = flags.indexOf(true);
  if (first < 0) return null;
  return [first, flags.lastIndexOf(true) + 1];
}

function findSpan(flags: readonly boolean[], maxGap: number, edgeScan: boolean): [number, number] | null {
  return edgeScan ? outerSpan(flags) : longestRun(fillGaps(flags, maxGap));
}

/** Plus longue suite de `true` consécutifs : [début, fin) ou null. */
export function longestRun(flags: readonly boolean[]): [number, number] | null {
  let best: [number, number] | null = null;
  let start = -1;
  for (let i = 0; i <= flags.length; i++) {
    if (i < flags.length && flags[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (best === null || i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  return best;
}

/**
 * Renvoie le rectangle du papier, ou null si on ne peut pas se prononcer
 * (fond indistinct, zone trop petite, ou déjà quasiment toute l'image).
 * Dans le doute on ne rogne pas : mieux vaut du bruit que perdre une ligne.
 */
export function findPaperBox(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
  options: PaperBoxOptions = DEFAULT_PAPER_BOX_OPTIONS,
): Box | null {
  if (width <= 0 || height <= 0 || pixels.length !== width * height) {
    throw new Error("Dimensions incohérentes avec le nombre de pixels.");
  }

  // Le texte sombre du ticket ne doit pas compter comme du fond : on lisse d'abord.
  pixels = boxBlur(pixels, width, height, options.blurRadius);
  const threshold = otsuThreshold(pixels);
  let sumDark = 0;
  let nDark = 0;
  let sumBright = 0;
  let nBright = 0;
  for (let i = 0; i < pixels.length; i++) {
    const v = pixels[i]!;
    if (v > threshold) {
      sumBright += v;
      nBright++;
    } else {
      sumDark += v;
      nDark++;
    }
  }
  if (nDark === 0 || nBright === 0) return null;
  if (sumBright / nBright - sumDark / nDark < options.minContrast) return null;

  const colBright = new Array<number>(width).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[y * width + x]! > threshold) colBright[x]!++;
    }
  }
  const cols = findSpan(
    colBright.map((n) => n / height >= options.minBrightFraction),
    Math.round(width * 0.08),
    options.edgeScan,
  );
  if (!cols) return null;

  const [x0, x1] = cols;
  const rowBright = new Array<number>(height).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = x0; x < x1; x++) {
      if (pixels[y * width + x]! > threshold) rowBright[y]!++;
    }
  }
  const rows = findSpan(
    rowBright.map((n) => n / (x1 - x0) >= options.minBrightFraction),
    Math.round(height * 0.08),
    options.edgeScan,
  );
  if (!rows) return null;

  const box: Box = { left: x0, top: rows[0], width: x1 - x0, height: rows[1] - rows[0] };
  const areaFraction = (box.width * box.height) / (width * height);
  if (areaFraction < options.minAreaFraction || areaFraction > options.maxAreaFraction) return null;
  return box;
}

/** Agrandit un rectangle d'une marge relative, sans sortir de l'image. */
export function padBox(box: Box, imageWidth: number, imageHeight: number, marginFraction: number): Box {
  const mx = Math.round(box.width * marginFraction);
  const my = Math.round(box.height * marginFraction);
  const left = Math.max(0, box.left - mx);
  const top = Math.max(0, box.top - my);
  const right = Math.min(imageWidth, box.left + box.width + mx);
  const bottom = Math.min(imageHeight, box.top + box.height + my);
  return { left, top, width: right - left, height: bottom - top };
}

/** Convertit un rectangle calculé sur l'image réduite vers l'image d'origine. */
export function scaleBox(box: Box, factorX: number, factorY: number, maxW: number, maxH: number): Box {
  const left = Math.max(0, Math.floor(box.left * factorX));
  const top = Math.max(0, Math.floor(box.top * factorY));
  const right = Math.min(maxW, Math.ceil((box.left + box.width) * factorX));
  const bottom = Math.min(maxH, Math.ceil((box.top + box.height) * factorY));
  return { left, top, width: right - left, height: bottom - top };
}
