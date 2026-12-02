import { spawn } from "node:child_process";

export interface OcrConfig {
  /** Chemin de l'exécutable tesseract. */
  tesseractPath: string;
  /** Dossier contenant fra.traineddata. */
  tessdataDir: string;
  lang: string;
  /** Mode de segmentation : 6 = bloc de texte uniforme, adapté aux tickets. */
  psm: number;
}

export const DEFAULT_OCR_CONFIG: OcrConfig = {
  tesseractPath: process.env["TESSERACT_PATH"] ?? "C:\\Program Files\\Tesseract-OCR\\tesseract.exe",
  tessdataDir: process.env["TESSDATA_DIR"] ?? "tessdata",
  lang: "fra",
  psm: 6,
};

/**
 * Lance Tesseract en local et renvoie le texte reconnu.
 * L'image est transmise par stdin et le texte lu sur stdout : rien n'est écrit
 * sur le disque, rien ne sort de la machine.
 */
export function runOcr(image: Buffer, config: OcrConfig = DEFAULT_OCR_CONFIG): Promise<string> {
  return runTesseract(image, config, []);
}

/** Même chose, mais renvoie le TSV (un mot par ligne, avec cadre et confiance). */
export function runOcrTsv(image: Buffer, config: OcrConfig = DEFAULT_OCR_CONFIG): Promise<string> {
  return runTesseract(image, config, ["-c", "tessedit_create_tsv=1"]);
}

function runTesseract(image: Buffer, config: OcrConfig, outputFormat: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = [
      "stdin",
      "stdout",
      "--tessdata-dir",
      config.tessdataDir,
      "-l",
      config.lang,
      "--psm",
      String(config.psm),
      ...outputFormat,
    ];
    const child = spawn(config.tesseractPath, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on("data", (d: Buffer) => out.push(d));
    child.stderr.on("data", (d: Buffer) => err.push(d));
    child.on("error", (e) =>
      reject(new Error(`Impossible de lancer Tesseract (${config.tesseractPath}) : ${e.message}`)),
    );
    child.on("close", (code) => {
      if (code === 0) resolve(Buffer.concat(out).toString("utf8"));
      else reject(new Error(`Tesseract a échoué (code ${code}) : ${Buffer.concat(err).toString("utf8").trim()}`));
    });
    child.stdin.on("error", () => undefined); // l'erreur réelle arrive via "close"
    child.stdin.end(image);
  });
}
