import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { promisify } from "node:util";
import { assessText, type TextAssessment } from "../core/textQuality.js";
import { DEFAULT_OCR_CONFIG, runOcr, type OcrConfig } from "./ocr.js";
import { DEFAULT_PREPROCESS, preprocessImage, type PreprocessOptions } from "./preprocess.js";

const execFileAsync = promisify(execFile);

export interface ExtractOptions {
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
  const pre = options.preprocess ?? true;
  const input =
    pre === false
      ? await readFile(path)
      : await preprocessImage(path, pre === true ? DEFAULT_PREPROCESS : pre);
  return runOcr(input, options.ocr ?? DEFAULT_OCR_CONFIG);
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
