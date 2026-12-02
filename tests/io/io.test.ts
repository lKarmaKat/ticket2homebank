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
import { preprocessImage } from "../../src/io/preprocess.js";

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

  it("réduit une image trop large", async () => {
    const big = await sharp({ create: { width: 4000, height: 100, channels: 3, background: "#fff" } }).png().toBuffer();
    expect((await sharp(await preprocessImage(big)).metadata()).width).toBe(2800);
  });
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
    const r = await extractTicketText(png);
    expect(r.text).toContain("14,34");
    expect(r.status).toBe("ok");
  }, 60_000);
});
