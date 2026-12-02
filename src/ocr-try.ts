/**
 * Outil d'essai : affiche sur stdout le texte extrait d'un ticket.
 *   npm run ocr -- tickets/photo.jpg [options]
 *
 * Options :
 *   --raw              sans prétraitement
 *   --no-crop          prétraitement sans rognage
 *   --no-deskew        sans redressement
 *   --clahe            contraste local adaptatif au lieu de la normalisation globale
 *   --threshold=N      binarisation noir/blanc (1-254)
 *   --psm=N            mode de segmentation Tesseract (défaut 6 ; essayer 4)
 *   --text-crop        recadre l'image au ras du texte sûr, puis relit (seconde passe d'OCR)
 *   --debug-dir=DIR    enregistre les images de chaque étape et la segmentation
 *                      dans DIR/<nom du ticket>/ (sans cette option, rien n'est écrit)
 *
 * Les messages vont sur stderr, le texte sur stdout.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { filterPlausibleWords, lowConfidenceWords, parseTsv } from "./core/tsv.js";
import { drawSegmentation } from "./io/debugOverlay.js";
import { extractTicketText } from "./io/extract.js";
import { DEFAULT_OCR_CONFIG, runOcr, runOcrTsv } from "./io/ocr.js";
import { DEFAULT_PREPROCESS, FINAL_STEP, type PreprocessOptions } from "./io/preprocess.js";
import { cropToTextBounds } from "./io/textCrop.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("Usage : npm run ocr -- <fichier> [--raw] [--no-crop] [--no-deskew] [--clahe] [--threshold=N] [--psm=N] [--debug-dir=DIR]");
  process.exit(2);
}
const opt = (name: string): string | undefined =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const raw = args.includes("--raw");
const psm = opt("psm");
const ocr = { ...DEFAULT_OCR_CONFIG, ...(psm ? { psm: Number(psm) } : {}) };
const debugRoot = opt("debug-dir");
const outDir = debugRoot ? join(debugRoot, basename(file, extname(file)).replace(/\s+/g, "_")) : null;
if (outDir) await mkdir(outDir, { recursive: true });

let finalImage: Buffer | null = null;
const preprocess: false | PreprocessOptions = raw
  ? false
  : {
      ...DEFAULT_PREPROCESS,
      threshold: opt("threshold") ? Number(opt("threshold")) : DEFAULT_PREPROCESS.threshold,
      crop: !args.includes("--no-crop"),
      clahe: args.includes("--clahe"),
      deskew: !args.includes("--no-deskew"),
      onInfo: (m) => console.error(m),
      onStep: async (name, image) => {
        if (name === FINAL_STEP) finalImage = image;
        if (outDir) await writeFile(join(outDir, `${name}.png`), image);
      },
    };

const r = await extractTicketText(file, { preprocess, ocr, engine: "tesseract" }); // outil de débogage Tesseract
console.error(`Statut : ${r.status} (psm ${ocr.psm})`);
console.error(`Métriques : ${JSON.stringify(r.assessment.metrics)}`);
if (r.status === "manual") console.error(`À traiter à la main : ${r.reasons.join(" ; ")}`);

let text = r.text;
const textCrop = args.includes("--text-crop");

if ((outDir || textCrop) && finalImage) {
  let image: Buffer = finalImage;
  let words = parseTsv(await runOcrTsv(image, ocr));
  let filtered = filterPlausibleWords(words);

  if (textCrop) {
    const cropped = filtered.reference ? await cropToTextBounds(image, filtered.reference.bounds) : null;
    if (cropped) {
      image = cropped;
      text = await runOcr(image, ocr); // seconde lecture sur l'image recadrée au ras du texte
      words = parseTsv(await runOcrTsv(image, ocr));
      filtered = filterPlausibleWords(words);
      if (outDir) await writeFile(join(outDir, "08-texte-recadre.png"), image);
      console.error("Recadrage sur le texte : seconde lecture effectuée.");
    } else {
      console.error("Recadrage sur le texte ignoré (référence trop faible ou rien à retirer).");
    }
  }

  if (filtered.reference) {
    console.error(
      `Filtre : ${filtered.kept.length} mots gardés, ${filtered.dropped.length} écartés ` +
        `(référence : ${filtered.reference.trustedCount} mots sûrs, hauteur médiane ${filtered.reference.medianHeight} px).`,
    );
  } else {
    console.error("Filtre : pas assez de mots sûrs, rien n'est écarté.");
  }
  const doubtful = lowConfidenceWords(filtered.kept, 80);
  console.error(`${filtered.kept.length} mots retenus, dont ${doubtful.length} sous 80 % de confiance.`);
  if (doubtful.length > 0) {
    console.error(`Les plus douteux : ${doubtful.slice(0, 15).map((w) => `${w.text} (${Math.round(w.conf)})`).join(", ")}`);
  }
  if (outDir) {
    await writeFile(join(outDir, "09-segmentation.png"), await drawSegmentation(image, filtered.kept, filtered.dropped));
    console.error(`Images enregistrées dans ${outDir}`);
  }
} else if (outDir || textCrop) {
  console.error("Pas d'image finale (mode --raw ou PDF) : seule la sortie texte est disponible.");
}
console.log(text);
