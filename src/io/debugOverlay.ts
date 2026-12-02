import sharp from "sharp";
import type { OcrWord } from "../core/tsv.js";

const HIGH = 85;
const MEDIUM = 60;

function colorFor(conf: number): string {
  if (conf >= HIGH) return "#1a9850"; // vert : sûr
  if (conf >= MEDIUM) return "#f39c12"; // orange : à surveiller
  return "#d7191c"; // rouge : douteux
}

/**
 * Dessine sur l'image les cadres des mots reconnus par Tesseract, colorés selon
 * leur confiance. Les mots peu sûrs portent leur score. Sert au débogage.
 */
export async function drawSegmentation(
  image: Buffer,
  words: readonly OcrWord[],
  ignored: readonly OcrWord[] = [],
): Promise<Buffer> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  // Mots écartés par le filtre de plausibilité : cadre gris pointillé.
  const grey = ignored
    .map(
      (w) =>
        `<rect x="${w.left}" y="${w.top}" width="${w.width}" height="${w.height}" fill="none" stroke="#808080" stroke-width="1" stroke-dasharray="4 3"/>`,
    )
    .join("");
  const shapes = grey + words
    .map((w) => {
      const c = colorFor(w.conf);
      const rect = `<rect x="${w.left}" y="${w.top}" width="${w.width}" height="${w.height}" fill="none" stroke="${c}" stroke-width="2"/>`;
      const label =
        w.conf < HIGH
          ? `<text x="${w.left}" y="${Math.max(12, w.top - 3)}" font-size="14" font-family="Arial, sans-serif" fill="${c}">${Math.round(w.conf)}</text>`
          : "";
      return rect + label;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes}</svg>`;
  return sharp(image).toColourspace("srgb").composite([{ input: Buffer.from(svg) }]).png().toBuffer();
}
