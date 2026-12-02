import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { emptyState, markProcessed } from "../../src/core/state.js";
import { extractTicketText } from "../../src/io/extract.js";
import { hashFile, listTicketFiles, loadState, saveState } from "../../src/io/ingest.js";
import { DEFAULT_OCR_CONFIG } from "../../src/io/ocr.js";
import { drawSegmentation } from "../../src/io/debugOverlay.js";
import { DEFAULT_PREPROCESS, preprocessImage } from "../../src/io/preprocess.js";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "t2h-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("ingestion", () => {
  it("liste uniquement PDF/PNG/JPG, triés, sans récursion", async () => {
    for (const f of ["b.JPG", "a.png", "c.pdf", "d.txt", "e.jpeg"]) await writeFile(join(dir, f), "x");
    const files = (await listTicketFiles(dir)).map((p) => p.slice(dir.length + 1));
    expect(files).toEqual(["a.png", "b.JPG", "c.pdf", "e.jpeg"]);
  });

  it("hash identique pour un contenu identique, quel que soit le nom", async () => {
    await writeFile(join(dir, "h1.png"), "même contenu");
    await writeFile(join(dir, "h2.png"), "même contenu");
    await writeFile(join(dir, "h3.png"), "autre contenu");
    const [h1, h2, h3] = await Promise.all(["h1.png", "h2.png", "h3.png"].map((f) => hashFile(join(dir, f))));
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("état : absent = vide, puis aller-retour", async () => {
    const path = join(dir, "sub", "state.json");
    expect(await loadState(path)).toEqual(emptyState());
    const s = markProcessed(emptyState(), "h", { file: "a.jpg", status: "done", at: "t" });
    await saveState(s, path);
    expect(await loadState(path)).toEqual(s);
  });

  it("état corrompu : erreur, pas d'écrasement silencieux", async () => {
    const path = join(dir, "bad.json");
    await writeFile(path, "{corrompu");
    await expect(loadState(path)).rejects.toThrow();
  });
});

describe("prétraitement", () => {
  it("agrandit, passe en niveaux de gris, sort un PNG", async () => {
    const small = await sharp({ create: { width: 400, height: 600, channels: 3, background: "#ccaa88" } })
      .jpeg()
      .toBuffer();
    const out = await preprocessImage(small);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(1600);
    expect(meta.channels).toBe(1);
  });

  it("signale chaque étape dans l'ordre, en PNG", async () => {
    const img = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#dddddd" } }).jpeg().toBuffer();
    const seen: string[] = [];
    await preprocessImage(img, {
      ...DEFAULT_PREPROCESS,
      onStep: async (name, buf) => {
        seen.push(name);
        expect((await sharp(buf).metadata()).format).toBe("png");
      },
    });
    expect(seen).toEqual(["01-orientee", "02-rognee", "03-redressee", "04-rognee-serree", "05-taille", "06-contraste", "07-final"]);
  });

  it("le contraste local (CLAHE) donne aussi une image en niveaux de gris", async () => {
    const img = await sharp({ create: { width: 800, height: 1000, channels: 3, background: "#888888" } }).png().toBuffer();
    const out = await preprocessImage(img, { ...DEFAULT_PREPROCESS, clahe: true });
    expect((await sharp(out).metadata()).channels).toBe(1);
  });

  it("dessine la segmentation sans changer la taille de l'image", async () => {
    const img = await preprocessImage(
      await sharp({ create: { width: 700, height: 500, channels: 3, background: "#fff" } }).png().toBuffer(),
    );
    const meta0 = await sharp(img).metadata();
    const out = await drawSegmentation(img, [
      { block: 1, line: 1, left: 10, top: 20, width: 100, height: 30, conf: 95, text: "OK" },
      { block: 1, line: 2, left: 10, top: 80, width: 100, height: 30, conf: 40, text: "??" },
    ]);
    const meta1 = await sharp(out).metadata();
    expect([meta1.width, meta1.height]).toEqual([meta0.width, meta0.height]);
  });

  it("réduit une image trop large", async () => {
    const big = await sharp({ create: { width: 4000, height: 100, channels: 3, background: "#fff" } }).png().toBuffer();
    expect((await sharp(await preprocessImage(big)).metadata()).width).toBe(2800);
  });
});

describe("OCR réel (PaddleOCR, moteur par défaut)", () => {
  // Ticket debout (haut et étroit) : couché, il devient une photo en paysage.
  const svg = () => `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="1000">
      <rect width="100%" height="100%" fill="white"/>
      <g font-family="Arial, Helvetica, sans-serif" font-size="30" fill="black">
        <text x="30" y="80">SUPERMARCHE EXEMPLE</text>
        <text x="30" y="160">Le 12 mars 2026 a 18:42</text>
        <text x="30" y="260">CROQ CHAT 2KG   12,99</text>
        <text x="30" y="340">PAIN   1,35</text>
        <text x="30" y="440">TOTAL TTC   14,34</text>
      </g></svg>`;

  it("lit un ticket fictif", async () => {
    const png = join(dir, "paddle.png");
    await sharp(Buffer.from(svg())).png().toFile(png);
    const r = await extractTicketText(png);
    expect(r.text).toContain("14,34");
    expect(r.status).toBe("ok");
  }, 120_000);

  it("retrouve l'orientation d'un ticket couché sur le côté", async () => {
    const png = join(dir, "paddle-couche.png");
    await sharp(Buffer.from(svg())).rotate(90).png().toFile(png);
    const r = await extractTicketText(png);
    expect(r.text).toContain("14,34");
  }, 120_000);
});

const tesseractReady =
  existsSync(DEFAULT_OCR_CONFIG.tesseractPath) && existsSync(join(DEFAULT_OCR_CONFIG.tessdataDir, "fra.traineddata"));

describe.skipIf(!tesseractReady)("OCR réel (Tesseract + fra requis)", () => {
  it("lit un ticket fictif généré", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="420">
      <rect width="100%" height="100%" fill="white"/>
      <g font-family="Arial, Helvetica, sans-serif" font-size="34" fill="black">
        <text x="30" y="60">SUPERMARCHE EXEMPLE</text>
        <text x="30" y="120">12/03/2026 18:42</text>
        <text x="30" y="180">CROQ CHAT 2KG        12,99</text>
        <text x="30" y="240">PAIN                  1,35</text>
        <text x="30" y="300">TOTAL TTC            14,34</text>
      </g></svg>`;
    const png = join(dir, "fake.png");
    await sharp(Buffer.from(svg)).png().toFile(png);
    const r = await extractTicketText(png, { engine: "tesseract" });
    expect(r.text).toContain("14,34");
    expect(r.status).toBe("ok");
  }, 60_000);
});
