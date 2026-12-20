import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rowsFromItems, type PdfTextItem } from '@/lib/pdf-text';
import { parseAmount, parseReceiptText } from '@/lib/receipt-parse';

describe('lecture d’un reçu PDF', () => {
  it('montants', () => {
    expect(parseAmount('1 200 000')).toBe(1200000);
    expect(parseAmount('6 165 000 GNF')).toBe(6165000);
    expect(parseAmount('15.000')).toBe(15000);
    expect(parseAmount('Heineken')).toBeNull();
  });

  it('reçu « nom / q x prix / total » (format de l’application et de la démo)', () => {
    const r = parseReceiptText(
      [
        ['MASSAGUI FILS SARL.U'],
        ['Nabele Plus 2'],
        ['Reçu', 'MG-2026-000022'],
        ['Date', '20/12/2026 21:06'],
        ['Caissier', 'Mariama Sylla'],
        ['Red moyen'],
        ['6 x 200 000', '1 200 000'],
        ['1664'],
        ['29 x 15 000', '435 000'],
        ['Coca Fanta', '2 x 15 000', '30 000'],
        ['TOTAL', '1 665 000 GNF'],
        ['Paiement', 'Espèces'],
        ['Scannez pour vérifier ce reçu'],
      ],
      ['Nabele Plus 1', 'Nabele Plus 2'],
    );
    expect(r).toMatchObject({ receipt: 'MG-2026-000022', dateText: '20/12/2026 21:06', cashier: 'Mariama Sylla', shopName: 'Nabele Plus 2', paymentLabel: 'Espèces', total: 1665000 });
    expect(r.lines).toEqual([
      { name: 'Red moyen', quantity: 6, unitPrice: 200000, lineTotal: 1200000 },
      { name: '1664', quantity: 29, unitPrice: 15000, lineTotal: 435000 },
      { name: 'Coca Fanta', quantity: 2, unitPrice: 15000, lineTotal: 30000 },
    ]);
  });

  it('format de l’appli (« Reçu n° : », « Mode de paiement : »)', () => {
    const r = parseReceiptText([['Reçu n° :', 'MG-2026-000001'], ['Boutique :', 'Nabele Plus 1'], ['Riz au poulet'], ['2 x 25 000', '50 000'], ['TOTAL :', '50 000 GNF'], ['Mode de paiement :', 'Orange Money']], ['Nabele Plus 1']);
    expect(r).toMatchObject({ receipt: 'MG-2026-000001', shopName: 'Nabele Plus 1', paymentLabel: 'Orange Money', total: 50000 });
    expect(r.lines).toEqual([{ name: 'Riz au poulet', quantity: 2, unitPrice: 25000, lineTotal: 50000 }]);
  });

  it('regroupe les morceaux de texte en lignes et cellules', () => {
    const items: PdfTextItem[] = [
      { str: 'Reçu', x: 14, y: 806, w: 20, page: 1 },
      { str: ' ', x: 34, y: 806, w: 112, page: 1 },
      { str: 'MG-2026-000022', x: 146, y: 806, w: 67, page: 1 },
      { str: '6 x 200', x: 23, y: 750, w: 30, page: 1 },
      { str: '000', x: 56, y: 750.5, w: 13, page: 1 },
      { str: '1 200 000', x: 175, y: 750, w: 38, page: 1 },
    ];
    expect(rowsFromItems(items)).toEqual([['Reçu', 'MG-2026-000022'], ['6 x 200 000', '1 200 000']]);
  });

  it('le worker pdf.js servi par l’appli est celui de la version installée', () => {
    expect(readFileSync('public/pdf.worker.min.mjs').equals(readFileSync('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'))).toBe(true);
    expect(readFileSync('public/demo-pdf.min.mjs').equals(readFileSync('node_modules/pdfjs-dist/build/pdf.min.mjs'))).toBe(true);
  });
});

describe('lecteur de reçus de la démo (public/demo-receipt-parse.js)', () => {
  it('donne le même résultat que celui de l’application (fichier à régénérer sinon : voir scripts/demo-receipt-entry.ts)', async () => {
    const vm = await import('node:vm');
    const ctx: Record<string, unknown> = {};
    vm.runInNewContext(`${readFileSync('public/demo-receipt-parse.js', 'utf8')}; this.MGReceipt = MGReceipt;`, ctx);
    const demo = ctx.MGReceipt as { parseReceiptText: typeof parseReceiptText; rowsFromItems: typeof rowsFromItems };
    const rows = [['Nabele Plus 2'], ['Reçu', 'MG-2026-000022'], ['1664'], ['29 x 15 000', '435 000'], ['TOTAL', '435 000 GNF'], ['Paiement', 'Espèces']];
    expect(JSON.stringify(demo.parseReceiptText(rows, ['Nabele Plus 2']))).toBe(JSON.stringify(parseReceiptText(rows, ['Nabele Plus 2'])));
    const items: PdfTextItem[] = [{ str: 'A', x: 1, y: 10, w: 5, page: 1 }, { str: 'B', x: 50, y: 10, w: 5, page: 1 }];
    expect(JSON.stringify(demo.rowsFromItems(items))).toBe(JSON.stringify(rowsFromItems(items)));
  });
});
