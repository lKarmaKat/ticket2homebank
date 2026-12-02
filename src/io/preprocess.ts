import sharp from "sharp";

export interface PreprocessOptions {
  /** Largeur cible minimale ; une image plus petite est agrandie. */
  minWidth: number;
  /** Largeur maximale ; une image plus grande est réduite (vitesse de l'OCR). */
  maxWidth: number;
  /** Seuil de binarisation 1-254, ou null pour garder les niveaux de gris. */
  threshold: number | null;
}

export const DEFAULT_PREPROCESS: PreprocessOptions = {
  minWidth: 1600,
  maxWidth: 2800,
  threshold: null,
};

/**
 * Prépare une photo de ticket pour l'OCR : orientation EXIF, niveaux de gris,
 * contraste, taille, accentuation. Tout se passe en mémoire.
 * Le redressement fin (ticket incliné) n'est pas géré à ce stade.
 */
export async function preprocessImage(
  input: string | Buffer,
  options: PreprocessOptions = DEFAULT_PREPROCESS,
): Promise<Buffer> {
  const oriented = await sharp(input).rotate().toBuffer(); // applique l'orientation EXIF
  const { width = 0 } = await sharp(oriented).metadata();

  let pipeline = sharp(oriented);
  if (width > 0 && width < options.minWidth) {
    pipeline = pipeline.resize({ width: options.minWidth, kernel: "lanczos3" });
  } else if (width > options.maxWidth) {
    pipeline = pipeline.resize({ width: options.maxWidth });
  }

  pipeline = pipeline.grayscale().normalise().sharpen();
  if (options.threshold !== null) pipeline = pipeline.threshold(options.threshold);
  return pipeline.toColourspace("b-w").png().toBuffer();
}
