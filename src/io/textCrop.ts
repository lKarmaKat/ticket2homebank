import sharp from "sharp";
import type { TextBounds } from "../core/tsv.js";

/**
 * Découpe l'image au ras du texte de référence (étendue déjà élargie d'une marge
 * par filterPlausibleWords). Renvoie null si la découpe ne retire presque rien.
 */
export async function cropToTextBounds(image: Buffer, bounds: TextBounds): Promise<Buffer | null> {
  const { width = 0, height = 0 } = await sharp(image).metadata();
  const left = Math.max(0, Math.floor(bounds.left));
  const top = Math.max(0, Math.floor(bounds.top));
  const right = Math.min(width, Math.ceil(bounds.right));
  const bottom = Math.min(height, Math.ceil(bounds.bottom));
  if (right - left <= 0 || bottom - top <= 0) return null;
  if ((right - left) * (bottom - top) >= 0.98 * width * height) return null;
  return sharp(image)
    .extract({ left, top, width: right - left, height: bottom - top })
    .png()
    .toBuffer();
}
