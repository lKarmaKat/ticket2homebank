import { describe, expect, it } from "vitest";
import { filterPlausibleWords, lowConfidenceWords, median, parseTsv, type OcrWord } from "../../src/core/tsv.js";

const HEADER = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
const row = (level: number, left: number, conf: number | string, text: string) =>
  `${level}\t1\t1\t1\t1\t1\t${left}\t10\t50\t20\t${conf}\t${text}`;

describe("parseTsv", () => {
  it("ne garde que les mots, avec leurs cadres", () => {
    const tsv = [HEADER, row(1, 0, -1, ""), row(4, 0, -1, ""), row(5, 12, 96.5, "TOTAL"), row(5, 80, 41, "13189")].join("\n");
    expect(parseTsv(tsv)).toEqual([
      { block: 1, line: 1, left: 12, top: 10, width: 50, height: 20, conf: 96.5, text: "TOTAL" },
      { block: 1, line: 1, left: 80, top: 10, width: 50, height: 20, conf: 41, text: "13189" },
    ]);
  });

  it("ignore les mots vides et les lignes incomplètes, accepte CRLF", () => {
    const tsv = [HEADER, row(5, 1, 90, "  "), "5\tincomplet", row(5, 2, 88, "PAIN")].join("\r\n");
    expect(parseTsv(tsv).map((w) => w.text)).toEqual(["PAIN"]);
  });

  it("une sortie vide donne une liste vide", () => {
    expect(parseTsv("")).toEqual([]);
  });
});

const w = (text: string, left: number, top: number, height: number, conf: number, width = 60): OcrWord => ({
  text, left, top, height, conf, width, block: 1, line: 1,
});

describe("filterPlausibleWords", () => {
  // Corps du ticket : 6 mots sûrs, hauteur 20, dans x 100..460 et y 100..300.
  const body = [
    w("AUCHAN", 100, 100, 20, 96),
    w("MOUCHOIRS", 200, 100, 20, 95),
    w("HELLO", 300, 150, 20, 92),
    w("CROISSANCE", 100, 200, 20, 94),
    w("PAMPERS", 200, 250, 22, 90),
    w("5,90", 400, 280, 20, 88),
  ];

  it("garde les mots sûrs, même en gros caractères (en-tête)", () => {
    const header = w("OKABE", 150, 60, 60, 97); // 3x la médiane, mais sûr
    const r = filterPlausibleWords([...body, header]);
    expect(r.kept).toContain(header);
    expect(r.reference?.medianHeight).toBe(20);
  });

  it("écarte un mot peu sûr hors de la fourchette de taille (60 %-120 %)", () => {
    const tooSmall = w("ab", 250, 200, 10, 40); // 50 %
    const tooBig = w("xy", 250, 200, 30, 40); // 150 %
    const ok = w("03", 250, 200, 20, 50);
    const r = filterPlausibleWords([...body, tooSmall, tooBig, ok]);
    expect(r.dropped).toEqual([tooSmall, tooBig]);
    expect(r.kept).toContain(ok);
  });

  it("écarte un mot peu sûr hors de l'étendue du texte (le fond)", () => {
    const noise = w("te", 900, 200, 20, 10);
    const inside = w("04", 250, 200, 20, 45);
    const r = filterPlausibleWords([...body, noise, inside]);
    expect(r.dropped).toEqual([noise]);
    expect(r.kept).toContain(inside);
  });

  it("écarte les symboles sans lettre ni chiffre", () => {
    const sym = w("»", 250, 200, 20, 30);
    expect(filterPlausibleWords([...body, sym]).dropped).toEqual([sym]);
  });

  it("garde les prix courts et peu sûrs à l'intérieur du ticket", () => {
    const price = w("2,89-", 400, 220, 20, 30);
    expect(filterPlausibleWords([...body, price]).kept).toContain(price);
  });

  it("ne filtre rien si la référence est trop faible", () => {
    const few = [w("AUCHAN", 100, 100, 20, 96), w("x", 900, 900, 5, 5)];
    const r = filterPlausibleWords(few);
    expect(r.reference).toBeNull();
    expect(r.kept).toEqual(few);
    expect(r.dropped).toEqual([]);
  });
});

describe("median", () => {
  it("médiane impaire, paire, et liste vide", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
  });
});

describe("lowConfidenceWords", () => {
  it("trie du moins sûr au plus sûr", () => {
    const words = parseTsv([HEADER, row(5, 1, 70, "a"), row(5, 2, 30, "b"), row(5, 3, 95, "c"), row(5, 4, 79, "d")].join("\n"));
    expect(lowConfidenceWords(words, 80).map((w) => w.text)).toEqual(["b", "a", "d"]);
  });
});
