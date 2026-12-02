import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Ocr from "@gutenye/ocr-node";
import sharp from "sharp";
import { groupIntoLines } from "../core/lineLayout.js";

/**
 * OCR local PaddleOCR (modèles PP-OCR exécutés par onnxruntime, sur la machine).
 * Aucune donnée ne sort : les modèles sont fournis par le paquet npm.
 * Module d'effets de bord : isolé pour pouvoir être simulé dans les tests.
 */

type OcrEngine = Awaited<ReturnType<typeof Ocr.create>>;
let engine: Promise<OcrEngine> | null = null;

function getEngine(): Promise<OcrEngine> {
  engine ??= Ocr.create();
  return engine;
}

/**
 * Ramène l'image à 3 canaux sRGB sans transparence : la bibliothèque échoue sur les
 * images en niveaux de gris ou avec canal alpha.
 */
export async function toRgbPng(image: Buffer | string): Promise<Buffer> {
  const { data, info } = await sharp(image)
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (channels === 3) return sharp(data, { raw: { width, height, channels: 3 } }).png().toBuffer();
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * channels + (channels === 1 ? 0 : c)]!;
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

/** Lit le texte d'une image (une ligne de texte par ligne reconnue, de haut en bas). */
export async function runPaddleOcr(image: Buffer): Promise<string> {
  const ocr = await getEngine();
  const dir = await mkdtemp(join(tmpdir(), "t2h-paddle-"));
  try {
    const file = join(dir, "in.png");
    await sharp(await toRgbPng(image)).toFile(file);
    const result = await ocr.detect(file);
    return groupIntoLines(result.texts.map((l: { text: string; box?: number[][] }) => ({ text: l.text, box: l.box }))).join("\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
