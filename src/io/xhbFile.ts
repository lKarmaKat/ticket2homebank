import { readFile } from "node:fs/promises";
import type { XHB } from "xhb";
import { checkRoundTrip } from "../core/xhbIntegrity.js";

export class XhbIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "XhbIntegrityError";
  }
}

export interface LoadedXhb {
  path: string;
  /** Contenu d'origine, tel que lu (sert aux comparaisons après écriture). */
  content: string;
  data: XHB;
}

/**
 * Lit un .xhb (lecture seule) et vérifie qu'il survit à un aller-retour sans
 * modification. Lève XhbIntegrityError sinon : on ne travaille jamais sur un
 * fichier que la bibliothèque ne saurait pas réécrire à l'identique.
 */
export async function loadXhb(path: string): Promise<LoadedXhb> {
  const content = await readFile(path, "utf8");
  const check = checkRoundTrip(content);
  if (!check.ok) throw new XhbIntegrityError(check.message);
  return { path, content, data: check.data };
}
