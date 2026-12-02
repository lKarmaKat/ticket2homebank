/**
 * Regroupe des blocs de texte reconnus (avec leur boîte) en lignes visuelles.
 * PaddleOCR renvoie chaque bloc séparément : sur un ticket, le libellé d'un article
 * et son prix sont deux blocs, parfois rendus dans le désordre. Fonction pure.
 */

export interface TextBlock {
  text: string;
  /** Quatre coins [x, y], ou absent si le moteur ne donne pas de position. */
  box?: number[][] | undefined;
}

interface Placed {
  text: string;
  left: number;
  centerY: number;
  height: number;
}

/**
 * Pente du texte (dy/dx) mesurée sur le bord supérieur des boîtes assez larges :
 * une photo inclinée déplace les prix (à droite) par rapport à leur libellé (à gauche).
 */
export function estimateSlope(blocks: readonly TextBlock[]): number {
  const slopes: number[] = [];
  for (const b of blocks) {
    const [p0, p1] = b.box ?? [];
    if (!p0 || !p1) continue;
    const dx = (p1[0] ?? 0) - (p0[0] ?? 0);
    const dy = (p1[1] ?? 0) - (p0[1] ?? 0);
    if (dx >= 40) slopes.push(dy / dx);
  }
  if (slopes.length < 3) return 0;
  slopes.sort((a, b) => a - b);
  return slopes[Math.floor(slopes.length / 2)]!;
}

function place(block: TextBlock, slope: number): Placed | null {
  const pts = block.box;
  if (!pts || pts.length === 0) return null;
  const xs = pts.map((p) => p[0] ?? 0);
  const ys = pts.map((p) => p[1] ?? 0);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
  // On ramène chaque centre sur la verticale de l'origine : inclinaison annulée.
  const centerY = (top + bottom) / 2 - slope * centerX;
  return { text: block.text, left: Math.min(...xs), centerY, height: Math.max(1, bottom - top) };
}

/**
 * Deux blocs sont sur la même ligne si leurs centres verticaux sont distants de
 * moins de `tolerance` fois la hauteur médiane des blocs.
 */
export function groupIntoLines(blocks: readonly TextBlock[], tolerance = 0.5): string[] {
  const placed: Placed[] = [];
  const unplaced: string[] = [];
  const slope = estimateSlope(blocks);
  for (const b of blocks) {
    const p = place(b, slope);
    if (p) placed.push(p);
    else unplaced.push(b.text);
  }
  if (placed.length === 0) return unplaced;

  const heights = placed.map((p) => p.height).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)]!;
  const maxGap = median * tolerance;

  placed.sort((a, b) => a.centerY - b.centerY);
  const rows: Placed[][] = [];
  let rowCenter = 0;
  for (const p of placed) {
    const row = rows[rows.length - 1];
    if (row !== undefined && Math.abs(p.centerY - rowCenter) <= maxGap) {
      row.push(p);
      rowCenter = row.reduce((s, r) => s + r.centerY, 0) / row.length;
    } else {
      rows.push([p]);
      rowCenter = p.centerY;
    }
  }
  const lines = rows.map((row) =>
    row
      .sort((a, b) => a.left - b.left)
      .map((r) => r.text)
      .join(" "),
  );
  return [...lines, ...unplaced];
}
