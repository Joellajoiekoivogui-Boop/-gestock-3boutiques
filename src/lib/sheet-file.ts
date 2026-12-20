// Lecture / écriture des fichiers tableur (navigateur) : .xlsx (Excel) et .csv.
// Bibliothèques chargées à la demande : read-excel-file / write-excel-file (MIT),
// versions « universal-single-thread » (sans web worker).
import { parseCsv, salesToSheetRows, type SheetCell } from '@/lib/sales-sheet';
import type { PdfSalesPayload } from '@/lib/sales-pdf-data';

export const isSheetFile = (name: string) => /\.(xlsx|csv)$/i.test(name);
export const isOldExcel = (name: string) => /\.xls$/i.test(name);

/** Toutes les feuilles du fichier (une seule pour un CSV). */
export async function readSheetFile(name: string, bytes: Uint8Array): Promise<SheetCell[][][]> {
  if (/\.csv$/i.test(name)) {
    const utf8 = new TextDecoder('utf-8').decode(bytes);
    // Fichier enregistré par Excel en « CSV (séparateur : point-virgule) » sans UTF-8 : Windows-1252.
    const content = utf8.includes('\ufffd') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
    return [parseCsv(content)];
  }
  const { default: readExcelFile } = await import('read-excel-file/universal-single-thread');
  const sheets = await readExcelFile(bytes.slice().buffer);
  return sheets.map((s) => s.data as SheetCell[][]);
}

export async function salesXlsxBlob(payload: Pick<PdfSalesPayload, 'sales'>): Promise<Blob> {
  const { default: writeExcelFile } = await import('write-excel-file/universal-single-thread');
  const rows = salesToSheetRows(payload);
  const widths = [18, 17, 15, 18, 14, 12, 30, 10, 13, 13, 10, 14, 40];
  return writeExcelFile(rows, { sheet: 'Ventes', columns: widths.map((width) => ({ width })), stickyRowsCount: 1 }).toBlob();
}
