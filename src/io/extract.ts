import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { promisify } from "node:util";
import { assessText, type TextAssessment } from "../core/textQuality.js";
import { DEFAULT_OCR_CONFIG, runOcr, type OcrConfig } from "./ocr.js";
import { isLandscape, pickBestOrientation } from "../core/orientation.js";
import { runPaddleOcr } from "./paddle.js";
import { DEFAULT_PREPROCESS, orientImage, orientedSize, preprocessImage, type PreprocessOptions } from "./preprocess.js";

const execFileAsync = promisify(execFile);

export interface ExtractOptions {
  /** Moteur OCR : PaddleOCR par défaut (repli sur Tesseract si le texte est illisible). */
  engine?: "paddle" | "tesseract";
  ocr?: OcrConfig;
  /** false pour passer l'image brute à Tesseract (comparaison). */
  preprocess?: boolean | PreprocessOptions;
}

export type ExtractResult =
  | { status: "ok"; text: string; assessment: TextAssessment }
  | { status: "manual"; text: string; reasons: string[]; assessment: TextAssessment };

/**
 * Extrait le texte d'un ticket. Jamais de rejet silencieux : si le texte est
 * vide ou illisible, le résultat est « manual » avec les raisons.
 */
export async function extractTicketText(path: string, options: ExtractOptions = {}): Promise<ExtractResult> {
  const ext = extname(path).toLowerCase();
  const text = ext === ".pdf" ? await extractPdfText(path) : await extractImageText(path, options);
  const assessment = assessText(text);
  if (assessment.usable) return { status: "ok", text, assessment };

  const reasons = [...assessment.reasons];
  if (ext === ".pdf") reasons.push("PDF sans couche texte exploitable (PDF scanné non géré pour l'instant)");
  return { status: "manual", text, reasons, assessment };
}

async function extractImageText(path: string, options: ExtractOptions): Promise<string> {
  const engine = options.engine ?? "paddle";
  if (engine === "tesseract") return extractWithTesseract(path, options);

  // PaddleOCR : image orientée seulement (notre prétraitement, conçu pour Tesseract, ne l'aide pas).
  let paddleText = "";
  try {
    paddleText = await extractWithPaddle(path, options);
  } catch (e) {
    console.error(`PaddleOCR a échoué (${(e as Error).message}) : repli sur Tesseract.`);
  }
  if (assessText(paddleText).usable) return paddleText;

  // Texte illisible : on tente Tesseract et on garde le plus lisible des deux.
  const fallback = await extractWithTesseract(path, options);
  return pickBestOrientation([assessText(paddleText), assessText(fallback)]) === 0 ? paddleText : fallback;
}

/** Orientations à essayer : les trois si la photo est en paysage (ticket couché), sinon aucune rotation. */
async function candidateTurns(path: string, forced: 0 | 90 | 270): Promise<Array<0 | 90 | 270>> {
  const { width, height } = await orientedSize(path);
  return isLandscape(width, height) && forced === 0 ? [0, 90, 270] : [forced];
}

async function extractWithPaddle(path: string, options: ExtractOptions): Promise<string> {
  const pre = typeof options.preprocess === "object" ? options.preprocess : DEFAULT_PREPROCESS;
  const turns = await candidateTurns(path, pre.quarterTurn);
  const texts: string[] = [];
  for (const quarterTurn of turns) texts.push(await runPaddleOcr(await orientImage(path, quarterTurn)));
  const best = pickBestOrientation(texts.map((t) => assessText(t)));
  if (turns.length > 1) pre.onInfo?.(`Photo en paysage : orientation retenue ${turns[best] ?? 0}°`);
  return texts[best] ?? "";
}

async function extractWithTesseract(path: string, options: ExtractOptions): Promise<string> {
  const pre = options.preprocess ?? true;
  const ocr = options.ocr ?? DEFAULT_OCR_CONFIG;
  if (pre === false) return runOcr(await readFile(path), ocr);

  const preOptions = pre === true ? DEFAULT_PREPROCESS : pre;
  // Photo en paysage : le ticket est probablement couché. On lit les trois
  // orientations possibles et on garde celle dont le texte est le plus lisible.
  const turns = await candidateTurns(path, preOptions.quarterTurn);
  const texts: string[] = [];
  for (const quarterTurn of turns) {
    const image = await preprocessImage(path, { ...preOptions, quarterTurn });
    texts.push(await runOcr(image, ocr));
  }
  const best = pickBestOrientation(texts.map((t) => assessText(t)));
  if (turns.length > 1) preOptions.onInfo?.(`Photo en paysage : orientation retenue ${turns[best] ?? 0}°`);
  return texts[best] ?? "";
}

/** PDF avec couche texte : extraction directe par pdftotext, sans OCR. */
async function extractPdfText(path: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("pdftotext", ["-layout", path, "-"], { maxBuffer: 16 * 1024 * 1024 });
    return stdout;
  } catch (e) {
    throw new Error(`pdftotext a échoué : ${(e as Error).message}`);
  }
}
