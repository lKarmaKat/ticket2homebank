import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkRoundTrip } from "../../src/core/xhbIntegrity.js";

const SRC = readFileSync("tests/fixtures/exemple.xhb", "utf8");

describe("checkRoundTrip", () => {
  it("accepte un fichier qui survit à l'aller-retour", () => {
    const r = checkRoundTrip(SRC);
    expect(r.ok).toBe(true);
  });

  it("refuse une balise inconnue (elle serait supprimée) et la nomme", () => {
    const withGrp = SRC.replace("<account ", '<grp key="1" name="Groupe"/>\n<account ');
    const r = checkRoundTrip(withGrp);
    expect(r).toMatchObject({ ok: false, reason: "unknown-nodes", unknownNodes: ["grp"] });
    if (!r.ok) expect(r.message).toContain("<grp>");
  });

  it("refuse un attribut inconnu, avec la ligne et le nom de l'attribut perdu", () => {
    const lines = SRC.split("\n");
    const idx = lines.findIndex((l) => l.startsWith("<ope "));
    lines[idx] = lines[idx]!.replace("/>", ' futur="42"/>');
    const r = checkRoundTrip(lines.join("\n"));
    expect(r).toMatchObject({
      ok: false,
      reason: "not-identical",
      firstDiff: { line: idx + 1, tag: "ope", lostAttributes: ["futur"] },
    });
    if (!r.ok) expect(r.message).toContain("Aucune écriture");
  });

  it("refuse un attribut inconnu sur un compte, une affectation et un tiers", () => {
    for (const tag of ["account", "asg", "pay", "cat", "fav"]) {
      const lines = SRC.split("\n");
      const idx = lines.findIndex((l) => l.startsWith(`<${tag} `));
      lines[idx] = lines[idx]!.replace("/>", ' nouveau="1"/>');
      const r = checkRoundTrip(lines.join("\n"));
      expect(r.ok, `<${tag}> avec un attribut inconnu doit être refusé`).toBe(false);
    }
  });

  it("refuse un fichier illisible", () => {
    expect(checkRoundTrip("ceci n'est pas du xml <<<")).toMatchObject({ ok: false });
  });

  it("accepte aussi le vrai fichier s'il est présent à la racine (lecture seule)", () => {
    const real = readdirSync(".").find((f) => f.toLowerCase().endsWith(".xhb"));
    if (real === undefined) return;
    expect(checkRoundTrip(readFileSync(real, "utf8")).ok).toBe(true);
  });
});
