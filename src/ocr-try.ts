/**
 * Outil d'essai : affiche sur stdout le texte extrait d'un ticket.
 *   npm run ocr -- tickets/photo.jpg [--raw] [--threshold=150]
 * --raw : sans prétraitement. Les messages vont sur stderr.
 * N'écrit aucun fichier.
 */
import { extractTicketText } from "./io/extract.js";
import { DEFAULT_PREPROCESS } from "./io/preprocess.js";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("Usage : npm run ocr -- <fichier> [--raw] [--threshold=N]");
  process.exit(2);
}
const raw = args.includes("--raw");
const th = args.find((a) => a.startsWith("--threshold="));
const preprocess = raw ? false : th ? { ...DEFAULT_PREPROCESS, threshold: Number(th.split("=")[1]) } : true;

const r = await extractTicketText(file, { preprocess });
console.error(`Statut : ${r.status}`);
console.error(`Métriques : ${JSON.stringify(r.assessment.metrics)}`);
if (r.status === "manual") console.error(`À traiter à la main : ${r.reasons.join(" ; ")}`);
console.log(r.text);
