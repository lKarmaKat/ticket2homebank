/**
 * Contrôle de sécurité avant toute écriture d'un .xhb.
 *
 * Principe : on relit le fichier d'origine puis on le réécrit SANS modification ;
 * le résultat doit être identique octet pour octet. Sinon, la bibliothèque perd
 * ou modifie quelque chose (attribut inconnu, balise inconnue) et on refuse de
 * continuer plutôt que d'abîmer le fichier en silence.
 *
 * Fonction pure : aucun accès disque. Le nom de la lib `xhb` est corrigé par
 * patches/xhb+2.1.1.patch ; ce contrôle protège aussi des attributs futurs.
 */
import { parse, serialize, type XHB } from "xhb";

export type IntegrityResult =
  | { ok: true; data: XHB }
  | {
      ok: false;
      reason: "unknown-nodes" | "not-identical" | "unreadable";
      message: string;
      /** Balises que la lib ne connaît pas (elle les supprimerait). */
      unknownNodes?: string[];
      /** Première ligne différente (numérotée à partir de 1) et ce qui y est perdu ou changé. */
      firstDiff?: { line: number; tag: string; lostAttributes: string[]; changedAttributes: string[] };
    };

const ATTR_RE = / ([A-Za-z0-9_]+)="([^"]*)"/g;

function attributesOf(line: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of line.matchAll(ATTR_RE)) m.set(a[1]!, a[2]!);
  return m;
}

export function checkRoundTrip(content: string): IntegrityResult {
  const unknown = new Set<string>();
  let data: XHB;
  let out: string;
  try {
    data = parse(content, { onUnknownNode: (n) => unknown.add(n.name) });
    out = serialize(data);
  } catch (e) {
    return { ok: false, reason: "unreadable", message: `Fichier illisible : ${(e as Error).message}` };
  }

  if (unknown.size > 0) {
    const names = [...unknown];
    return {
      ok: false,
      reason: "unknown-nodes",
      unknownNodes: names,
      message: `Balise(s) inconnue(s) : ${names.map((n) => `<${n}>`).join(", ")}. Elles seraient supprimées à l'écriture.`,
    };
  }

  if (out === content) return { ok: true, data };

  const a = content.split("\n");
  const b = out.split("\n");
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) continue;
    const src = a[i] ?? "";
    const dst = b[i] ?? "";
    const sa = attributesOf(src);
    const sb = attributesOf(dst);
    const lost = [...sa.keys()].filter((k) => !sb.has(k));
    const changed = [...sa.keys()].filter((k) => sb.has(k) && sb.get(k) !== sa.get(k));
    const tag = /^<([A-Za-z0-9_]+)/.exec(src)?.[1] ?? "?";
    return {
      ok: false,
      reason: "not-identical",
      firstDiff: { line: i + 1, tag, lostAttributes: lost, changedAttributes: changed },
      message:
        `Le fichier ne survit pas à un aller-retour sans modification (ligne ${i + 1}, balise <${tag}>` +
        (lost.length ? `, attribut(s) perdu(s) : ${lost.join(", ")}` : "") +
        (changed.length ? `, attribut(s) modifié(s) : ${changed.join(", ")}` : "") +
        (!lost.length && !changed.length ? ", ordre ou mise en forme différents" : "") +
        "). Aucune écriture ne sera faite.",
    };
  }
  return { ok: false, reason: "not-identical", message: "Le fichier ne survit pas à un aller-retour sans modification. Aucune écriture ne sera faite." };
}
