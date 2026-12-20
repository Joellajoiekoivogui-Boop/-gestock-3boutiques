import { describe, expect, it } from 'vitest';
import { appendSalesData, extractSalesData, type PdfSalesPayload } from '@/lib/sales-pdf-data';

const payload: PdfSalesPayload = {
  kind: 'mg-ventes',
  v: 1,
  exportedAt: '2026-12-20T20:00:00.000Z',
  currency: 'GNF',
  title: 'Ventes — Nabele Plus 2',
  sales: [
    {
      id: '8f14e45f-ceea-467a-9575-6b2c1d0e4f7a',
      receipt: 'MG-2026-000022',
      at: '2026-12-20T19:00:00.000Z',
      shopId: '00000000-0000-4000-8000-000000000002',
      shopName: 'Nabele Plus 2',
      cashier: 'Joël Koivogui',
      method: 'cash',
      methodLabel: 'Espèces',
      status: 'completed',
      statusLabel: 'Payée',
      discount: 0,
      total: 45000,
      lines: [{ productId: 'p1', name: 'Coca-Cola 33 cl', quantity: 3, unitPrice: 15000 }],
    },
  ],
};

describe('données cachées dans le PDF des ventes', () => {
  it('relit exactement ce qui a été écrit (accents compris), après le contenu du PDF', () => {
    const pdf = new TextEncoder().encode('%PDF-1.3\n…contenu…\n%%EOF');
    const out = appendSalesData(pdf, payload);
    expect(new TextDecoder().decode(out.subarray(0, 8))).toBe('%PDF-1.3');
    expect(extractSalesData(out)).toEqual(payload);
  });

  it('refuse un PDF ordinaire ou des données abîmées', () => {
    expect(extractSalesData(new TextEncoder().encode('%PDF-1.4\n%%EOF'))).toBeNull();
    const out = appendSalesData(new Uint8Array([37, 80, 68, 70]), payload);
    const broken = new TextDecoder('latin1').decode(out).replace('%MG-VENTES-1:', '%MG-VENTES-1:@@');
    expect(extractSalesData(new TextEncoder().encode(broken))).toBeNull();
  });

  it('écarte les lignes invalides', () => {
    const bad = structuredClone(payload);
    bad.sales[0]!.lines[0]!.quantity = -2;
    expect(extractSalesData(appendSalesData(new Uint8Array(), bad))!.sales).toHaveLength(0);
  });
});
