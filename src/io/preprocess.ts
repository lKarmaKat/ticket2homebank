import sharp from "sharp";
import { estimateSkew } from "../core/deskew.js";
import { DEFAULT_PAPER_BOX_OPTIONS, findPaperBox, padBox, scaleBox, type PaperBoxOptions } from "../core/paperBox.js";

export interface PreprocessOptions {
  /** Largeur cible minimale ; une image plus petite est agrandie. */
  minWidth: number;
  /** Largeur maximale ; une image plus grande est réduite (vitesse de l'OCR). */
  maxWidth: number;
  /** Seuil de binarisation 1-254, ou null pour garder les niveaux de gris. */
  threshold: number | null;
  /** Rogner autour du ticket (si le papier est détecté de façon fiable). */
  crop: boolean;
  /** Redresser le ticket (rotation) avant le rognage serré. */
  deskew: boolean;
  /** Contraste local adaptatif (CLAHE) à la place de la normalisation globale. */
  clahe: boolean;
  /** Quart de tour appliqué après l'orientation EXIF (ticket couché sur le côté) : 0, 90 (horaire) ou 270. */
  quarterTurn: 0 | 90 | 270;
  /** Appelé après chaque étape avec une image PNG (pour le débogage). */
  onStep?: (name: string, image: Buffer) => void | Promise<void>;
  /** Appelé avec un message d'information (angle détecté, rognage ignoré...). */
  onInfo?: (message: string) => void;
}

export const DEFAULT_PREPROCESS: PreprocessOptions = {
  minWidth: 1600,
  maxWidth: 2800,
  threshold: null,
  crop: true,
  deskew: true,
  clahe: false,
  quarterTurn: 0,
};

/** Image orientée (EXIF) puis tournée d'un quart de tour éventuel, sans autre traitement. */
export async function orientImage(input: string | Buffer, quarterTurn: 0 | 90 | 270 = 0): Promise<Buffer> {
  let img = sharp(input).rotate();
  if (quarterTurn !== 0) img = sharp(await img.png(INTERMEDIATE_PNG).toBuffer()).rotate(quarterTurn);
  return img.png(INTERMEDIATE_PNG).toBuffer();
}

/** Dimensions d'une image après application de l'orientation EXIF. */
export async function orientedSize(input: string | Buffer): Promise<{ width: number; height: number }> {
  const { info } = await sharp(input).rotate().raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height };
}

/** Nom de la dernière étape : l'image envoyée à Tesseract. */
export const FINAL_STEP = "07-final";

const DETECTION_WIDTH = 300;
const DESKEW_WIDTH = 600;
const LOOSE_MARGIN = 0.02;
const TIGHT_MARGIN = 0.005;
/** En dessous de cet angle, la rotation dégraderait l'image pour rien. */
const MIN_ROTATION_DEG = 0.3;
/** Taille d'une tuile CLAHE par rapport à la largeur de l'image. */
const CLAHE_TILE_FRACTION = 0.1;
const CLAHE_MAX_SLOPE = 3;
/** Compression minimale : les images intermédiaires sont éphémères, seule la vitesse compte. */
const INTERMEDIATE_PNG = { compressionLevel: 1 } as const;

/**
 * Prépare une photo de ticket pour l'OCR : orientation EXIF, rognage large,
 * redressement, rognage serré, taille, niveaux de gris, contraste, accentuation.
 * Tout se passe en mémoire. Les étapes intermédiaires sont en PNG (sans perte) ;
 * `onStep` permet de les observer.
 */
export async function preprocessImage(
  input: string | Buffer,
  options: PreprocessOptions = DEFAULT_PREPROCESS,
): Promise<Buffer> {
  const step = async (name: string, image: Buffer): Promise<void> => {
    await options.onStep?.(name, image);
  };

  let image: Buffer = await sharp(input).rotate().png(INTERMEDIATE_PNG).toBuffer(); // orientation EXIF
  if (options.quarterTurn !== 0) {
    image = await sharp(image).rotate(options.quarterTurn).png(INTERMEDIATE_PNG).toBuffer();
    options.onInfo?.(`Ticket couché : quart de tour de ${options.quarterTurn}°`);
  }
  await step("01-orientee", image);

  if (options.crop) image = await cropToPaper(image);
  await step("02-rognee", image);

  if (options.deskew) {
    const d = await deskewImage(image);
    options.onInfo?.(
      d.applied
        ? `Redressement : rotation de ${d.angleDeg}° (rapport de pic ${d.peakRatio.toFixed(2)})`
        : d.reliable
          ? `Redressement : angle ${d.angleDeg}° trop faible, ignoré`
          : `Redressement : inclinaison non fiable (rapport de pic ${d.peakRatio.toFixed(2)}), ignoré`,
    );
    image = d.image;
    await step("03-redressee", image);

    if (options.crop && d.applied) {
      image = await cropToPaper(image, {
        margin: TIGHT_MARGIN,
        box: { minAreaFraction: 0.5, maxAreaFraction: 0.995, minBrightFraction: 0.5, blurRadius: 1, edgeScan: true },
      });
    }
    // Les coins vides de la rotation (transparents) deviennent blancs : zones sans texte.
    image = await sharp(image).flatten({ background: "#ffffff" }).png(INTERMEDIATE_PNG).toBuffer();
    await step("04-rognee-serree", image);
  }

  const { width = 0 } = await sharp(image).metadata();
  if (width > 0 && width < options.minWidth) {
    image = await sharp(image).resize({ width: options.minWidth, kernel: "lanczos3" }).png(INTERMEDIATE_PNG).toBuffer();
  } else if (width > options.maxWidth) {
    image = await sharp(image).resize({ width: options.maxWidth }).png(INTERMEDIATE_PNG).toBuffer();
  }
  await step("05-taille", image);

  const gray = sharp(image).grayscale();
  if (options.clahe) {
    const w = (await sharp(image).metadata()).width ?? options.minWidth;
    const tile = Math.max(32, Math.round(w * CLAHE_TILE_FRACTION));
    image = await gray.clahe({ width: tile, height: tile, maxSlope: CLAHE_MAX_SLOPE }).png(INTERMEDIATE_PNG).toBuffer();
  } else {
    image = await gray.normalise().png(INTERMEDIATE_PNG).toBuffer();
  }
  await step("06-contraste", image);

  let finalPipeline = sharp(image).sharpen();
  if (options.threshold !== null) finalPipeline = finalPipeline.threshold(options.threshold);
  image = await finalPipeline.toColourspace("b-w").png().toBuffer();
  await step(FINAL_STEP, image);
  return image;
}

export interface CropOptions {
  /** Marge ajoutée autour du papier, en fraction de sa taille. */
  margin?: number;
  box?: Partial<PaperBoxOptions>;
}

/** Rogne autour du papier ; renvoie l'image inchangée si la détection n'est pas fiable. */
export async function cropToPaper(image: Buffer, options: CropOptions = {}): Promise<Buffer> {
  const { width: w = 0, height: h = 0 } = await sharp(image).metadata();
  if (w === 0 || h === 0) return image;

  // Les zones transparentes (coins de rotation) comptent comme du fond sombre.
  const small = await sharp(image)
    .flatten({ background: "#000000" })
    .resize({ width: Math.min(DETECTION_WIDTH, w) })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: sw, height: sh } = small.info;
  const found = findPaperBox(small.data, sw, sh, { ...DEFAULT_PAPER_BOX_OPTIONS, ...options.box });
  if (!found) return image;

  const box = padBox(scaleBox(found, w / sw, h / sh, w, h), w, h, options.margin ?? LOOSE_MARGIN);
  return sharp(image).extract(box).png(INTERMEDIATE_PNG).toBuffer();
}

export interface DeskewOutcome {
  image: Buffer;
  /** Rotation appliquée (ou estimée si non appliquée), en degrés, sens horaire. */
  angleDeg: number;
  reliable: boolean;
  applied: boolean;
  peakRatio: number;
}

/**
 * Redresse l'image si l'inclinaison est mesurée de façon fiable. Les coins vides
 * créés par la rotation sont transparents (l'appelant les aplatit ensuite).
 */
export async function deskewImage(image: Buffer): Promise<DeskewOutcome> {
  const small = await sharp(image)
    .resize({ width: DESKEW_WIDTH, withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const skew = estimateSkew(small.data, small.info.width, small.info.height);
  const applied = skew.reliable && Math.abs(skew.angleDeg) >= MIN_ROTATION_DEG;
  if (!applied) {
    return { image, angleDeg: skew.angleDeg, reliable: skew.reliable, applied: false, peakRatio: skew.peakRatio };
  }
  const rotated = await sharp(image)
    .rotate(skew.angleDeg, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png(INTERMEDIATE_PNG)
    .toBuffer();
  return { image: rotated, angleDeg: skew.angleDeg, reliable: true, applied: true, peakRatio: skew.peakRatio };
}
