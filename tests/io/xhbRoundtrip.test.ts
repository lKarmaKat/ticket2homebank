import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse, serialize } from "xhb";

/**
 * Garde-fou central : relire puis réécrire un .xhb sans rien changer doit
 * redonner un fichier identique octet pour octet. La bibliothèque `xhb` d'origine
 * perdait des attributs récents (pos et amount des affectations, rdate et
 * maximum des comptes, recflg et info des opérations planifiées, etc.) ;
 * le correctif patches/xhb+2.1.1.patch les conserve. Ces tests échouent si le
 * correctif n'est plus appliqué ou si un nouvel attribut est perdu.
 */
function roundTrip(content: string): string {
  return serialize(parse(content));
}

describe("round-trip du .xhb", () => {
  it("fichier fictif : identique octet pour octet", () => {
    const src = readFileSync("tests/fixtures/exemple.xhb", "utf8");
    expect(roundTrip(src)).toBe(src);
  });

  it("conserve les attributs récents un par un", () => {
    const out = roundTrip(readFileSync("tests/fixtures/exemple.xhb", "utf8"));
    for (const attr of [
      'auto_nbmonths="0"',
      'maximum="0"',
      'rdate="738000"',
      'pos="2"',
      'amount="-32"',
      'recflg="1"',
      'info="REFERENCE"',
      // Attributs ajoutés au 2e passage, d'après hb-xml.c de HomeBank 5.10.4
      'auto_nbdays="3"',
      'earnbyh="12.5"',
      'website="https://exemple.invalid"',
      'grp="1"',
      'ccday="15"',
      'notes="Une note"',
      'tags="bio local"',
      'damt="-55"',
      'grpflg="1"',
      'ordn="2"',
      'wkdy="3"',
      'kxfer="7"',
    ]) {
      expect(out, `attribut perdu : ${attr}`).toContain(attr);
    }
  });

  it("conserve les ventilations (scat / samt / smem)", () => {
    const out = roundTrip(readFileSync("tests/fixtures/exemple.xhb", "utf8"));
    expect(out).toContain('scat="2||3"');
    expect(out).toContain('samt="-29.879999999999999||-28.140000000000001"');
  });

  it("une modification de catégorie ne change que cette ligne", () => {
    const src = readFileSync("tests/fixtures/exemple.xhb", "utf8");
    const xhb = parse(src);
    xhb.operations[0]!.category = 3;
    const before = src.split("\n");
    const after = serialize(xhb).split("\n");
    const changed = before.map((l, i) => (l === after[i] ? -1 : i)).filter((i) => i >= 0);
    expect(after.length).toBe(before.length);
    expect(changed).toHaveLength(1);
    expect(after[changed[0]!]).toContain('category="3"');
  });
});

// Test facultatif sur votre vrai fichier (ignoré s'il est absent). Lecture seule.
// (le nom n'est pas écrit en dur : on prend le premier .xhb à la racine du projet)
const REAL = readdirSync(".").find((f) => f.toLowerCase().endsWith(".xhb"));
describe.skipIf(REAL === undefined)("round-trip du vrai fichier (lecture seule)", () => {
  it("identique octet pour octet", () => {
    const src = readFileSync(REAL!, "utf8");
    expect(roundTrip(src) === src).toBe(true);
  });
});
