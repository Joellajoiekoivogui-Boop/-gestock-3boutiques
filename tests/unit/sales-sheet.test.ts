import { describe, expect, it } from 'vitest';
import readExcelFile from 'read-excel-file/universal-single-thread';
import writeExcelFile from 'write-excel-file/universal-single-thread';
import { parseCsv, salesToSheetRows, sheetToSales, type SheetCell } from '@/lib/sales-sheet';
import type { PdfSale } from '@/lib/sales-pdf-data';

const sale = (over: Partial<PdfSale> = {}): PdfSale => ({
  id: null,
  receipt: 'MG-2026-000022',
  at: new Date(2026, 11, 20, 21, 6).toISOString(),
  shopId: 's2',
  shopName: 'Nabele Plus 2',
  cashier: 'Mariama Sylla',
  method: 'cash',
  methodLabel: 'Espèces',
  status: 'completed',
  statusLabel: 'Payée',
  discount: 0,
  total: 1740000,
  lines: [
    { productId: 'a', name: 'Red moyen', quantity: 6, unitPrice: 200000 },
    { productId: 'b', name: 'Heineken', quantity: 18, unitPrice: 30000 },
  ],
  ...over,
});

describe('ventes ⇄ Excel', () => {
  it('export puis import (fichier .xlsx réel) : mêmes ventes', async () => {
    const rows = salesToSheetRows({ sales: [sale(), sale({ receipt: 'MG-2026-000023', lines: [{ productId: 'c', name: 'Coca Fanta', quantity: 2, unitPrice: 15000 }], total: 30000, methodLabel: 'Orange Money' })] });
    const bytes = await writeExcelFile(rows, { sheet: 'Ventes' }).toArrayBuffer();
    const [sheet] = await readExcelFile(bytes);
    const { sales } = sheetToSales(sheet!.data as SheetCell[][]);
    expect(sales).toHaveLength(2);
    expect(sales[0]).toMatchObject({ receipt: 'MG-2026-000022', dateText: '20/12/2026 21:06', shopName: 'Nabele Plus 2', cashier: 'Mariama Sylla', paymentLabel: 'Espèces', status: 'Payée', total: 1740000 });
    expect(sales[0]!.lines).toEqual([
      { name: 'Red moyen', quantity: 6, unitPrice: 200000, lineTotal: 1200000 },
      { name: 'Heineken', quantity: 18, unitPrice: 30000, lineTotal: 540000 },
    ]);
    expect(sales[1]).toMatchObject({ receipt: 'MG-2026-000023', paymentLabel: 'Orange Money' });
  });

  it('tableau fait à la main : colonnes dans le désordre, sans n° (une seule vente), ligne TOTAL ignorée', () => {
    const { sales } = sheetToSales(
      [
        ['Ventes du soir'],
        ['Qté', 'Produit', 'P.U.'],
        [3, 'Coca Fanta', '15 000'],
        ['2', 'Heineken', 30000],
        ['', 'TOTAL', 105000],
      ],
      'mon-fichier',
    );
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({ receipt: null });
    expect(sales[0]!.lines.map((l) => [l.name, l.quantity, l.unitPrice])).toEqual([
      ['Coca Fanta', 3, 15000],
      ['Heineken', 2, 30000],
    ]);
  });

  it('date Excel (cellule date) et prix déduit du montant', () => {
    const { sales } = sheetToSales([
      ['Facture', 'Date', 'Désignation', 'Quantité', 'Montant'],
      ['F-1', new Date(Date.UTC(2026, 11, 19, 20, 30)), 'Vody', 4, 80000],
    ]);
    expect(sales[0]).toMatchObject({ receipt: 'F-1', dateText: '19/12/2026 20:30' });
    expect(sales[0]!.lines[0]).toMatchObject({ name: 'Vody', quantity: 4, unitPrice: 20000 });
  });

  it('CSV de l’historique (une ligne par vente, sans articles) : n° de reçu seulement', () => {
    const rows = parseCsv('\ufeffN° de reçu;Date;Caissier;Total\r\nMG-2026-000001;20/12/2026 10:00;Awa;"60 000"\r\nMG-2026-000002;20/12/2026 11:00;Awa;5000\r\n');
    expect(rows[1]).toEqual(['MG-2026-000001', '20/12/2026 10:00', 'Awa', '60 000']);
    expect(sheetToSales(rows)).toEqual({ sales: [], receiptsOnly: ['MG-2026-000001', 'MG-2026-000002'] });
  });

  it('CSV avec virgules et guillemets', () => {
    expect(parseCsv('Article,Quantité\n"Jus, maison",2\n')).toEqual([['Article', 'Quantité'], ['Jus, maison', '2']]);
  });
});
