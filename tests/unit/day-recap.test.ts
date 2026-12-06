import { describe, expect, it } from 'vitest';
import type { DayBundle } from '@/lib/day-bundle';
import { buildDayRecap } from '@/lib/day-recap';

const bundle = {
  day: '2026-12-06',
  sales: [
    {
      id: '1', receipt_number: 'R-1', created_at: '2026-12-06T09:15:00Z', sale_status: 'completed', payment_status: 'paid',
      total_amount: 455000, refunded_amount: 0,
      items: [{ name: 'Riz', quantity: 2, unitPrice: 180000, lineTotal: 360000 }, { name: 'Huile', quantity: 1, unitPrice: 95000, lineTotal: 95000 }],
    },
    {
      id: '2', receipt_number: 'R-2', created_at: '2026-12-06T10:00:00Z', sale_status: 'cancelled', payment_status: 'paid',
      total_amount: 20000, refunded_amount: 0, items: [{ name: 'Sucre', quantity: 2, unitPrice: 10000, lineTotal: 20000 }],
    },
  ],
  expenses: [{ id: 'e', label: 'Transport', amount: 25000 }],
  purchases: [],
  purchasesAvailable: true,
  byMethod: [{ label: 'Espèces', count: 1, amount: 455000 }],
  totals: { count: 1, net: 455000, creditUnpaid: 0, cashSales: 455000, expenses: 25000, cashExpected: 430000 },
} as unknown as DayBundle;

describe('ticket récapitulatif du jour', () => {
  const r = buildDayRecap(bundle, { name: 'Massagui', who: 'Awa', shop: 'Nabele Plus 1', printedAt: '06/12/2026 19:00', currency: 'GNF', timeZone: 'Africa/Conakry' });
  const rows = (title: string) => r.sections.find((s) => s.title?.startsWith(title))?.rows ?? [];

  it('met la boutique et la caissière en tête', () => {
    expect(r.lines).toEqual(['06/12/2026', 'Nabele Plus 1', 'Awa']);
  });
  it('ne compte pas les articles des ventes annulées', () => {
    expect(rows('Articles vendus').map((x) => x.a)).toEqual(['2 x Riz', '1 x Huile']);
  });
  it('signale la vente annulée dans la liste', () => {
    expect(rows('Ventes').some((x) => x.a.includes('ANNULÉE'))).toBe(true);
  });
  it('affiche les espèces attendues', () => {
    expect(rows('Résumé').find((x) => x.a === 'Espèces attendues')?.b).toMatch(/430\s000/);
  });
});
