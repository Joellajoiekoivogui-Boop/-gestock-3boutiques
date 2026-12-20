// Texte d'un PDF quelconque, ligne par ligne (pdf.js, chargé à la demande dans le navigateur).
// Le « worker » de pdf.js est servi depuis /pdf.worker.min.mjs (copie de pdfjs-dist, même version).

export type PdfTextItem = { str: string; x: number; y: number; w: number; page: number };

/** Regroupe les morceaux de texte en lignes (même hauteur), puis en cellules (séparées par un blanc large). */
export function rowsFromItems(items: PdfTextItem[]): string[][] {
  const list = items.filter((i) => i.str.trim()).sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const rows: PdfTextItem[][] = [];
  for (const it of list) {
    const row = rows[rows.length - 1];
    if (row && row[0]!.page === it.page && Math.abs(row[0]!.y - it.y) <= 2.5) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let end = -Infinity;
    for (const it of row) {
      const gap = it.x - end;
      if (cells.length && gap < 6) cells[cells.length - 1] += (gap > 1 ? ' ' : '') + it.str;
      else cells.push(it.str);
      end = it.x + it.w;
    }
    return cells.map((c) => c.trim()).filter(Boolean);
  });
}

export async function pdfTextRows(bytes: Uint8Array, maxPages = 30): Promise<string[][]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const items: PdfTextItem[] = [];
  try {
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      for (const it of content.items) {
        if (!('str' in it)) continue;
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, page: p });
      }
    }
  } finally {
    void task.destroy();
  }
  return rowsFromItems(items);
}
