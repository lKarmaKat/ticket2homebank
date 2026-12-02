import { describe, expect, it } from "vitest";
import { foldDiscounts, parseTicket } from "../../src/core/ticketParser.js";

// Ticket FICTIF au format d'une grande surface : code de rayon, remises sur une
// ligne séparée avec un tiret final, ligne « quantité / unitaire / total ».
const CLEAN = `MAGASIN EXEMPLE VILLE
TELEPHONE: 01.23.45.67.89
Ouvert du lundi au samedi 8h30 - 22h00
Ticket du 12/03/2026 18:42
Identification carte
03 BROSSE A DENTS 3 PACK 4,50
03 SHAMPOING DOUX 250ML 2,90
03 SHAMPOING DOUX 250ML 2,90
04 YAOURT NATURE X8 3,20
Remise en montant 0,60-
04 CROQ CHAT SAUMON 2KG 12,99
Remise en % 50,00% 6,50-
04*EAU PLATE 1,5L
6 0,52 3,12
03 PACK COUCHES T4 31,00
REMISE DE 2 + 1 GRAT 31,00-
21 TOTAL 22,51 Eur
Paiement C.BANCAIRE
22,51 Eur`;

describe("parseTicket : ticket propre", () => {
  const t = parseTicket(CLEAN);

  it("lit le magasin, la date et le total", () => {
    expect(t.storeName).toBe("MAGASIN EXEMPLE VILLE");
    expect(t.date).toBe("2026-03-12");
    expect(t.totalCents).toBe(2251);
  });

  it("ignore l'en-tête (téléphone, horaires) et ne garde que les articles et remises", () => {
    expect(t.items.map((i) => i.label)).toEqual([
      "BROSSE A DENTS 3 PACK",
      "SHAMPOING DOUX 250ML",
      "SHAMPOING DOUX 250ML",
      "YAOURT NATURE X8",
      "Remise en montant",
      "CROQ CHAT SAUMON 2KG",
      "Remise en % 50,00%",
      "EAU PLATE 1,5L",
      "PACK COUCHES T4",
      "REMISE DE 2 + 1 GRAT",
    ]);
  });

  it("montants en centimes, remises négatives, taux de remise ignoré", () => {
    expect(t.items.map((i) => i.amountCents)).toEqual([450, 290, 290, 320, -60, 1299, -650, 312, 3100, -3100]);
  });

  it("ligne « quantité / unitaire / total » : appliquée à l'article sans prix", () => {
    const eau = t.items.find((i) => i.label.startsWith("EAU"))!;
    expect(eau).toMatchObject({ quantity: 6, unitCents: 52, amountCents: 312, code: "04" });
  });

  it("somme des lignes = total", () => {
    expect(t.check).toEqual({ itemsSumCents: 2251, consistent: true });
    expect(t.unparsedLines).toEqual([]);
    expect(t.warnings).toEqual([]);
  });
});

describe("parseTicket : bruit d'OCR", () => {
  const NOISY = `ru MAGASIN EXEMPLE ER
ÿ tu A et le dimanche de 9 à 1H a 2 av
..- Identification carte
à 0 PLAT A FOUR 4 FACES 5, 90 1.
; 03 SAVON LIQUIDE MIEL 2, 93 (7
7 8 SAVON LIQUIDE MIEL 2, 93 ae
3 04 LAIT CROISSANCE 6X1L 13, 19 ue
2 1) Remise en montant 2,89‘ cn
Get 04 LAIT CROISSANCE 6X1L 13,19 A ae 3
Remise en montant 2,89>—
140 44 TOTAL 23, 32 Eur`;

  const t = parseTicket(NOISY);

  it("retrouve les montants malgré les espaces et les parasites", () => {
    expect(t.items.map((i) => i.amountCents)).toEqual([590, 293, 293, 1319, -289, 1319, -289]);
  });

  it("le nom du magasin perd les mots parasites des extrémités", () => {
    expect(t.storeName).toBe("MAGASIN EXEMPLE");
  });

  it("une remise reste négative même si l'OCR perd le tiret", () => {
    const lost = parseTicket("03 ARTICLE UN 5,00\nRemise en montant 1,00\n03 TOTAL 4,00");
    expect(lost.items[1]!.amountCents).toBe(-100);
    expect(lost.check.consistent).toBe(true);
  });

  it("signale l'incohérence quand une ligne est mal lue", () => {
    expect(t.totalCents).toBe(2332);
    expect(t.check.consistent).toBe(false);
    expect(t.warnings.join(" ")).toContain("≠ total");
  });
});

describe("parseTicket : cas limites", () => {
  it("sans total : total null, avertissement, cohérence inconnue", () => {
    const t = parseTicket("03 ARTICLE UN 5,00\n03 ARTICLE DEUX 3,00");
    expect(t.totalCents).toBeNull();
    expect(t.check.consistent).toBeNull();
    expect(t.warnings.join(" ")).toContain("Aucun total");
  });

  it("plusieurs TOTAL (paiement mixte) : prend le premier et prévient", () => {
    const t = parseTicket("03 ARTICLE UN 23,32\n12 TOTAL 23,32\nPaiement 15,00\n12 TOTAL 8,32");
    expect(t.totalCents).toBe(2332);
    expect(t.warnings.join(" ")).toContain("Plusieurs lignes TOTAL");
  });

  it("n'utilise pas « TOTAL TVA » comme total", () => {
    const t = parseTicket("03 ARTICLE UN 5,00\n05 TOTAL 5,00\nTOTAL TVA 0,83");
    expect(t.totalCents).toBe(500);
  });

  it("refuse une date inexistante", () => {
    expect(parseTicket("Ticket du 31/02/2026\n03 ARTICLE 1,00").date).toBeNull();
  });

  it("date écrite en toutes lettres", () => {
    expect(parseTicket("Le 28 novembre 2026 à 19:00:38").date).toBe("2026-11-28");
    expect(parseTicket("le 1er décembre 2026").date).toBe("2026-12-01");
    expect(parseTicket("Le 3 AOÛT 2026").date).toBe("2026-08-03");
    expect(parseTicket("Le 12 fevrier. 2026").date).toBe("2026-02-12");
  });

  it("tolère un zéro à la place du o dans le mois", () => {
    expect(parseTicket("Le 28 n0vembre 2026 a 15:23:43").date).toBe("2026-11-28");
    expect(parseTicket("Le 3 d0cembre 2026").date).toBeNull(); // d0cembre n'est pas decembre : pas de deviner
  });

  it("date collée à l'heure (« 2026a 18:26 »)", () => {
    expect(parseTicket("Le 24 n0vembre 2026a 18:26:36").date).toBe("2026-11-24");
  });

  it("refuse un mois inconnu ou un jour inexistant en toutes lettres", () => {
    expect(parseTicket("Le 28 bonjour 2026").date).toBeNull();
    expect(parseTicket("Le 31 février 2026").date).toBeNull();
  });

  it("date à deux chiffres d'année, et séparateurs variés", () => {
    expect(parseTicket("le 05.11.26 à 10h").date).toBe("2026-11-05");
    expect(parseTicket("le 5-1-2026").date).toBe("2026-01-05");
  });

  it("sans en-tête, le nom du magasin n'est pas pris sur un article", () => {
    expect(parseTicket("03 ARTICLE UN 5,00\n03 TOTAL 5,00").storeName).toBeNull();
  });

  it("texte vide", () => {
    const t = parseTicket("");
    expect(t).toMatchObject({ storeName: null, date: null, totalCents: null, items: [] });
  });

  it("quantité × unitaire incohérent : garde le total imprimé et prévient", () => {
    const t = parseTicket("04*EAU PLATE\n6 0,52 3,50\n03 TOTAL 3,50");
    expect(t.items[0]!.amountCents).toBe(350);
    expect(t.warnings.join(" ")).toContain("Quantité × prix unitaire");
  });

  it("une ligne qu'on ne comprend pas est listée, pas ignorée en silence", () => {
    const t = parseTicket("03 ARTICLE UN 5,00\nxx yy zz\n03 TOTAL 5,00");
    expect(t.unparsedLines).toEqual(["xx yy zz"]);
  });
});

describe("foldDiscounts", () => {
  it("rattache chaque remise à l'article qui la précède", () => {
    const t = parseTicket("03 YAOURT 3,20\nRemise en montant 0,60-\n03 PAIN 1,35\n03 TOTAL 3,95");
    const { articles, warnings } = foldDiscounts(t.items);
    expect(articles.map((a) => [a.label, a.amountCents])).toEqual([
      ["YAOURT", 260],
      ["PAIN", 135],
    ]);
    expect(warnings).toEqual([]);
  });

  it("garde et signale une remise sans article avant elle", () => {
    const t = parseTicket("03 ARTICLE X 1,00\nRemise en montant 0,50-\n03 TOTAL 0,50");
    const first = foldDiscounts([t.items[1]!, t.items[0]!]);
    expect(first.warnings.join(" ")).toContain("sans article");
  });

  it("ne modifie pas les lignes d'origine", () => {
    const t = parseTicket("03 YAOURT 3,20\nRemise en montant 0,60-\n03 TOTAL 2,60");
    foldDiscounts(t.items);
    expect(t.items[0]!.amountCents).toBe(320);
  });
});


describe("parseTicket : sorties de PaddleOCR (sans code de rayon)", () => {
  const head =
    "Auchan\nVous avez été accueilli par SCO\nLe 24 novembre 2026 à 18:26:36\nCaisse : 132 Ticket : 62666\nHôte(sse) : 11501\n";

  it("trouve les articles sans code de rayon, depuis l'en-tête jusqu'au total", () => {
    const t = parseTicket(head + "SAC NOIR BRETELLES 0,10\nKRONENBOURG BOITE 5 1,20\nTotal 1,30\n");
    expect(t.items).toHaveLength(2);
    expect(t.check.consistent).toBe(true);
  });

  it("retient des prix sans libellé seulement si la somme tombe juste", () => {
    const ok = parseTicket(head + "SAC NOIR BRETELLES 0,10\n1,20\n3,90\nTotal 5,20\n");
    expect(ok.check.consistent).toBe(true);
    expect(ok.items.filter((i) => i.label === "(libellé illisible)")).toHaveLength(2);
    const ko = parseTicket(head + "SAC NOIR BRETELLES 0,10\n1,20\n3,90\nTotal 9,99\n");
    expect(ko.check.consistent).toBe(false);
    expect(ko.items).toHaveLength(1);
  });

  it("« TOTAL A PAYER » prime sur « Total Alimentaire »", () => {
    const t = parseTicket("Total Alimentaire 12,36\nTotal Non Alimentaire 0,25\n6 ARTICLES TOTAL A PAYER 12,61\n");
    expect(t.totalCents).toBe(1261);
  });

  it("date collée à l'heure (« 2026a 18:26 »)", () => {
    expect(parseTicket("Le 24 n0vembre 2026a 18:26:36").date).toBe("2026-11-24");
  });
});

describe("parseTicket : « Total » mal lu", () => {
  it("reconnaît lotal / T0tal, pas « TOTAL TVA »", () => {
    expect(parseTicket("lotal 11,59").totalCents).toBe(1159);
    expect(parseTicket("T0tal 3,50").totalCents).toBe(350);
    expect(parseTicket("TOTAL TVA 1,13").totalCents).toBeNull();
  });
});
