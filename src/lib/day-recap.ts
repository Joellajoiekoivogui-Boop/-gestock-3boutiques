// Contenu du ticket récapitulatif d'une journée (données simples, sans dessin).
import type { DayBundle } from '@/lib/day-bundle';
import { formatAmount, formatMoney } from '@/lib/format';
import type { Recap } from '@/lib/thermal/recap';

export function buildDayRecap(
  b: DayBundle,
  meta: { name: string; who: string; shop: string | null; printedAt: string; currency: string; timeZone: string },
): Recap {
  const money = (v: number) => formatMoney(v, meta.currency);
  const hour = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: meta.timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  const stock = new Map<string, { q: number; amount: number }>();
  for (const s of b.sales) {
    if (s.sale_status === 'cancelled') continue;
    for (const i of s.items) {
      const cur = stock.get(i.name) ?? { q: 0, amount: 0 };
      cur.q += i.quantity;
      cur.amount += i.lineTotal;
      stock.set(i.name, cur);
    }
  }
  return {
    name: meta.name,
    title: 'Récapitulatif du jour',
    lines: [b.day.split('-').reverse().join('/'), ...(meta.shop ? [meta.shop] : []), meta.who],
    sections: [
      {
        title: 'Résumé',
        rows: [
          { a: 'Ventes', b: String(b.totals.count) },
          { a: 'Total des ventes', b: money(b.totals.net), bold: true },
          ...b.byMethod.map((m) => ({ a: `${m.label} (${m.count})`, b: money(m.amount) })),
          { a: 'Crédit non payé', b: money(b.totals.creditUnpaid) },
          { a: 'Dépenses', b: `-${money(b.totals.expenses)}` },
          { a: 'Espèces attendues', b: money(b.totals.cashExpected), bold: true },
        ],
      },
      {
        title: `Ventes (${b.sales.length})`,
        rows: b.sales.length
          ? b.sales.map((s) => ({
              a: `${hour(s.created_at)} ${s.receipt_number}${s.sale_status === 'cancelled' ? ' ANNULÉE' : s.payment_status === 'pending' ? ' CRÉDIT' : ''}`,
              b: formatAmount(Number(s.total_amount) - Number(s.refunded_amount)),
            }))
          : [{ a: 'Aucune vente' }],
      },
      {
        title: 'Articles vendus',
        rows: stock.size
          ? [...stock.entries()].sort((x, y) => y[1].q - x[1].q).map(([name, v]) => ({ a: `${v.q} x ${name}`, b: formatAmount(v.amount) }))
          : [{ a: 'Aucun article' }],
      },
      {
        title: `Dépenses (${b.expenses.length})`,
        rows: b.expenses.length ? b.expenses.map((e) => ({ a: e.label, b: formatAmount(e.amount) })) : [{ a: 'Aucune dépense' }],
      },
      {
        title: `Achats à effectuer (${b.purchases.length})`,
        rows: b.purchases.length
          ? b.purchases.map((p) => ({ a: `${p.label}${p.quantity ? ` (${p.quantity})` : ''}${p.status === 'bought' ? ' ✓' : p.status === 'cancelled' ? ' annulé' : ''}` }))
          : [{ a: 'Aucun achat noté' }],
      },
    ],
    footer: `Imprimé le ${meta.printedAt}`,
  };
}

