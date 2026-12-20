// Source de public/demo-excel.js (Excel / CSV dans la démo).
// Régénérer après une modification de src/lib/sales-sheet.ts :
//   npx esbuild scripts/demo-excel-entry.ts --bundle --minify --format=iife --global-name=MGExcel --tsconfig=tsconfig.json --outfile=public/demo-excel.js
import readExcelFile from 'read-excel-file/universal-single-thread';
import writeExcelFile from 'write-excel-file/universal-single-thread';
import { SHEET_HEADERS, parseCsv, salesToSheetRows, sheetToSales } from '@/lib/sales-sheet';

export { SHEET_HEADERS, parseCsv, salesToSheetRows, sheetToSales };

export async function readSheets(name: string, buf: ArrayBuffer) {
  if (/\.csv$/i.test(name)) {
    const bytes = new Uint8Array(buf);
    const utf8 = new TextDecoder('utf-8').decode(bytes);
    return [parseCsv(utf8.includes('\ufffd') ? new TextDecoder('windows-1252').decode(bytes) : utf8)];
  }
  return (await readExcelFile(buf)).map((s) => s.data);
}

export function xlsxBlob(rows: (string | number)[][]) {
  const widths = [18, 17, 15, 18, 14, 12, 30, 10, 13, 13, 10, 14, 40];
  return writeExcelFile(rows, { sheet: 'Ventes', columns: widths.map((width) => ({ width })), stickyRowsCount: 1 }).toBlob();
}
