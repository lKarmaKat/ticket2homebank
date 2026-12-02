import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { emptyState, parseState, type State } from "../core/state.js";

export const SUPPORTED_EXTENSIONS = new Set([".pdf", ".png", ".jpg", ".jpeg"]);
export const DEFAULT_STATE_PATH = ".processed/state.json";

/** Liste les tickets (PDF, PNG, JPG) d'un dossier, triés par nom. Non récursif. */
export async function listTicketFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && SUPPORTED_EXTENSIONS.has(extname(e.name).toLowerCase()))
    .map((e) => join(dir, e.name))
    .sort();
}

export async function hashFile(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/** Lit l'état ; un fichier absent donne un état vide, un fichier corrompu lève une erreur. */
export async function loadState(path: string = DEFAULT_STATE_PATH): Promise<State> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw e;
  }
  return parseState(raw);
}

/** Écriture atomique (fichier temporaire puis renommage). */
export async function saveState(state: State, path: string = DEFAULT_STATE_PATH): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  await rename(tmp, path);
}
